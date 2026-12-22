import { doc, setDoc, deleteDoc, deleteField, FieldValue, collection, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import { Project } from '../types';
import { safeStorage } from './safeStorage';

export type ProjectSyncStatus = 'idle' | 'pending' | 'syncing' | 'synced' | 'error' | 'offline';

export interface ProjectSyncState {
  status: ProjectSyncStatus;
  pendingCount: number;
  lastSyncedAt: number | null;
  lastError: string | null;
  authRequired?: boolean;
}

export const CLEARABLE_PROJECT_FIELDS = [
  'nameGe',
  'description',
  'descriptionGe',
  'targetDate',
  'notes',
] as const;

export interface ProjectSyncServiceOptions {
  writeFn?: (userId: string, project: Project, deleteFields?: string[]) => Promise<void>;
  deleteFn?: (userId: string, projectId: string) => Promise<void>;
  fetchFn?: (userId: string) => Promise<Project[]>;
  updateLocalCacheFn?: (mutatedProject?: Project, deletedProjectId?: string) => void;
  debounceMs?: number;
  baseRetryDelayMs?: number;
  maxRetryDelayMs?: number;
  maxRetries?: number;
  attachBrowserListeners?: boolean;
  isOnline?: boolean;
}

type SyncListener = (state: ProjectSyncState) => void;

interface PendingMutation {
  type: 'upsert' | 'delete';
  userId: string;
  project?: Project;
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

export function sanitizeProjectForFirestore(obj: any): any {
  if (obj === null || obj === undefined) return null;
  if (obj instanceof FieldValue) return obj;
  if (typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj.map(sanitizeProjectForFirestore).filter(v => v !== undefined);
  }
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      clean[key] = sanitizeProjectForFirestore(value);
    }
  }
  return clean;
}

/**
 * Builds a Firestore merge payload while preserving FieldValue sentinels
 * (including deleteField()) and attaching deleteField() only for explicit deletions.
 */
export function buildProjectFirestorePayload(
  project: Project,
  deleteFields?: readonly string[]
): Record<string, any> {
  const payload = sanitizeProjectForFirestore(project) as Record<string, any>;
  if (deleteFields && deleteFields.length > 0) {
    for (const field of deleteFields) {
      if (field && (project as Record<string, any>)[field] === undefined) {
        payload[field] = deleteField();
      }
    }
  }
  return payload;
}

function mergePendingDeleteFields(
  existing: PendingMutation | undefined,
  project: Project,
  incomingDeleteFields?: readonly string[]
): string[] | undefined {
  const merged = new Set<string>(existing?.type === 'upsert' ? existing.deleteFields : undefined);
  if (incomingDeleteFields) {
    for (const field of incomingDeleteFields) {
      if (field) merged.add(field);
    }
  }
  for (const field of Array.from(merged)) {
    if ((project as Record<string, any>)[field] !== undefined) {
      merged.delete(field);
    }
  }
  return merged.size > 0 ? Array.from(merged) : undefined;
}

export class ProjectSyncService {
  private static instance: ProjectSyncService;
  private pendingQueue: Map<string, PendingMutation> = new Map();
  private inFlight: Map<string, Promise<void>> = new Map();
  private listeners: Set<SyncListener> = new Set();
  private activeUserId: string | null = null;
  private awaitingReauth = false;
  private nextSeq = 1;
  private debounceMs: number;
  private baseRetryDelayMs: number;
  private maxRetryDelayMs: number;
  private maxRetries: number;
  private idleResetTimerId: any = null;
  private isOnline: boolean;
  private writeFn: (userId: string, project: Project, deleteFields?: string[]) => Promise<void>;
  private deleteFn: (userId: string, projectId: string) => Promise<void>;
  private fetchFn: (userId: string) => Promise<Project[]>;
  private updateLocalCacheFn: (mutatedProject?: Project, deletedProjectId?: string) => void;
  private state: ProjectSyncState = {
    status: 'idle',
    pendingCount: 0,
    lastSyncedAt: null,
    lastError: null,
    authRequired: false
  };

