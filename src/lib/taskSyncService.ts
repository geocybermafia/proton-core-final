import { doc, setDoc, deleteDoc, deleteField, FieldValue } from 'firebase/firestore';
import { db } from '../firebase';
import { Task } from '../types';
import { safeStorage } from './safeStorage';

export type TaskSyncStatus = 'idle' | 'pending' | 'syncing' | 'synced' | 'error' | 'offline';

export interface TaskSyncState {
  status: TaskSyncStatus;
  pendingCount: number;
  lastSyncedAt: number | null;
  lastError: string | null;
  authRequired?: boolean;
}

export const CLEARABLE_TASK_FIELDS = [
  'description',
  'descriptionGe',
  'category',
  'projectId',
  'dueDate',
] as const;

export interface TaskSyncServiceOptions {
  writeFn?: (userId: string, task: Task, deleteFields?: string[]) => Promise<void>;
  deleteFn?: (userId: string, taskId: string) => Promise<void>;
  updateLocalCacheFn?: (mutatedTask?: Task, deletedTaskId?: string) => void;
  debounceMs?: number;
  maxWaitMs?: number;
  baseRetryDelayMs?: number;
  maxRetryDelayMs?: number;
  maxRetries?: number;
  attachBrowserListeners?: boolean;
  isOnline?: boolean;
}

type SyncListener = (state: TaskSyncState) => void;

interface PendingMutation {
  type: 'upsert' | 'delete';
  userId: string;
  task?: Task;
  deleteFields?: string[];
  timestamp: number;
  seq: number;
  retryCount: number;
  nextRetryAt?: number;
  authRequired?: boolean;
  timerId?: any;
}

const PERMANENT_ERROR_CODES = new Set([
  'permission-denied',
  'invalid-argument',
]);

function isPermanentSyncError(err: any): boolean {
  const code = typeof err?.code === 'string' ? err.code.toLowerCase() : '';
  return PERMANENT_ERROR_CODES.has(code);
}

function isUnauthenticatedSyncError(err: any): boolean {
  const code = typeof err?.code === 'string' ? err.code.toLowerCase() : '';
  return code === 'unauthenticated';
}

export function isFirestoreFieldValue(value: any): boolean {
  return value instanceof FieldValue;
}

export function sanitizeTaskForFirestore(obj: any): any {
  if (obj === null || obj === undefined) return null;
  if (isFirestoreFieldValue(obj)) return obj;
  if (typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj.map(sanitizeTaskForFirestore).filter(v => v !== undefined);
  }
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      clean[key] = sanitizeTaskForFirestore(value);
    }
  }
  return clean;
}

/**
 * Returns only optional fields that previously had a value on `previous`
 * and are explicitly present as `undefined` on `updates` (intentional clear).
 * Omitted keys and untouched undefined fields are never marked for deletion.
 */
export function extractExplicitDeleteFields<T extends Record<string, any>>(
  previous: T,
  updates: Partial<T>,
  allowedFields: readonly (keyof T & string)[]
): string[] {
  const toDelete: string[] = [];
  for (const field of allowedFields) {
    if (
      Object.prototype.hasOwnProperty.call(updates, field) &&
      updates[field] === undefined &&
      previous[field] !== undefined
    ) {
      toDelete.push(field);
    }
  }
  return toDelete;
}

/**
 * Builds a Firestore merge payload while preserving FieldValue sentinels
 * (including deleteField()) and attaching deleteField() only for explicit deletions.
 */
export function buildTaskFirestorePayload(
  task: Task,
  deleteFields?: readonly string[]
): Record<string, any> {
  const payload = sanitizeTaskForFirestore(task) as Record<string, any>;
  if (deleteFields && deleteFields.length > 0) {
    for (const field of deleteFields) {
      if (field && (task as Record<string, any>)[field] === undefined) {
        payload[field] = deleteField();
      }
    }
  }
  return payload;
}

function mergePendingDeleteFields(
  existing: PendingMutation | undefined,
  task: Task,
  incomingDeleteFields?: readonly string[]
): string[] | undefined {
  const merged = new Set<string>(existing?.type === 'upsert' ? existing.deleteFields : undefined);
  if (incomingDeleteFields) {
    for (const field of incomingDeleteFields) {
      if (field) merged.add(field);
    }
  }
  // If a subsequent edit sets a concrete value for a field, cancel its pending deletion.
  for (const field of Array.from(merged)) {
    if ((task as Record<string, any>)[field] !== undefined) {
      merged.delete(field);
    }
  }
  return merged.size > 0 ? Array.from(merged) : undefined;
}

