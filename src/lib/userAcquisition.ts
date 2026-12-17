import { getAdditionalUserInfo, type User, type UserCredential } from 'firebase/auth';
import {
  doc,
  runTransaction,
  Timestamp,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import {
  getAttributionSnapshot,
  type AttributionClickIds,
  type AttributionData,
  type AttributionSnapshot,
} from '../utils/attribution';

export type SignupMethod = 'email' | 'google';

export interface UserAcquisitionRecord {
  createdAt: Timestamp;
  signupMethod: SignupMethod;
  firstTouchAttribution: AttributionData | null;
  lastTouchAttribution: AttributionData | null;
}

export interface EnsureUserAcquisitionResult {
  status: 'created_new' | 'recovered_partial' | 'existing_preserved' | 'error';
  created: boolean;
  record: UserAcquisitionRecord | null;
  error?: unknown;
}

export interface AcquisitionUserLike {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  metadata?: {
    creationTime?: string | null;
    lastSignInTime?: string | null;
  } | null;
  providerData?: Array<{ providerId?: string | null } | null> | null;
}

export interface UserAcquisitionFirestoreDeps {
  createDocRef?: (db: Firestore, uid: string) => DocumentReference;
  runTransactionFn?: <T>(
    db: Firestore,
    updateFunction: (tx: {
      get: (ref: any) => Promise<{ exists: () => boolean; data?: () => any }>;
      set: (ref: any, data: Record<string, unknown>) => void;
    }) => Promise<T>
  ) => Promise<T>;
}

export interface EnsureUserAcquisitionParams {
  db: Firestore;
  user: AcquisitionUserLike;
  signupMethod: SignupMethod;
  isNewUser: boolean;
  additionalFields?: Record<string, unknown>;
  getSnapshot?: () => AttributionSnapshot;
  nowFn?: () => Timestamp;
  deps?: UserAcquisitionFirestoreDeps;
}

const CLICK_ID_KEYS = [
  'gclid',
  'fbclid',
  'ttclid',
  'msclkid',
  'wbraid',
  'gbraid',
] as const;

// Coordinates concurrent Auth state observers (e.g., App.fetchUserStats) with active signup writes.
const activeSignupGates = new Set<Promise<void>>();

export function acquireSignupGate(): () => void {
  let released = false;
  let resolveGate: () => void = () => {};
  const gatePromise = new Promise<void>((resolve) => {
    resolveGate = resolve;
  });
  activeSignupGates.add(gatePromise);

  return () => {
    if (released) return;
    released = true;
    activeSignupGates.delete(gatePromise);
    resolveGate();
  };
}

export async function waitForActiveSignupGate(timeoutMs: number = 5000): Promise<void> {
  if (activeSignupGates.size === 0) return;
  const pending = Array.from(activeSignupGates);
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    await Promise.race([
      Promise.allSettled(pending).then(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

// Per-UID in-flight write serialization to keep repeated concurrent invocations idempotent.
const inFlightAcquisitionByUid = new Map<string, Promise<EnsureUserAcquisitionResult>>();

function cleanClickIds(raw: AttributionClickIds | null | undefined): AttributionClickIds {
  const cleaned: AttributionClickIds = {};
  if (!raw || typeof raw !== 'object') return cleaned;
  for (const key of CLICK_ID_KEYS) {
    const val = raw[key];
    if (typeof val === 'string' && val.length > 0) {
      cleaned[key] = val;
    }
  }
  return cleaned;
}

export function toAttributionData(
  record: AttributionData | null | undefined
): AttributionData | null {
  if (!record || typeof record !== 'object') return null;
  if (typeof record.timestamp !== 'number' || !Number.isFinite(record.timestamp)) {
    return null;
  }

  return {
    source: typeof record.source === 'string' ? record.source : null,
    medium: typeof record.medium === 'string' ? record.medium : null,
    campaign: typeof record.campaign === 'string' ? record.campaign : null,
    content: typeof record.content === 'string' ? record.content : null,
    term: typeof record.term === 'string' ? record.term : null,
    clickIds: cleanClickIds(record.clickIds),
    referrer: typeof record.referrer === 'string' ? record.referrer : null,
    landingPath:
      typeof record.landingPath === 'string' && record.landingPath.length > 0
        ? record.landingPath
        : '/',
    timestamp: record.timestamp,
  };
}

export function resolveAuthCreationTimestamp(
  user: Pick<AcquisitionUserLike, 'metadata'> | null | undefined,
  nowFn: () => Timestamp = () => Timestamp.now()
): Timestamp {
  const creationTime = user?.metadata?.creationTime;
  if (typeof creationTime === 'string' && creationTime.trim().length > 0) {
    const parsedMs = Date.parse(creationTime);
    if (Number.isFinite(parsedMs) && parsedMs > 0) {
      return Timestamp.fromMillis(parsedMs);
    }
  }
  return nowFn();
}

export function inferSignupMethodFromUser(
  user: Pick<AcquisitionUserLike, 'providerData'> | null | undefined,
  fallback: SignupMethod = 'email'
): SignupMethod {
  const providers = Array.isArray(user?.providerData) ? user.providerData : [];
  for (const provider of providers) {
    if (provider?.providerId === 'google.com') {
      return 'google';
    }
  }
  for (const provider of providers) {
    if (provider?.providerId === 'password') {
      return 'email';
    }
  }
  return fallback;
}

export function resolveIsNewGoogleUser(
  credential: UserCredential | { user?: AcquisitionUserLike; _tokenResponse?: { isNewUser?: boolean } } | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!credential) return false;

  try {
    const info = getAdditionalUserInfo(credential as UserCredential);
    if (info && typeof info.isNewUser === 'boolean') {
      return info.isNewUser;
    }
  } catch {
    // Fall back safely when running with mocked credentials or partial SDK payloads
  }

  const tokenResp = (credential as any)?._tokenResponse;
  if (tokenResp && typeof tokenResp.isNewUser === 'boolean') {
    return tokenResp.isNewUser;
  }

  const creationStr = credential.user?.metadata?.creationTime;
  const lastSignInStr = credential.user?.metadata?.lastSignInTime;
  if (creationStr && lastSignInStr) {
    const createdMs = Date.parse(creationStr);
    const lastSignInMs = Date.parse(lastSignInStr);
    if (Number.isFinite(createdMs) && Number.isFinite(lastSignInMs)) {
      return (
        Math.abs(lastSignInMs - createdMs) <= 5000 &&
        Math.abs(nowMs - createdMs) <= 60_000
      );
    }
  }

  return false;
}

function sanitizeAdditionalProfileFields(
  fields: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!fields || typeof fields !== 'object') return {};
  const blockedKeys = new Set([
    'createdAt',
    'signupMethod',
    'firstTouchAttribution',
    'lastTouchAttribution',
    'role',
    'securityPin',
    'securityPinEnabled',
    'securityPinMeta',
  ]);
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(fields)) {
    if (blockedKeys.has(key) || val === undefined) continue;
    out[key] = val;
  }
  return out;
}

function readSafeAttributionSnapshot(
  getSnapshot: () => AttributionSnapshot
): AttributionSnapshot {
  try {
    const snap = getSnapshot();
    return {
      firstTouch: snap?.firstTouch ?? null,
      lastTouch: snap?.lastTouch ?? null,
    };
  } catch {
    return {
      firstTouch: null,
      lastTouch: null,
    };
  }
}

export async function ensureUserAcquisitionRecord(
  params: EnsureUserAcquisitionParams
): Promise<EnsureUserAcquisitionResult> {
  const uid = params.user?.uid;
  if (!uid || typeof uid !== 'string') {
    throw new Error('ensureUserAcquisitionRecord requires a valid user UID');
  }

  const existingInFlight = inFlightAcquisitionByUid.get(uid);
  if (existingInFlight) {
    await existingInFlight.catch(() => undefined);
  }

  const runPromise = (async (): Promise<EnsureUserAcquisitionResult> => {
    const createRef =
      params.deps?.createDocRef ?? ((firestoreDb: Firestore, id: string) => doc(firestoreDb, 'users', id));
    const txRunner =
      params.deps?.runTransactionFn ??
      (<T>(
        firestoreDb: Firestore,
        fn: (tx: {
          get: (ref: any) => Promise<{ exists: () => boolean; data?: () => any }>;
          set: (ref: any, data: Record<string, unknown>) => void;
        }) => Promise<T>
      ) => runTransaction(firestoreDb, fn as any));

    const userDocRef = createRef(params.db, uid);

    return txRunner(params.db, async (tx) => {
      const existingSnap = await tx.get(userDocRef);
      if (existingSnap.exists()) {
        // Strict immutability: never overwrite createdAt, signupMethod, attribution, or existing profile fields.
        return {
          status: 'existing_preserved',
          created: false,
          record: null,
        };
      }

      const nowFn = params.nowFn ?? (() => Timestamp.now());
      const createdAt = resolveAuthCreationTimestamp(params.user, nowFn);
      const safeAdditional = sanitizeAdditionalProfileFields(params.additionalFields);

      if (params.isNewUser) {
        const snapshot = readSafeAttributionSnapshot(
          params.getSnapshot ?? (() => getAttributionSnapshot())
        );
        const record: UserAcquisitionRecord = {
          createdAt,
          signupMethod: params.signupMethod,
          firstTouchAttribution: toAttributionData(snapshot.firstTouch),
          lastTouchAttribution: toAttributionData(snapshot.lastTouch),
        };

        tx.set(userDocRef, {
          uid,
          email: params.user.email ?? null,
          ...safeAdditional,
          ...record,
        });

        return {
          status: 'created_new',
          created: true,
          record,
        };
      }

      // Partial account recovery: Auth existed earlier, Firestore doc missing.
      // Preserve real Auth creationTime and DO NOT fabricate current session attribution as first-touch.
      const record: UserAcquisitionRecord = {
        createdAt,
        signupMethod: inferSignupMethodFromUser(params.user, params.signupMethod),
        firstTouchAttribution: null,
        lastTouchAttribution: null,
      };

      tx.set(userDocRef, {
        uid,
        email: params.user.email ?? null,
        ...safeAdditional,
        ...record,
      });

      return {
        status: 'recovered_partial',
        created: true,
        record,
      };
    });
  })();

  inFlightAcquisitionByUid.set(uid, runPromise);
  try {
    return await runPromise;
  } finally {
    if (inFlightAcquisitionByUid.get(uid) === runPromise) {
      inFlightAcquisitionByUid.delete(uid);
    }
  }
}

export async function safeEnsureUserAcquisitionRecord(
  params: EnsureUserAcquisitionParams
): Promise<EnsureUserAcquisitionResult> {
  try {
    return await ensureUserAcquisitionRecord(params);
  } catch (error: any) {
    if (error?.code !== 'unavailable') {
      console.warn(
        '[UserAcquisition] Firestore write failed cleanly without affecting Auth account:',
        error
      );
    }
    return {
      status: 'error',
      created: false,
      record: null,
      error,
    };
  }
}

export type { AttributionData, User };