  public constructor(options: ProjectSyncServiceOptions = {}) {
    this.debounceMs = options.debounceMs ?? 400;
    this.baseRetryDelayMs = options.baseRetryDelayMs ?? 1000;
    this.maxRetryDelayMs = options.maxRetryDelayMs ?? 30000;
    this.maxRetries = options.maxRetries ?? 5;
    this.isOnline = options.isOnline ?? (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true);
    this.writeFn = options.writeFn ?? (async (userId: string, project: Project, deleteFields?: string[]) => {
      const payload = buildProjectFirestorePayload(project, deleteFields);
      const docRef = doc(db, 'users', userId, 'projects', project.id);
      await setDoc(docRef, payload, { merge: true });
    });
    this.deleteFn = options.deleteFn ?? (async (userId: string, projectId: string) => {
      const docRef = doc(db, 'users', userId, 'projects', projectId);
      await deleteDoc(docRef);
    });
    this.fetchFn = options.fetchFn ?? (async (userId: string) => {
      const projectsRef = collection(db, 'users', userId, 'projects');
      const snap = await getDocs(projectsRef);
      const loaded: Project[] = [];

      snap.forEach(d => {
        const data = d.data();
        if (data && data.id && data.name) {
          loaded.push({
            id: String(data.id),
            name: String(data.name),
            nameGe: data.nameGe ? String(data.nameGe) : undefined,
            description: data.description ? String(data.description) : undefined,
            descriptionGe: data.descriptionGe ? String(data.descriptionGe) : undefined,
            color: data.color ? String(data.color) : undefined,
            icon: data.icon ? String(data.icon) : undefined,
            targetDate: typeof data.targetDate === 'number' ? data.targetDate : undefined,
            notes: data.notes ? String(data.notes) : undefined,
            createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
            updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : undefined
          });
        }
      });

      return loaded;
    });
    this.updateLocalCacheFn = options.updateLocalCacheFn ?? ((mutatedProject?: Project, deletedProjectId?: string) => {
      this.defaultUpdateLocalCache(mutatedProject, deletedProjectId);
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

  public static getInstance(): ProjectSyncService {
    if (!ProjectSyncService.instance) {
      ProjectSyncService.instance = new ProjectSyncService();
    }
    return ProjectSyncService.instance;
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

    for (const [projectId, mutation] of Array.from(this.pendingQueue.entries())) {
      if (mutation.userId !== normalized) {
        if (mutation.timerId) clearTimeout(mutation.timerId);
        this.pendingQueue.delete(projectId);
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
    if (this.awaitingReauth) {
      const authRequired = this.hasAuthRequired();
      this.updateState({
        status: authRequired ? 'error' : (this.pendingQueue.size > 0 ? 'pending' : 'idle'),
        authRequired
      });
      return;
    }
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
    this.updateState({ status: 'offline' });
  };

  public handleVisibilityChange = () => {
    if (typeof document === 'undefined' || this.awaitingReauth) return;
    if (document.visibilityState === 'hidden') {
      if (this.isOnline) {
        void this.flushAll(this.activeUserId ?? undefined);
      }
    } else if (document.visibilityState === 'visible') {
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

  public getState(): ProjectSyncState {
    return { ...this.state };
  }

  private clearIdleResetTimer() {
    if (this.idleResetTimerId) {
      clearTimeout(this.idleResetTimerId);
      this.idleResetTimerId = null;
    }
  }

  private updateState(partial: Partial<ProjectSyncState>) {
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
        console.error('[ProjectSyncService] Listener error:', err);
      }
    });
  }

  /**
   * Reads safely from local cache
   */
  public getLocalProjects(): Project[] {
    try {
      const stored = safeStorage.get('proton_projects');
      const parsed = stored ? JSON.parse(stored) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  /**
   * Fetches projects from Firestore under users/{userId}/projects with safe fallback to local cache
   */
  public async fetchProjects(userId: string): Promise<Project[]> {
    if (!userId) {
      return this.getLocalProjects();
    }

    try {
      this.updateState({ status: 'syncing' });
      const loaded = await this.fetchFn(userId);

      // Update local cache
      safeStorage.set('proton_projects', JSON.stringify(loaded));
      this.updateState({
        status: this.pendingQueue.size > 0 ? 'pending' : 'idle',
        lastSyncedAt: Date.now(),
        lastError: null
      });

      return loaded;
    } catch (err: any) {
      console.warn('[ProjectSyncService] fetchProjects failed, falling back to local cache:', err);
      this.updateState({
        status: 'error',
        lastError: err?.message || 'Failed to fetch projects'
      });
      return this.getLocalProjects();
    }
  }

  /**
   * Immediately updates local projects in safeStorage to guarantee 0ms UI latency
   */
  private defaultUpdateLocalCache(mutatedProject?: Project, deletedProjectId?: string) {
    try {
      const stored = safeStorage.get('proton_projects');
      let projects: Project[] = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(projects)) projects = [];

      if (deletedProjectId) {
        projects = projects.filter(p => p.id !== deletedProjectId);
      } else if (mutatedProject) {
        const index = projects.findIndex(p => p.id === mutatedProject.id);
        if (index !== -1) {
          projects[index] = mutatedProject;
        } else {
          projects.unshift(mutatedProject);
        }
      }
      safeStorage.set('proton_projects', JSON.stringify(projects));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('storage'));
      }
    } catch (e) {
      console.warn('[ProjectSyncService] Failed to update local cache:', e);
    }
  }

  public queueProjectUpsert(
    userId: string | undefined | null,
    project: Project,
    debounceDuration = this.debounceMs,
    deleteFields?: readonly string[]
  ) {
    if (!project || !project.id) return;

    this.updateLocalCacheFn(project);

    if (!userId) {
      return;
    }

    const ownerId = String(userId);
    if (this.activeUserId !== ownerId || this.awaitingReauth) {
      this.setActiveUser(ownerId);
    }

    this.clearIdleResetTimer();

    const existing = this.pendingQueue.get(project.id);
    if (existing?.timerId) {
      clearTimeout(existing.timerId);
    }

    const mergedDeleteFields = mergePendingDeleteFields(existing, project, deleteFields);
    const now = Date.now();
    const seq = this.nextSeq++;

    if (!this.isOnline) {
      this.pendingQueue.set(project.id, {
        type: 'upsert',
        userId: ownerId,
        project,
        deleteFields: mergedDeleteFields,
        timestamp: now,
        seq,
        retryCount: 0
      });
      this.updateState({ status: 'offline' });
      return;
    }

    const timerId = setTimeout(() => {
      void this.commitMutation(ownerId, project.id);
    }, debounceDuration);

    this.pendingQueue.set(project.id, {
      type: 'upsert',
      userId: ownerId,
      project,
      deleteFields: mergedDeleteFields,
      timestamp: now,
      seq,
      retryCount: 0,
      timerId
    });

    this.updateState({ status: 'pending' });
  }

  public queueProjectDelete(userId: string | undefined | null, projectId: string) {
    if (!projectId) return;

    this.updateLocalCacheFn(undefined, projectId);

    if (!userId) {
      const existing = this.pendingQueue.get(projectId);
      if (existing?.timerId) clearTimeout(existing.timerId);
      this.pendingQueue.delete(projectId);
      this.updateState({ status: this.pendingQueue.size > 0 ? this.state.status : 'idle' });
      return;
    }

    const ownerId = String(userId);
    if (this.activeUserId !== ownerId || this.awaitingReauth) {
      this.setActiveUser(ownerId);
    }

    this.clearIdleResetTimer();

    const existing = this.pendingQueue.get(projectId);
    if (existing?.timerId) {
      clearTimeout(existing.timerId);
    }

    const now = Date.now();
    const seq = this.nextSeq++;

    if (!this.isOnline) {
      this.pendingQueue.set(projectId, {
        type: 'delete',
        userId: ownerId,
        timestamp: now,
        seq,
        retryCount: 0
      });
      this.updateState({ status: 'offline' });
      return;
    }

    const timerId = setTimeout(() => {
      void this.commitMutation(ownerId, projectId);
    }, 100);

    this.pendingQueue.set(projectId, {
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

  private scheduleRetry(projectId: string, mutation: PendingMutation, err: any) {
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
      if (mutation.timerId) clearTimeout(mutation.timerId);
      mutation.timerId = undefined;
      this.pendingQueue.delete(projectId);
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
        void this.commitMutation(mutation.userId, projectId);
      }, delayMs);
    }

    this.updateState({
      status: this.isOnline ? 'error' : 'offline',
      lastError: err?.message || 'Sync failed'
    });
  }

  private commitMutation(expectedUserId: string, projectId: string): Promise<void> {
    const existingInFlight = this.inFlight.get(projectId);
    if (existingInFlight) {
      return existingInFlight;
    }

    const mutation = this.pendingQueue.get(projectId);
    if (!mutation) return Promise.resolve();

    if (mutation.userId !== expectedUserId) {
      return Promise.resolve();
    }
    if (this.awaitingReauth || mutation.authRequired) {
      return Promise.resolve();
    }
    if (this.activeUserId !== null && mutation.userId !== this.activeUserId) {
      if (mutation.timerId) clearTimeout(mutation.timerId);
      this.pendingQueue.delete(projectId);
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
        if (mutation.type === 'upsert' && mutation.project) {
          await this.writeFn(targetUserId, mutation.project, mutation.deleteFields);
        } else if (mutation.type === 'delete') {
          await this.deleteFn(targetUserId, projectId);
        }

        this.inFlight.delete(projectId);

        const current = this.pendingQueue.get(projectId);
        if (current && current.seq === attemptSeq && current.userId === targetUserId) {
          if (current.timerId) clearTimeout(current.timerId);
          this.pendingQueue.delete(projectId);
        } else if (
          current &&
          current.userId === targetUserId &&
          !current.timerId &&
          !current.authRequired &&
          !this.awaitingReauth &&
          this.isOnline
        ) {
          current.timerId = setTimeout(() => {
            void this.commitMutation(current.userId, projectId);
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
        this.inFlight.delete(projectId);
        console.warn(`[ProjectSyncService] ${mutation.type} failed for project ${projectId}:`, err?.message || err);

        if (this.activeUserId !== null && this.activeUserId !== targetUserId) {
          return;
        }

        const current = this.pendingQueue.get(projectId);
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
              void this.commitMutation(current.userId, projectId);
            }, 0);
          }
          return;
        }

        this.scheduleRetry(projectId, current, err);
      }
    })();

    this.inFlight.set(projectId, work);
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

    for (const [projectId, mutation] of entries) {
      if (filterUserId && mutation.userId !== filterUserId) {
        continue;
      }
      if (mutation.authRequired) {
        continue;
      }
      const inFlightPromise = this.inFlight.get(projectId);
      if (inFlightPromise) {
        pendingPromises.push(inFlightPromise);
        continue;
      }
      if (!options.force && mutation.nextRetryAt && mutation.nextRetryAt > now) {
        continue;
      }
      if (mutation.timerId) {
        clearTimeout(mutation.timerId);
        mutation.timerId = undefined;
      }
      pendingPromises.push(this.commitMutation(mutation.userId, projectId));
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

export const projectSyncService = ProjectSyncService.getInstance();