export class TaskSyncService {
  private static instance: TaskSyncService;
  private pendingQueue: Map<string, PendingMutation> = new Map();
  private inFlight: Map<string, Promise<void>> = new Map();
  private listeners: Set<SyncListener> = new Set();
  private activeUserId: string | null = null;
  private awaitingReauth = false;
  private nextSeq = 1;
  private debounceMs: number;
  private maxWaitMs: number;
  private baseRetryDelayMs: number;
  private maxRetryDelayMs: number;
  private maxRetries: number;
  private firstQueuedAt: Map<string, number> = new Map();
  private idleResetTimerId: any = null;
  private isOnline: boolean;
  private writeFn: (userId: string, task: Task, deleteFields?: string[]) => Promise<void>;
  private deleteFn: (userId: string, taskId: string) => Promise<void>;
  private updateLocalCacheFn: (mutatedTask?: Task, deletedTaskId?: string) => void;
  private state: TaskSyncState = {
    status: 'idle',
    pendingCount: 0,
    lastSyncedAt: null,
    lastError: null,
    authRequired: false
  };

  public constructor(options: TaskSyncServiceOptions = {}) {
    this.debounceMs = options.debounceMs ?? 500;
    this.maxWaitMs = options.maxWaitMs ?? 3000;
    this.baseRetryDelayMs = options.baseRetryDelayMs ?? 1000;
    this.maxRetryDelayMs = options.maxRetryDelayMs ?? 30000;
    this.maxRetries = options.maxRetries ?? 5;
    this.isOnline = options.isOnline ?? (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true);
    this.writeFn = options.writeFn ?? (async (userId: string, task: Task, deleteFields?: string[]) => {
      const docRef = doc(db, 'users', userId, 'tasks', task.id);
      const payload = buildTaskFirestorePayload(task, deleteFields);
      await setDoc(docRef, payload, { merge: true });
    });
    this.deleteFn = options.deleteFn ?? (async (userId: string, taskId: string) => {
      const docRef = doc(db, 'users', userId, 'tasks', taskId);
      await deleteDoc(docRef);
    });
    this.updateLocalCacheFn = options.updateLocalCacheFn ?? ((mutatedTask?: Task, deletedTaskId?: string) => {
      this.defaultUpdateLocalCache(mutatedTask, deletedTaskId);
    });

    const shouldAttach = options.attachBrowserListeners ?? (typeof window !== 'undefined');
    if (shouldAttach && typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
      window.addEventListener('beforeunload', this.handleBeforeUnload);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.handleVisibilityChange);
      }
    }
  }

  public static getInstance(): TaskSyncService {
    if (!TaskSyncService.instance) {
      TaskSyncService.instance = new TaskSyncService();
    }
    return TaskSyncService.instance;
  }

  private hasAuthRequired(userId?: string): boolean {
    for (const mutation of this.pendingQueue.values()) {
      if (mutation.authRequired && (!userId || mutation.userId === userId)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Binds the sync queue to the currently authenticated user ID and isolates cross-account state.
   * On sign-out (null), timers are stopped and pending mutations are retained paused until
   * either the same user re-authenticates (resuming them) or a different user signs in (discarding them).
   */
  public setActiveUser(userId: string | null | undefined): void {
    const normalized = userId ? String(userId) : null;

    if (normalized === null) {
      this.activeUserId = null;
      this.awaitingReauth = true;
      this.clearIdleResetTimer();
      this.pendingQueue.forEach(mutation => {
        if (mutation.timerId) {
          clearTimeout(mutation.timerId);
          mutation.timerId = undefined;
        }
      });
      const authRequired = this.hasAuthRequired();
      this.updateState({
        status: authRequired ? 'error' : (this.pendingQueue.size > 0 ? (this.isOnline ? 'pending' : 'offline') : 'idle'),
        authRequired,
        lastError: authRequired ? this.state.lastError : null
      });
      return;
    }

    if (this.activeUserId === normalized && !this.awaitingReauth) {
      if (!this.hasAuthRequired(normalized)) {
        return;
      }
      this.pendingQueue.forEach(mutation => {
        if (mutation.userId === normalized && mutation.authRequired) {
          mutation.authRequired = false;
          mutation.retryCount = 0;
          mutation.nextRetryAt = undefined;
        }
      });
      this.updateState({
        status: this.isOnline ? 'pending' : 'offline',
        authRequired: false,
        lastError: null
      });
      if (this.isOnline) {
        void this.flushAll(normalized, { force: true });
      }
      return;
    }

    this.activeUserId = normalized;
    this.awaitingReauth = false;
    this.clearIdleResetTimer();

    for (const [taskId, mutation] of Array.from(this.pendingQueue.entries())) {
      if (mutation.userId !== normalized) {
        if (mutation.timerId) clearTimeout(mutation.timerId);
        this.pendingQueue.delete(taskId);
        this.firstQueuedAt.delete(taskId);
      } else {
        if (mutation.timerId) {
          clearTimeout(mutation.timerId);
          mutation.timerId = undefined;
        }
        mutation.authRequired = false;
        mutation.retryCount = 0;
        mutation.nextRetryAt = undefined;
      }
    }

    this.updateState({
      status: this.pendingQueue.size > 0 ? (this.isOnline ? 'pending' : 'offline') : 'idle',
      authRequired: false,
      lastError: null
    });

    if (this.isOnline && this.pendingQueue.size > 0) {
      void this.flushAll(normalized, { force: true });
    }
  }

  public getActiveUserId(): string | null {
    return this.activeUserId;
  }

  public getPendingCount(): number {
    return this.pendingQueue.size;
  }

  public handleOnline = () => {
    this.isOnline = true;
    console.log('[TaskSyncService] Network restored. Flushing pending debounced task syncs...');
    if (this.awaitingReauth) {
      const authRequired = this.hasAuthRequired();
      this.updateState({
        status: authRequired ? 'error' : (this.pendingQueue.size > 0 ? 'pending' : 'idle'),
        authRequired
      });
      return;
    }
    // Reset backoff on connectivity recovery for non-auth-blocked mutations
    this.pendingQueue.forEach(mutation => {
      if ((!this.activeUserId || mutation.userId === this.activeUserId) && !mutation.authRequired) {
        mutation.retryCount = 0;
        mutation.nextRetryAt = undefined;
      }
    });
    const authRequired = this.hasAuthRequired(this.activeUserId ?? undefined);
    this.updateState({
      status: authRequired ? 'error' : (this.pendingQueue.size > 0 ? 'pending' : 'idle'),
      authRequired,
      lastError: authRequired ? this.state.lastError : null
    });
    void this.flushAll(this.activeUserId ?? undefined, { force: true });
  };

  public handleOffline = () => {
    this.isOnline = false;
    this.pendingQueue.forEach(mutation => {
      if (mutation.timerId) {
        clearTimeout(mutation.timerId);
        mutation.timerId = undefined;
      }
    });
    console.warn('[TaskSyncService] Network offline. Changes will be buffered locally in safeStorage.');
    this.updateState({ status: 'offline' });
  };

  public handleVisibilityChange = () => {
    if (typeof document === 'undefined' || this.awaitingReauth) return;
    if (document.visibilityState === 'hidden') {
      // Flush pending mutations with their stored owner userId (respecting active backoff)
      if (this.isOnline) {
        void this.flushAll(this.activeUserId ?? undefined);
      }
    } else if (document.visibilityState === 'visible') {
      // Resume any pending mutations whose retry backoff has elapsed without dropping them
      if (this.isOnline && this.pendingQueue.size > 0) {
        void this.flushAll(this.activeUserId ?? undefined);
      }
    }
  };

  public handleBeforeUnload = () => {
    this.flushAllSync();
  };

  public subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): TaskSyncState {
    return { ...this.state };
  }

  private clearIdleResetTimer() {
    if (this.idleResetTimerId) {
      clearTimeout(this.idleResetTimerId);
      this.idleResetTimerId = null;
    }
  }

  private updateState(partial: Partial<TaskSyncState>) {
    this.state = {
      ...this.state,
      ...partial,
      pendingCount: this.pendingQueue.size,
      authRequired: partial.authRequired ?? this.hasAuthRequired()
    };
    this.listeners.forEach(fn => {
      try {
        fn(this.state);
      } catch (err) {
        console.error('[TaskSyncService] Listener error:', err);
      }
    });
  }

  /**
   * Immediately updates local tasks in safeStorage to guarantee 0ms UI latency
   */
  private defaultUpdateLocalCache(mutatedTask?: Task, deletedTaskId?: string) {
    try {
      const stored = safeStorage.get('proton_tasks');
      let tasks: Task[] = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(tasks)) tasks = [];

      if (deletedTaskId) {
        tasks = tasks.filter(t => t.id !== deletedTaskId);
      } else if (mutatedTask) {
        const index = tasks.findIndex(t => t.id === mutatedTask.id);
        if (index !== -1) {
          tasks[index] = mutatedTask;
        } else {
          tasks.unshift(mutatedTask);
        }
      }
      safeStorage.set('proton_tasks', JSON.stringify(tasks));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('storage'));
      }
    } catch (e) {
      console.warn('[TaskSyncService] Failed to update local cache:', e);
    }
  }

  /**
   * Debounces a task upsert (create or update).
   * Coalesces rapid keystrokes or state changes into a single debounced Firestore write.
   */
  public queueTaskUpsert(
    userId: string | undefined | null,
    task: Task,
    debounceDuration = this.debounceMs,
    deleteFields?: readonly string[]
  ) {
    if (!task || !task.id) return;

    // 1. Immediately persist to localStorage for 0ms crash-resilience (never contains FieldValue sentinels)
    this.updateLocalCacheFn(task);

    if (!userId) {
      return;
    }

    const ownerId = String(userId);
    if (this.activeUserId !== ownerId || this.awaitingReauth) {
      this.setActiveUser(ownerId);
    }

    this.clearIdleResetTimer();

    const existing = this.pendingQueue.get(task.id);
    if (existing?.timerId) {
      clearTimeout(existing.timerId);
    }

    const mergedDeleteFields = mergePendingDeleteFields(existing, task, deleteFields);
    const now = Date.now();
    const seq = this.nextSeq++;

    if (!this.isOnline) {
      this.pendingQueue.set(task.id, {
        type: 'upsert',
        userId: ownerId,
        task,
        deleteFields: mergedDeleteFields,
        timestamp: now,
        seq,
        retryCount: 0
      });
      this.updateState({ status: 'offline' });
      return;
    }

    const firstQueued = this.firstQueuedAt.get(task.id) || now;
    this.firstQueuedAt.set(task.id, firstQueued);

    // Max wait guard: if too many edits happen consecutively, force flush
    const timeSinceFirstQueued = now - firstQueued;
    const effectiveDelay = timeSinceFirstQueued >= this.maxWaitMs ? 0 : debounceDuration;

    const timerId = setTimeout(() => {
      void this.commitMutation(ownerId, task.id);
    }, effectiveDelay);

    this.pendingQueue.set(task.id, {
      type: 'upsert',
      userId: ownerId,
      task,
      deleteFields: mergedDeleteFields,
      timestamp: now,
      seq,
      retryCount: 0,
      timerId
    });

    this.updateState({ status: 'pending' });
  }

  /**
   * Queues a task deletion and cancels any pending debounced updates for it.
   */
  public queueTaskDelete(userId: string | undefined | null, taskId: string) {
    if (!taskId) return;

    // 1. Immediately remove from local storage
    this.updateLocalCacheFn(undefined, taskId);

    if (!userId) {
      const existing = this.pendingQueue.get(taskId);
      if (existing?.timerId) clearTimeout(existing.timerId);
      this.pendingQueue.delete(taskId);
      this.firstQueuedAt.delete(taskId);
      this.updateState({ status: this.pendingQueue.size > 0 ? this.state.status : 'idle' });
      return;
    }

    const ownerId = String(userId);
    if (this.activeUserId !== ownerId || this.awaitingReauth) {
      this.setActiveUser(ownerId);
    }

    this.clearIdleResetTimer();

    // 2. Clear pending upsert timer if any
    const existing = this.pendingQueue.get(taskId);
    if (existing?.timerId) {
      clearTimeout(existing.timerId);
    }
    this.firstQueuedAt.delete(taskId);

    const now = Date.now();
    const seq = this.nextSeq++;

    if (!this.isOnline) {
      this.pendingQueue.set(taskId, {
        type: 'delete',
        userId: ownerId,
        timestamp: now,
        seq,
        retryCount: 0
      });
      this.updateState({ status: 'offline' });
      return;
    }

    // For delete, we trigger promptly with a tiny debounce (100ms) to coalesce rapid clicks
    const timerId = setTimeout(() => {
      void this.commitMutation(ownerId, taskId);
    }, 100);

    this.pendingQueue.set(taskId, {
      type: 'delete',
      userId: ownerId,
      timestamp: now,
      seq,
      retryCount: 0,
      timerId
    });

    this.updateState({ status: 'pending' });
  }

  private computeRetryDelay(retryCount: number): number {
    return Math.min(this.baseRetryDelayMs * Math.pow(2, Math.max(0, retryCount - 1)), this.maxRetryDelayMs);
  }

  private scheduleRetry(taskId: string, mutation: PendingMutation, err: any) {
    if (isUnauthenticatedSyncError(err)) {
      // Retain mutation in pendingQueue without auto-retrying until the same user re-authenticates
      if (mutation.timerId) clearTimeout(mutation.timerId);
      mutation.timerId = undefined;
      mutation.nextRetryAt = undefined;
      mutation.authRequired = true;
      this.updateState({
        status: 'error',
        authRequired: true,
        lastError: err?.message || 'Authentication required to sync'
      });
      return;
    }

    if (isPermanentSyncError(err)) {
      // Do not infinitely retry permanent failures (e.g. permission-denied, invalid-argument)
      if (mutation.timerId) clearTimeout(mutation.timerId);
      mutation.timerId = undefined;
      this.pendingQueue.delete(taskId);
      this.firstQueuedAt.delete(taskId);
      this.updateState({
        status: 'error',
        lastError: err?.message || 'Sync failed (permanent error)'
      });
      return;
    }

    if (this.awaitingReauth) {
      if (mutation.timerId) clearTimeout(mutation.timerId);
      mutation.timerId = undefined;
      mutation.nextRetryAt = undefined;
      this.updateState({
        status: this.isOnline ? 'error' : 'offline',
        lastError: err?.message || 'Sync paused until re-authentication'
      });
      return;
    }

    mutation.retryCount += 1;
    if (mutation.retryCount > this.maxRetries) {
      // Cap automatic retries to avoid infinite rapid requests; keep mutation queued for manual/online recovery
      if (mutation.timerId) clearTimeout(mutation.timerId);
      mutation.timerId = undefined;
      mutation.nextRetryAt = undefined;
      this.updateState({
        status: this.isOnline ? 'error' : 'offline',
        lastError: err?.message || 'Sync failed (retry limit reached)'
      });
      return;
    }

    const delayMs = this.computeRetryDelay(mutation.retryCount);
    mutation.nextRetryAt = Date.now() + delayMs;
    if (mutation.timerId) clearTimeout(mutation.timerId);
    mutation.timerId = undefined;

    if (this.isOnline) {
      mutation.timerId = setTimeout(() => {
        void this.commitMutation(mutation.userId, taskId);
      }, delayMs);
    }

    this.updateState({
      status: this.isOnline ? 'error' : 'offline',
      lastError: err?.message || 'Sync failed'
    });
  }

  /**
   * Commits a queued upsert or delete for a specific taskId and strictly verified owner userId.
   */
  private commitMutation(expectedUserId: string, taskId: string): Promise<void> {
    const existingInFlight = this.inFlight.get(taskId);
    if (existingInFlight) {
      return existingInFlight;
    }

    const mutation = this.pendingQueue.get(taskId);
    if (!mutation) {
      this.firstQueuedAt.delete(taskId);
      return Promise.resolve();
    }

    // Strict user isolation: never write a mutation under a different user's account
    if (mutation.userId !== expectedUserId) {
      return Promise.resolve();
    }
    if (this.awaitingReauth || mutation.authRequired) {
      return Promise.resolve();
    }
    if (this.activeUserId !== null && mutation.userId !== this.activeUserId) {
      if (mutation.timerId) clearTimeout(mutation.timerId);
      this.pendingQueue.delete(taskId);
      this.firstQueuedAt.delete(taskId);
      return Promise.resolve();
    }

    if (mutation.timerId) {
      clearTimeout(mutation.timerId);
      mutation.timerId = undefined;
    }

    const attemptSeq = mutation.seq;
    const targetUserId = mutation.userId;

    const work = (async () => {
      this.clearIdleResetTimer();
      this.updateState({ status: 'syncing' });

      try {
        if (mutation.type === 'upsert' && mutation.task) {
          await this.writeFn(targetUserId, mutation.task, mutation.deleteFields);
        } else if (mutation.type === 'delete') {
          await this.deleteFn(targetUserId, taskId);
        }

        this.inFlight.delete(taskId);

        // Only remove the entry if no newer mutation replaced it while this write was in flight
        const current = this.pendingQueue.get(taskId);
        if (current && current.seq === attemptSeq && current.userId === targetUserId) {
          if (current.timerId) clearTimeout(current.timerId);
          this.pendingQueue.delete(taskId);
          this.firstQueuedAt.delete(taskId);
        } else if (
          current &&
          current.userId === targetUserId &&
          !current.timerId &&
          !current.authRequired &&
          !this.awaitingReauth &&
          this.isOnline
        ) {
          // A newer edit arrived while in-flight and had its timer cleared; schedule it promptly
          current.timerId = setTimeout(() => {
            void this.commitMutation(current.userId, taskId);
          }, 0);
        }

        if (this.activeUserId !== null && this.activeUserId !== targetUserId) {
          return;
        }

        const authRequired = this.hasAuthRequired(this.activeUserId ?? undefined);
        const isQueueEmpty = this.pendingQueue.size === 0 && this.inFlight.size === 0;
        this.updateState({
          status: authRequired
            ? 'error'
            : (isQueueEmpty ? 'synced' : (this.inFlight.size > 0 ? 'syncing' : 'pending')),
          authRequired,
          lastSyncedAt: Date.now(),
          lastError: authRequired ? this.state.lastError : null
        });

        if (isQueueEmpty) {
          this.idleResetTimerId = setTimeout(() => {
            if (this.pendingQueue.size === 0 && this.inFlight.size === 0) {
              this.updateState({ status: 'idle' });
            }
          }, 1500);
        }
      } catch (err: any) {
        this.inFlight.delete(taskId);
        console.warn(`[TaskSyncService] ${mutation.type} failed for task ${taskId}:`, err?.message || err);

        // Ignore stale error if active user switched away during flight
        if (this.activeUserId !== null && this.activeUserId !== targetUserId) {
          return;
        }

        const current = this.pendingQueue.get(taskId);
        if (!current || current.seq !== attemptSeq || current.userId !== targetUserId) {
          if (
            current &&
            current.userId === targetUserId &&
            !current.timerId &&
            !current.authRequired &&
            !this.awaitingReauth &&
            this.isOnline
          ) {
            current.timerId = setTimeout(() => {
              void this.commitMutation(current.userId, taskId);
            }, 0);
          }
          return;
        }

        this.scheduleRetry(taskId, current, err);
      }
    })();

    this.inFlight.set(taskId, work);
    return work;
  }

  /**
   * Flushes pending mutations using each mutation's stored owner userId.
   * When `userId` is supplied, strictly only flushes mutations belonging to that user.
   * Awaits any already in-flight write for matching mutations without sending duplicates.
   */
  public async flushAll(userId?: string, options: { force?: boolean } = {}): Promise<void> {
    if (this.awaitingReauth) return;
    if (this.pendingQueue.size === 0 && this.inFlight.size === 0) return;

    const filterUserId = userId ?? this.activeUserId ?? undefined;
    const now = Date.now();
    const entries = Array.from(this.pendingQueue.entries());
    const pendingPromises: Promise<void>[] = [];

    for (const [taskId, mutation] of entries) {
      if (filterUserId && mutation.userId !== filterUserId) {
        continue;
      }
      if (mutation.authRequired) {
        continue;
      }
      const inFlightPromise = this.inFlight.get(taskId);
      if (inFlightPromise) {
        pendingPromises.push(inFlightPromise);
        continue;
      }
      if (!options.force && mutation.nextRetryAt && mutation.nextRetryAt > now) {
        // Respect active exponential backoff window unless forced (e.g. network restored / logout flush)
        continue;
      }
      if (mutation.timerId) {
        clearTimeout(mutation.timerId);
        mutation.timerId = undefined;
      }
      pendingPromises.push(this.commitMutation(mutation.userId, taskId));
    }

    if (pendingPromises.length > 0) {
      await Promise.all(pendingPromises);
    }
  }

  /**
   * Unload safety handler: stops JS timers so callbacks do not run post-unload,
   * while preserving `pendingQueue` entries and NEVER marking unsent mutations as synced.
   * Note: Asynchronous Firestore SDK writes cannot be guaranteed to complete synchronously during browser unload.
   */
  public flushAllSync() {
    this.clearIdleResetTimer();
    if (this.pendingQueue.size === 0) return;
    this.pendingQueue.forEach(m => {
      if (m.timerId) {
        clearTimeout(m.timerId);
        m.timerId = undefined;
      }
    });
  }
}

export const taskSyncService = TaskSyncService.getInstance();
