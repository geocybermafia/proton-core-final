import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onDocumentCreated, onDocumentDeleted, onDocumentUpdated } from "firebase-functions/v2/firestore";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import * as crypto from "crypto";

// Initialize Firebase Admin SDK (Only once)
if (!getApps().length) {
  initializeApp();
}

const DATABASE_ID = process.env.FIRESTORE_DATABASE_ID || "ai-studio-01dfb83a-da41-4952-8647-6368b0e05d51";
const db = (() => {
  try {
    return getFirestore(DATABASE_ID);
  } catch {
    return getFirestore();
  }
})();

const adminAuth = getAuth();

export const ALLOWED_SECURE_TRANSACTION_TYPES = ['PURCHASE', 'DEPOSIT', 'TRANSFER', 'PAYOUT'] as const;
export type SecureTransactionType = (typeof ALLOWED_SECURE_TRANSACTION_TYPES)[number];

export interface SecureTransactionRequest {
  buyerId: string;
  sellerId: string;
  amount: number;
  itemTitle: string;
  listingId?: string;
  type?: SecureTransactionType;
}

const MAX_TRANSACTION_ID_LEN = 128;
const MAX_ITEM_TITLE_LEN = 200;

/**
 * Pure, testable handler for `processSecureTransaction`.
 *
 * Phase 1 Financial Security Policy:
 * - Enforces authentication and strict runtime allowlist & payload validation.
 * - Blocks arbitrary client-initiated DEPOSIT and TRANSFER ledger writes.
 * - Blocks arbitrary client-initiated PURCHASE ledger writes (PROTON uses direct
 *   buyer-seller settlement backed by Firestore-verified `/orders`, not unverified ledger minting).
 * - Blocks PAYOUT requests while payouts are temporarily disabled.
 */
export async function handleProcessSecureTransaction(
  rawData: unknown,
  authContext: { uid?: string } | null | undefined
): Promise<never> {
  // 1. STRICT AUTHENTICATION GUARD
  if (!authContext || typeof authContext.uid !== 'string' || authContext.uid.trim().length === 0) {
    throw new HttpsError(
      "unauthenticated",
      "Authentication required. Only logged-in users can execute financial transactions."
    );
  }

  const callerUid = authContext.uid;

  // 2. RUNTIME PAYLOAD & ALLOWLIST VALIDATION (Never rely solely on TypeScript types)
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
    throw new HttpsError("invalid-argument", "Transaction payload must be a JSON object.");
  }

  const payload = rawData as Record<string, unknown>;
  const rawType = payload.type === undefined ? 'PURCHASE' : payload.type;

  if (
    typeof rawType !== 'string' ||
    !(ALLOWED_SECURE_TRANSACTION_TYPES as readonly string[]).includes(rawType)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Invalid transaction type. Allowed types are PURCHASE, DEPOSIT, TRANSFER, or PAYOUT."
    );
  }
  const txType = rawType as SecureTransactionType;

  const buyerId = payload.buyerId;
  if (typeof buyerId !== 'string' || buyerId.trim().length === 0 || buyerId.length > MAX_TRANSACTION_ID_LEN) {
    throw new HttpsError("invalid-argument", "buyerId must be a valid non-empty string.");
  }

  // Prevent impersonation / cross-user ledger manipulation
  if (callerUid !== buyerId) {
    throw new HttpsError(
      "permission-denied",
      "Unauthorized transaction. Calling user ID must match the buyer ID."
    );
  }

  const sellerId = payload.sellerId;
  if (typeof sellerId !== 'string' || sellerId.trim().length === 0 || sellerId.length > MAX_TRANSACTION_ID_LEN) {
    throw new HttpsError("invalid-argument", "sellerId must be a valid non-empty string.");
  }

  const amount = payload.amount;
  if (typeof amount !== 'number' || Number.isNaN(amount) || !Number.isFinite(amount) || amount <= 0) {
    throw new HttpsError("invalid-argument", "Amount must be a positive finite number greater than 0.");
  }

  const itemTitle = payload.itemTitle;
  if (typeof itemTitle !== 'string' || itemTitle.trim().length === 0 || itemTitle.trim().length > MAX_ITEM_TITLE_LEN) {
    throw new HttpsError("invalid-argument", "itemTitle is required and must be a non-empty string (max 200 chars).");
  }

  if (payload.listingId !== undefined && payload.listingId !== null) {
    if (
      typeof payload.listingId !== 'string' ||
      payload.listingId.trim().length === 0 ||
      payload.listingId.length > MAX_TRANSACTION_ID_LEN
    ) {
      throw new HttpsError("invalid-argument", "listingId must be a valid non-empty string when provided.");
    }
  }

  // 3. BLOCK ARBITRARY CLIENT-INITIATED DEPOSIT & TRANSFER
  if (txType === 'DEPOSIT' || txType === 'TRANSFER') {
    throw new HttpsError(
      "permission-denied",
      `${txType} transactions from client requests are disabled to prevent unauthorized balance inflation or cross-user ledger injection.`
    );
  }

  // 4. BLOCK ARBITRARY CLIENT-INITIATED PURCHASE LEDGER WRITES
  if (txType === 'PURCHASE') {
    throw new HttpsError(
      "permission-denied",
      "Direct client-initiated PURCHASE ledger writes are disabled. PROTON uses direct buyer-seller settlement backed by verified /orders records."
    );
  }

  // 5. BLOCK PAYOUT REQUESTS WHILE PAYOUTS ARE TEMPORARILY DISABLED
  if (txType === 'PAYOUT') {
    throw new HttpsError(
      "failed-precondition",
      "Payout and withdrawal operations are temporarily disabled."
    );
  }

  throw new HttpsError("permission-denied", "Unsupported financial operation.");
}

/**
 * Serverless Callable Function: processSecureTransaction
 *
 * Legacy client financial ledger callable — all unverified client write paths
 * (DEPOSIT, TRANSFER, PURCHASE) and temporarily removed PAYOUT flows are strictly blocked.
 */
export const processSecureTransaction = onCall<SecureTransactionRequest>(async (request) => {
  return handleProcessSecureTransaction(request.data, request.auth);
});

// =======================================================
// ZERO-TRUST STEP-UP VERIFICATION & PIN FUNCTIONS
// =======================================================

export type StepUpScope = 'updateSecurityPin' | 'resetUserWorkspace' | 'changeEmail' | 'manageAccessKeys' | 'generalStepUp';

const ALLOWED_STEP_UP_SCOPES: readonly StepUpScope[] = [
  'updateSecurityPin',
  'resetUserWorkspace',
  'changeEmail',
  'manageAccessKeys',
  'generalStepUp',
];

const MAX_REAUTH_AGE_SEC = 300; // 5 minutes freshness for Firebase reauthentication

export interface PinServerDependencies {
  firestore: any;
  auth: {
    getUser: (uid: string) => Promise<{ email?: string }>;
    updateUser: (uid: string, props: { email?: string }) => Promise<any>;
  };
  fieldValueDelete: () => any;
  nowMs?: () => number;
}

const defaultPinDeps: PinServerDependencies = {
  firestore: db,
  auth: adminAuth,
  fieldValueDelete: () => FieldValue.delete(),
  nowMs: () => Date.now(),
};

function hasLegacyPlaintextPin(userData: any): boolean {
  return typeof userData?.securityPin === 'string' && userData.securityPin.length > 0;
}

function isUserPinActive(userData: any): boolean {
  return !!(
    userData?.securityPinEnabled ||
    userData?.securityPinMeta?.enabled ||
    hasLegacyPlaintextPin(userData)
  );
}

function derivePbkdf2PinMeta(pin: string, nowTimestamp: number) {
  const saltBuf = crypto.randomBytes(16);
  const saltHex = saltBuf.toString('hex');
  const verifierBuf = crypto.pbkdf2Sync(pin, saltBuf, 100000, 32, 'sha256');
  const verifierHex = verifierBuf.toString('hex');

  return {
    enabled: true,
    salt: saltHex,
    verifier: verifierHex,
    version: 1,
    updatedAt: nowTimestamp,
  };
}

function verifyPinAgainstMeta(pin: string, meta: any): boolean {
  if (!meta || !meta.enabled || !meta.salt || !meta.verifier) {
    return false;
  }
  const saltBuf = Buffer.from(meta.salt, 'hex');
  const derivedBuf = crypto.pbkdf2Sync(pin, saltBuf, 100000, 32, 'sha256');
  const storedVerifierBuf = Buffer.from(meta.verifier, 'hex');
  return (
    derivedBuf.length === storedVerifierBuf.length &&
    crypto.timingSafeEqual(derivedBuf, storedVerifierBuf)
  );
}

function verifyPinAgainstLegacy(pin: string, legacyPin: string): boolean {
  const a = crypto.createHash('sha256').update(pin, 'utf8').digest();
  const b = crypto.createHash('sha256').update(legacyPin, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

const STEP_UP_GRANT_ID_REGEX = /^[a-f0-9]{64}$/;

function assertValidOptionalStepUpGrantIdFormat(grantId: unknown): void {
  if (grantId === undefined || grantId === null || grantId === '') {
    return;
  }
  if (typeof grantId !== 'string' || !STEP_UP_GRANT_ID_REGEX.test(grantId)) {
    throw new HttpsError("invalid-argument", "Invalid step-up authorization grant format.");
  }
}

function assertValidRequiredStepUpGrantId(
  grantId: unknown,
  missingMessage: string
): asserts grantId is string {
  if (grantId === undefined || grantId === null || grantId === '') {
    throw new HttpsError("permission-denied", missingMessage);
  }
  if (typeof grantId !== 'string' || !STEP_UP_GRANT_ID_REGEX.test(grantId)) {
    throw new HttpsError("invalid-argument", "Invalid step-up authorization grant format.");
  }
}

async function consumeScopedStepUpGrant(
  firestore: any,
  userRef: any,
  uid: string,
  grantId: string | undefined,
  expectedScope: StepUpScope,
  now: number,
  missingMessage: string
): Promise<void> {
  assertValidRequiredStepUpGrantId(grantId, missingMessage);

  const grantRef = userRef.collection('security').doc(`grant_${grantId}`);

  await firestore.runTransaction(async (transaction: any) => {
    const grantSnap = await transaction.get(grantRef);

    if (!grantSnap.exists) {
      throw new HttpsError("permission-denied", "Invalid or expired step-up authorization grant.");
    }

    const grant = grantSnap.data()!;

    if (
      grant.consumed ||
      grant.uid !== uid ||
      grant.expiresAt <= now ||
      grant.scope !== expectedScope
    ) {
      throw new HttpsError("permission-denied", "Step-up grant is expired, consumed, or invalid for this scope.");
    }

    transaction.update(grantRef, { consumed: true, consumedAt: now });
  });
}

function assertRecentFirebaseReauth(authContext: { uid: string; token?: Record<string, any> }, nowMs: number): void {
  const authTimeSec = Number(authContext?.token?.auth_time || 0);
  const nowSec = Math.floor(nowMs / 1000);
  if (!authTimeSec || (nowSec - authTimeSec) > MAX_REAUTH_AGE_SEC) {
    throw new HttpsError(
      "permission-denied",
      "REAUTH_REQUIRED: Recent authentication is required to perform this sensitive action."
    );
  }
}

export interface VerifyStepUpPinRequest {
  pin: string;
  scope?: StepUpScope;
}

export interface VerifyStepUpPinResponse {
  success: boolean;
  grantId: string;
  scope: string;
  expiresAt: number;
  migratedLegacyPin?: boolean;
}

export async function handleVerifyStepUpPin(
  request: { auth?: { uid: string; token?: Record<string, any> } | null; data?: VerifyStepUpPinRequest },
  deps: PinServerDependencies = defaultPinDeps
): Promise<VerifyStepUpPinResponse> {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required for step-up verification.");
  }

  const uid = request.auth.uid;
  const rawScope = request.data?.scope || 'generalStepUp';
  const scope: StepUpScope = (ALLOWED_STEP_UP_SCOPES as readonly string[]).includes(rawScope)
    ? (rawScope as StepUpScope)
    : 'generalStepUp';
  const pin = request.data?.pin;

  if (!pin || typeof pin !== 'string' || !/^\d{4}$/.test(pin)) {
    throw new HttpsError("invalid-argument", "PIN must be a valid 4-digit numeric string.");
  }

  const userRef = deps.firestore.collection('users').doc(uid);
  const lockoutRef = userRef.collection('security').doc('lockout');

  const now = deps.nowMs ? deps.nowMs() : Date.now();
  const lockoutSnap = await lockoutRef.get();
  const lockoutData = lockoutSnap.data() || { attempts: 0, lockedUntil: 0 };

  if (lockoutData.lockedUntil && lockoutData.lockedUntil > now) {
    const remainingSeconds = Math.ceil((lockoutData.lockedUntil - now) / 1000);
    throw new HttpsError(
      "resource-exhausted",
      `Too many failed attempts. Please wait ${remainingSeconds} seconds.`
    );
  }

  const userSnap = await userRef.get();
  if (!userSnap.exists) {
    throw new HttpsError("not-found", "User profile not found.");
  }

  const userData = userSnap.data() || {};
  const meta = userData?.securityPinMeta;
  const hasMeta = !!(meta && meta.enabled && meta.salt && meta.verifier);
  const hasLegacy = hasLegacyPlaintextPin(userData);

  if (!hasMeta && !hasLegacy) {
    throw new HttpsError("failed-precondition", "Security PIN is not set up or disabled.");
  }

  // Verify against PBKDF2 meta when present, otherwise verify against legacy plaintext PIN
  const isValid = hasMeta
    ? verifyPinAgainstMeta(pin, meta)
    : verifyPinAgainstLegacy(pin, String(userData.securityPin));

  if (!isValid) {
    // Atomic lockout counter update; legacy PIN is NEVER migrated or deleted on failed PIN
    await deps.firestore.runTransaction(async (transaction: any) => {
      const snap = await transaction.get(lockoutRef);
      const curr = snap.data() || { attempts: 0, lockedUntil: 0 };
      const attempts = (curr.attempts || 0) + 1;
      let lockedUntil = 0;

      if (attempts >= 5) {
        lockedUntil = now + 60000; // 60s lockout after 5 failures
      } else if (attempts >= 3) {
        lockedUntil = now + 15000; // 15s delay after 3 failures
      }

      transaction.set(lockoutRef, { attempts, lockedUntil, updatedAt: now }, { merge: true });
    });

    throw new HttpsError("permission-denied", "Incorrect PIN code.");
  }

  let migratedLegacyPin = false;

  // Secure two-step server-side legacy PIN migration:
  // 1. Store PBKDF2 metadata first; 2. Delete plaintext securityPin ONLY AFTER metadata save succeeds.
  if (hasLegacy) {
    if (!hasMeta) {
      const migratedMeta = derivePbkdf2PinMeta(pin, now);
      await userRef.set(
        {
          securityPinEnabled: true,
          securityPinMeta: migratedMeta,
        },
        { merge: true }
      );
      migratedLegacyPin = true;
    }
    await userRef.update({
      securityPin: deps.fieldValueDelete(),
    });
  }

  // Success: Reset lockout attempts & create server-side scoped grant
  await lockoutRef.set({ attempts: 0, lockedUntil: 0, updatedAt: now }, { merge: true });

  const grantId = crypto.randomBytes(32).toString('hex');
  const expiresAt = now + 5 * 60 * 1000; // 5 minute TTL

  const grantRef = userRef.collection('security').doc(`grant_${grantId}`);
  await grantRef.set({
    grantId,
    uid,
    scope,
    issuedAt: now,
    expiresAt,
    consumed: false
  });

  return {
    success: true,
    grantId,
    scope,
    expiresAt,
    migratedLegacyPin,
  };
}

/**
 * Serverless Callable Function: verifyStepUpPin
 * 
 * Verifies user Security PIN server-side using PBKDF2 (100k iterations, SHA-256).
 * Enforces atomic server-side lockout, migrates legacy plaintext PINs safely after verification,
 * and generates short-lived scoped step-up grants.
 */
export const verifyStepUpPin = onCall<VerifyStepUpPinRequest, Promise<VerifyStepUpPinResponse>>(async (request) => {
  return handleVerifyStepUpPin(request, defaultPinDeps);
});

export interface UpdateSecurityPinRequest {
  newPin?: string;
  disable?: boolean;
  grantId?: string;
}

export async function handleUpdateSecurityPin(
  request: { auth?: { uid: string; token?: Record<string, any> } | null; data?: UpdateSecurityPinRequest },
  deps: PinServerDependencies = defaultPinDeps
): Promise<{ success: boolean }> {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required to update Security PIN.");
  }

  const uid = request.auth.uid;
  const { newPin, disable, grantId } = request.data || {};
  assertValidOptionalStepUpGrantIdFormat(grantId);
  const now = deps.nowMs ? deps.nowMs() : Date.now();

  const userRef = deps.firestore.collection('users').doc(uid);
  const userSnap = await userRef.get();
  const userData = userSnap.data() || {};
  const hasLegacy = hasLegacyPlaintextPin(userData);
  const isCurrentlyEnabled = isUserPinActive(userData);

  // If user already has PIN (including legacy plaintext securityPin), require valid scoped step-up grant
  if (isCurrentlyEnabled) {
    await consumeScopedStepUpGrant(
      deps.firestore,
      userRef,
      uid,
      grantId,
      'updateSecurityPin',
      now,
      "Step-up verification required to change Security PIN."
    );
  }

  if (disable) {
    await userRef.set(
      {
        securityPinEnabled: false,
        securityPinMeta: {
          enabled: false,
          updatedAt: now
        }
      },
      { merge: true }
    );
    if (hasLegacy) {
      await userRef.update({ securityPin: deps.fieldValueDelete() });
    }
    return { success: true };
  }

  if (!newPin || typeof newPin !== 'string' || !/^\d{4}$/.test(newPin)) {
    throw new HttpsError("invalid-argument", "New PIN must be a valid 4-digit numeric string.");
  }

  // Derive PBKDF2 metadata server-side (16-byte salt, 100k iterations, 32-byte SHA-256)
  const newMeta = derivePbkdf2PinMeta(newPin, now);

  // Persist new metadata FIRST; delete legacy plaintext field ONLY AFTER metadata save succeeds
  await userRef.set(
    {
      securityPinEnabled: true,
      securityPinMeta: newMeta
    },
    { merge: true }
  );

  if (hasLegacy) {
    await userRef.update({ securityPin: deps.fieldValueDelete() });
  }

  return { success: true };
}

/**
 * Serverless Callable Function: updateSecurityPin
 * 
 * Safely sets, updates, or disables Security PIN metadata.
 * Server derives salt and verifier using PBKDF2. Requires valid step-up grant if PIN (including legacy securityPin) is currently active.
 */
export const updateSecurityPin = onCall<UpdateSecurityPinRequest, Promise<{ success: boolean }>>(async (request) => {
  return handleUpdateSecurityPin(request, defaultPinDeps);
});

export interface ResetUserWorkspaceRequest {
  grantId?: string;
}

export interface ResetUserWorkspaceResponse {
  success: boolean;
  message: string;
  resetProfile: {
    name: string;
    email: string;
    language: 'en';
    region: string;
    preferredCurrency: 'USD';
    notifications: boolean;
    notificationsEnabled: boolean;
    phoneNumber: string;
    avatar: string;
    role: string;
    theme: 'proton';
    showCommercialHub: boolean;
    securityPinEnabled: boolean;
  };
}

export async function handleResetUserWorkspace(
  request: { auth?: { uid: string; token?: Record<string, any> } | null; data?: ResetUserWorkspaceRequest },
  deps: PinServerDependencies = defaultPinDeps
): Promise<ResetUserWorkspaceResponse> {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required to reset workspace.");
  }

  const uid = request.auth.uid;
  const { grantId } = request.data || {};
  assertValidOptionalStepUpGrantIdFormat(grantId);
  const now = deps.nowMs ? deps.nowMs() : Date.now();

  const userRef = deps.firestore.collection('users').doc(uid);
  const userSnap = await userRef.get();
  const userData = userSnap.data() || {};

  // Server-authoritative authorization check strictly from Firestore (NEVER trusts client flags)
  const isPinActive = isUserPinActive(userData);

  if (isPinActive) {
    await consumeScopedStepUpGrant(
      deps.firestore,
      userRef,
      uid,
      grantId,
      'resetUserWorkspace',
      now,
      "STEP_UP_REQUIRED: Step-up verification required to reset workspace."
    );
  } else {
    // PIN is disabled on server: enforce recent Firebase Auth re-authentication (auth_time within 5 minutes)
    assertRecentFirebaseReauth(request.auth, now);
  }

  // Server-side batch deletion of all user workspace subcollections (including projects & accessKeys)
  const accessKeysSnap = await userRef.collection('accessKeys').get();
  if (!accessKeysSnap.empty) {
    for (const keyDoc of accessKeysSnap.docs) {
      const keyId = keyDoc.id;
      const hashMapRef = userRef.collection('security').doc(`keyHash_${keyId}`);
      const hashMapSnap = await hashMapRef.get();
      const tokenHash = hashMapSnap.exists ? hashMapSnap.data()?.hash : null;
      const batch = deps.firestore.batch();
      batch.delete(keyDoc.ref);
      if (hashMapSnap.exists) {
        batch.delete(hashMapRef);
      }
      if (typeof tokenHash === 'string' && tokenHash.length > 0) {
        batch.delete(deps.firestore.collection('access_key_hashes').doc(tokenHash));
      }
      await batch.commit();
    }
    const indexRef = userRef.collection('security').doc('accessKeysIndex');
    await indexRef.set({ activeCount: 0, updatedAt: now }, { merge: true });
  }

  const subcollections = ['workflows', 'personas', 'chatHistory', 'tasks', 'projects', 'customAvatars'];

  for (const sub of subcollections) {
    const colRef = userRef.collection(sub);
    const snap = await colRef.get();
    if (!snap.empty) {
      const docs = snap.docs;
      for (let i = 0; i < docs.length; i += 450) {
        const batch = deps.firestore.batch();
        docs.slice(i, i + 450).forEach((d: any) => batch.delete(d.ref));
        await batch.commit();
      }
    }
  }

  // Reset stats and base user profile fields authoritatively on server
  await userRef.collection('stats').doc('current').set({
    storageGB: 0,
    computeTimeHours: 0,
    aiTokens: 0,
    dailyGenerationsCount: 0,
    dailyGenerationsDate: '',
    spendingLimit: 5.00
  });

  const defaultEmail = String(request.auth.token?.email || userData.email || '');
  const defaultName = defaultEmail ? defaultEmail.split('@')[0] : 'User';
  const preservedRole = userData.role === 'admin' ? 'admin' : 'System Architect';

  const resetProfile = {
    name: defaultName,
    email: defaultEmail,
    language: 'en' as const,
    region: 'Tbilisi, GE',
    preferredCurrency: 'USD' as const,
    notifications: true,
    notificationsEnabled: true,
    phoneNumber: '',
    avatar: '',
    role: preservedRole,
    theme: 'proton' as const,
    showCommercialHub: false,
  };

  await userRef.set(resetProfile, { merge: true });

  return {
    success: true,
    message: "Workspace subcollections and profile defaults securely reset via Admin SDK.",
    resetProfile: {
      ...resetProfile,
      securityPinEnabled: isPinActive,
    }
  };
}

/**
 * Serverless Callable Function: resetUserWorkspace
 * 
 * Server-authoritative destructive workspace reset.
 * Checks Firestore server state to enforce step-up grant (when PIN active) or recent reauth (when PIN disabled).
 */
export const resetUserWorkspace = onCall<ResetUserWorkspaceRequest, Promise<ResetUserWorkspaceResponse>>(async (request) => {
  return handleResetUserWorkspace(request, defaultPinDeps);
});

export interface UpdateUserEmailRequest {
  newEmail: string;
  grantId?: string;
}

export interface UpdateUserEmailResponse {
  success: boolean;
  email: string;
}

export async function handleUpdateUserEmail(
  request: { auth?: { uid: string; token?: Record<string, any> } | null; data?: UpdateUserEmailRequest },
  deps: PinServerDependencies = defaultPinDeps
): Promise<UpdateUserEmailResponse> {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required to change email address.");
  }

  const uid = request.auth.uid;
  const rawEmail = request.data?.newEmail;
  const grantId = request.data?.grantId;
  assertValidOptionalStepUpGrantIdFormat(grantId);
  const now = deps.nowMs ? deps.nowMs() : Date.now();

  if (!rawEmail || typeof rawEmail !== 'string') {
    throw new HttpsError("invalid-argument", "A valid email address is required.");
  }

  const normalizedEmail = rawEmail.trim().toLowerCase();
  if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new HttpsError("invalid-argument", "Invalid email address format.");
  }

  const userRef = deps.firestore.collection('users').doc(uid);
  const userSnap = await userRef.get();
  const userData = userSnap.data() || {};

  // Server-authoritative authorization check strictly from Firestore
  const isPinActive = isUserPinActive(userData);

  if (isPinActive) {
    await consumeScopedStepUpGrant(
      deps.firestore,
      userRef,
      uid,
      grantId,
      'changeEmail',
      now,
      "STEP_UP_REQUIRED: Step-up verification required to change email address."
    );
  } else {
    // PIN is disabled on server: require recent Firebase Authentication (reauthentication)
    assertRecentFirebaseReauth(request.auth, now);
  }

  const authRecord = await deps.auth.getUser(uid);
  const previousAuthEmail = authRecord?.email ? String(authRecord.email).trim().toLowerCase() : '';

  if (previousAuthEmail === normalizedEmail) {
    if (String(userData.email || '').trim().toLowerCase() !== normalizedEmail) {
      await userRef.set({ email: normalizedEmail }, { merge: true });
    }
    return { success: true, email: normalizedEmail };
  }

  // Step 1: Update Firebase Authentication email first
  try {
    await deps.auth.updateUser(uid, { email: normalizedEmail });
  } catch (authErr: any) {
    const code = String(authErr?.code || '');
    if (code === 'auth/email-already-exists') {
      throw new HttpsError("already-exists", "Email address is already in use by another account.");
    }
    if (code === 'auth/invalid-email') {
      throw new HttpsError("invalid-argument", "Invalid email address format.");
    }
    throw new HttpsError(
      "failed-precondition",
      `Firebase Authentication email update failed: ${authErr?.message || code || 'operation denied'}`
    );
  }

  // Step 2: Synchronize Firestore profile email; rollback Firebase Auth if Firestore write fails
  try {
    await userRef.set({ email: normalizedEmail }, { merge: true });
  } catch (fsErr: any) {
    if (previousAuthEmail) {
      try {
        await deps.auth.updateUser(uid, { email: previousAuthEmail });
      } catch (rollbackErr) {
        console.error("CRITICAL: Failed to rollback Firebase Auth email after Firestore failure:", rollbackErr);
      }
    }
    throw new HttpsError("internal", "Failed to synchronize email to user profile; Auth email change was rolled back.");
  }

  return {
    success: true,
    email: normalizedEmail,
  };
}

/**
 * Serverless Callable Function: updateUserEmail
 * 
 * Synchronizes Firebase Auth email and Firestore users/{uid}.email atomically with rollback protection.
 */
export const updateUserEmail = onCall<UpdateUserEmailRequest, Promise<UpdateUserEmailResponse>>(async (request) => {
  return handleUpdateUserEmail(request, defaultPinDeps);
});

// =======================================================
// SERVER-MANAGED API ACCESS KEYS (ZERO-TRUST LIFECYCLE)
// =======================================================

export const MAX_ACTIVE_ACCESS_KEYS = 5;

export const ALLOWED_ACCESS_KEY_SCOPES = [
  'read:profile',
  'read:analytics',
  'read:listings',
  'ai:generate',
] as const;

export type AccessKeyScope = (typeof ALLOWED_ACCESS_KEY_SCOPES)[number];

export const ALLOWED_EXPIRATION_DAYS = [7, 30, 90, 365] as const;

export interface AccessKeyMetadataRecord {
  keyId: string;
  label: string;
  prefix: string;
  scopes: AccessKeyScope[];
  createdAt: number;
  expiresAt: number | null;
  lastUsedAt: number | null;
  revokedAt: number | null;
  status: 'active' | 'expired' | 'revoked';
}

export interface CreateAccessKeyRequest {
  label: string;
  expiresInDays?: number | null;
  scopes?: string[];
  grantId?: string;
}

export interface CreateAccessKeyResponse {
  success: boolean;
  key: AccessKeyMetadataRecord;
  plaintextToken: string;
}

export interface ListAccessKeysResponse {
  keys: AccessKeyMetadataRecord[];
}

export interface RevokeAccessKeyRequest {
  keyId: string;
  grantId?: string;
}

export interface RevokeAccessKeyResponse {
  success: boolean;
  keyId: string;
  revokedAt: number;
  alreadyRevoked?: boolean;
}

export interface AccessKeyDependencies {
  firestore: any;
  nowMs?: () => number;
  randomBytes?: (size: number) => Buffer;
}

const defaultAccessKeyDeps: AccessKeyDependencies = {
  firestore: db,
  nowMs: () => Date.now(),
  randomBytes: (size: number) => crypto.randomBytes(size),
};

function computeAccessKeyStatus(
  record: { revokedAt?: number | null; expiresAt?: number | null },
  now: number
): 'active' | 'expired' | 'revoked' {
  if (typeof record.revokedAt === 'number' && record.revokedAt > 0) {
    return 'revoked';
  }
  if (typeof record.expiresAt === 'number' && record.expiresAt <= now) {
    return 'expired';
  }
  return 'active';
}

function sanitizeAccessKeyMetadata(
  raw: Record<string, any>,
  now: number
): AccessKeyMetadataRecord {
  const scopes = Array.isArray(raw.scopes)
    ? raw.scopes.filter((s): s is AccessKeyScope => (ALLOWED_ACCESS_KEY_SCOPES as readonly string[]).includes(s))
    : ['read:profile' as AccessKeyScope];

  const createdAt = typeof raw.createdAt === 'number' ? raw.createdAt : now;
  const expiresAt = typeof raw.expiresAt === 'number' ? raw.expiresAt : null;
  const lastUsedAt = typeof raw.lastUsedAt === 'number' ? raw.lastUsedAt : null;
  const revokedAt = typeof raw.revokedAt === 'number' ? raw.revokedAt : null;

  return {
    keyId: String(raw.keyId || ''),
    label: String(raw.label || ''),
    prefix: String(raw.prefix || ''),
    scopes,
    createdAt,
    expiresAt,
    lastUsedAt,
    revokedAt,
    status: computeAccessKeyStatus({ revokedAt, expiresAt }, now),
  };
}

function hashAccessKeyToken(plaintextToken: string): string {
  return crypto.createHash('sha256').update(plaintextToken, 'utf8').digest('hex');
}

function validateGrantInsideTransaction(
  grantSnap: any,
  uid: string,
  expectedScope: StepUpScope,
  now: number
): void {
  if (!grantSnap.exists) {
    throw new HttpsError("permission-denied", "Invalid or expired step-up authorization grant.");
  }
  const grant = grantSnap.data()!;
  if (
    grant.consumed ||
    grant.uid !== uid ||
    grant.expiresAt <= now ||
    grant.scope !== expectedScope
  ) {
    throw new HttpsError("permission-denied", "Step-up grant is expired, consumed, or invalid for this scope.");
  }
}

export async function handleCreateAccessKey(
  request: { auth?: { uid: string; token?: Record<string, any> } | null; data?: CreateAccessKeyRequest },
  deps: AccessKeyDependencies = defaultAccessKeyDeps
): Promise<CreateAccessKeyResponse> {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError("unauthenticated", "Authentication required to create an API access key.");
  }

  const uid = request.auth.uid;
  const now = deps.nowMs ? deps.nowMs() : Date.now();
  const genBytes = deps.randomBytes || ((size: number) => crypto.randomBytes(size));

  // 1. Validate label
  const rawLabel = request.data?.label;
  if (typeof rawLabel !== 'string') {
    throw new HttpsError("invalid-argument", "Access key label is required.");
  }
  const label = rawLabel.trim();
  if (label.length < 1 || label.length > 64) {
    throw new HttpsError("invalid-argument", "Access key label must be between 1 and 64 characters.");
  }

  // 2. Validate expiration
  let expiresAt: number | null = null;
  const rawExpires = request.data?.expiresInDays;
  if (rawExpires === undefined) {
    expiresAt = now + 90 * 24 * 60 * 60 * 1000;
  } else if (rawExpires === null) {
    expiresAt = null;
  } else if (
    typeof rawExpires === 'number' &&
    Number.isInteger(rawExpires) &&
    (ALLOWED_EXPIRATION_DAYS as readonly number[]).includes(rawExpires)
  ) {
    expiresAt = now + rawExpires * 24 * 60 * 60 * 1000;
  } else {
    throw new HttpsError(
      "invalid-argument",
      "expiresInDays must be null or one of 7, 30, 90, or 365 days."
    );
  }

  // 3. Validate scopes
  let scopes: AccessKeyScope[] = ['read:profile'];
  if (request.data?.scopes !== undefined) {
    if (!Array.isArray(request.data.scopes) || request.data.scopes.length === 0) {
      throw new HttpsError("invalid-argument", "scopes must be a non-empty array of valid access scopes.");
    }
    const deduped = Array.from(new Set(request.data.scopes));
    for (const s of deduped) {
      if (typeof s !== 'string' || !(ALLOWED_ACCESS_KEY_SCOPES as readonly string[]).includes(s)) {
        throw new HttpsError("invalid-argument", `Invalid access key scope requested.`);
      }
    }
    scopes = deduped as AccessKeyScope[];
  }

  const grantId = request.data?.grantId;
  assertValidOptionalStepUpGrantIdFormat(grantId);
  const userRef = deps.firestore.collection('users').doc(uid);
  const accessKeysCol = userRef.collection('accessKeys');
  const indexRef = userRef.collection('security').doc('accessKeysIndex');

  // 4. Generate cryptographically secure token using Node crypto.randomBytes (no Math.random, no modulo bias)
  const keyId = genBytes(8).toString('hex'); // 16 hex chars, matches ^[a-zA-Z0-9_-]+$
  const secret = genBytes(32).toString('base64url'); // 256-bit uniform URL-safe entropy (43 chars)
  const plaintextToken = `proton_sk_${keyId}_${secret}`;
  const prefix = `proton_sk_${keyId}_${secret.slice(0, 4)}••••••••`;
  const tokenHash = hashAccessKeyToken(plaintextToken);

  const accessKeyRef = accessKeysCol.doc(keyId);
  const keyHashMapRef = userRef.collection('security').doc(`keyHash_${keyId}`);
  const hashLookupRef = deps.firestore.collection('access_key_hashes').doc(tokenHash);

  const storedMetadata = {
    keyId,
    label,
    prefix,
    scopes,
    createdAt: now,
    expiresAt,
    lastUsedAt: null as number | null,
    revokedAt: null as number | null,
  };

  await deps.firestore.runTransaction(async (tx: any) => {
    // All reads must precede writes inside Firestore transactions
    const userSnap = await tx.get(userRef);
    const userData = userSnap.exists ? (userSnap.data() || {}) : {};
    const pinActive = isUserPinActive(userData);

    let grantRef: any = null;
    if (pinActive) {
      assertValidRequiredStepUpGrantId(
        grantId,
        "STEP_UP_REQUIRED: Step-up verification required to create an API access key."
      );
      grantRef = userRef.collection('security').doc(`grant_${grantId}`);
      const grantSnap = await tx.get(grantRef);
      validateGrantInsideTransaction(grantSnap, uid, 'manageAccessKeys', now);
    }

    // Read lock document + existing keys atomically to prevent concurrent bypass of the 5-key cap
    await tx.get(indexRef);
    const existingSnap = await tx.get(accessKeysCol);
    const activeCount = (existingSnap?.docs || []).reduce((count: number, docSnap: any) => {
      const data = typeof docSnap.data === 'function' ? docSnap.data() : docSnap;
      return computeAccessKeyStatus(data || {}, now) === 'active' ? count + 1 : count;
    }, 0);

    if (activeCount >= MAX_ACTIVE_ACCESS_KEYS) {
      throw new HttpsError(
        "resource-exhausted",
        `Maximum of ${MAX_ACTIVE_ACCESS_KEYS} active API access keys reached. Revoke an existing key before creating a new one.`
      );
    }

    // Write non-secret metadata to user-readable subcollection
    tx.set(accessKeyRef, storedMetadata);
    // Write hash reference to server-only user security subcollection (never client-readable)
    tx.set(keyHashMapRef, {
      uid,
      keyId,
      hash: tokenHash,
      createdAt: now,
    });
    // Write lookup record keyed strictly by SHA-256 hash in server-only root collection
    tx.set(hashLookupRef, {
      uid,
      keyId,
      scopes,
      createdAt: now,
      expiresAt,
      revokedAt: null,
      lastUsedAt: null,
    });
    tx.set(indexRef, {
      activeCount: activeCount + 1,
      updatedAt: now,
    }, { merge: true });

    if (pinActive && grantRef) {
      tx.update(grantRef, { consumed: true, consumedAt: now });
    }
  });

  return {
    success: true,
    key: sanitizeAccessKeyMetadata(storedMetadata, now),
    plaintextToken,
  };
}

export const createAccessKey = onCall<CreateAccessKeyRequest, Promise<CreateAccessKeyResponse>>(async (request) => {
  return handleCreateAccessKey(request, defaultAccessKeyDeps);
});

export async function handleListAccessKeys(
  request: { auth?: { uid: string; token?: Record<string, any> } | null },
  deps: AccessKeyDependencies = defaultAccessKeyDeps
): Promise<ListAccessKeysResponse> {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError("unauthenticated", "Authentication required to list API access keys.");
  }

  const uid = request.auth.uid;
  const now = deps.nowMs ? deps.nowMs() : Date.now();
  const accessKeysSnap = await deps.firestore
    .collection('users')
    .doc(uid)
    .collection('accessKeys')
    .get();

  const keys: AccessKeyMetadataRecord[] = (accessKeysSnap?.docs || [])
    .map((d: any) => {
      const raw = typeof d.data === 'function' ? d.data() : d;
      return sanitizeAccessKeyMetadata({ ...raw, keyId: raw?.keyId || d.id }, now);
    })
    .sort((a: AccessKeyMetadataRecord, b: AccessKeyMetadataRecord) => b.createdAt - a.createdAt);

  return { keys };
}

export const listAccessKeys = onCall<void, Promise<ListAccessKeysResponse>>(async (request) => {
  return handleListAccessKeys(request, defaultAccessKeyDeps);
});

export async function handleRevokeAccessKey(
  request: { auth?: { uid: string; token?: Record<string, any> } | null; data?: RevokeAccessKeyRequest },
  deps: AccessKeyDependencies = defaultAccessKeyDeps
): Promise<RevokeAccessKeyResponse> {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError("unauthenticated", "Authentication required to revoke an API access key.");
  }

  const uid = request.auth.uid;
  const rawKeyId = request.data?.keyId;
  if (typeof rawKeyId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(rawKeyId.trim())) {
    throw new HttpsError("invalid-argument", "A valid access key ID is required.");
  }
  const keyId = rawKeyId.trim();
  const grantId = request.data?.grantId;
  assertValidOptionalStepUpGrantIdFormat(grantId);
  const now = deps.nowMs ? deps.nowMs() : Date.now();

  const userRef = deps.firestore.collection('users').doc(uid);
  const accessKeyRef = userRef.collection('accessKeys').doc(keyId);
  const keyHashMapRef = userRef.collection('security').doc(`keyHash_${keyId}`);
  const indexRef = userRef.collection('security').doc('accessKeysIndex');

  let resultRevokedAt = now;
  let alreadyRevoked = false;

  await deps.firestore.runTransaction(async (tx: any) => {
    const userSnap = await tx.get(userRef);
    const userData = userSnap.exists ? (userSnap.data() || {}) : {};
    const pinActive = isUserPinActive(userData);

    let grantRef: any = null;
    if (pinActive) {
      assertValidRequiredStepUpGrantId(
        grantId,
        "STEP_UP_REQUIRED: Step-up verification required to revoke an API access key."
      );
      grantRef = userRef.collection('security').doc(`grant_${grantId}`);
      const grantSnap = await tx.get(grantRef);
      validateGrantInsideTransaction(grantSnap, uid, 'manageAccessKeys', now);
    }

    const accessKeySnap = await tx.get(accessKeyRef);
    if (!accessKeySnap.exists) {
      throw new HttpsError("not-found", "Access key not found.");
    }

    const keyData = accessKeySnap.data() || {};
    const keyHashMapSnap = await tx.get(keyHashMapRef);
    const tokenHash = keyHashMapSnap.exists ? keyHashMapSnap.data()?.hash : null;
    const hashLookupRef = typeof tokenHash === 'string' && tokenHash.length > 0
      ? deps.firestore.collection('access_key_hashes').doc(tokenHash)
      : null;
    const hashLookupSnap = hashLookupRef ? await tx.get(hashLookupRef) : null;
    await tx.get(indexRef);

    if (typeof keyData.revokedAt === 'number' && keyData.revokedAt > 0) {
      resultRevokedAt = keyData.revokedAt;
      alreadyRevoked = true;
      if (pinActive && grantRef) {
        tx.update(grantRef, { consumed: true, consumedAt: now });
      }
      return;
    }

    tx.update(accessKeyRef, { revokedAt: now });
    if (hashLookupRef && hashLookupSnap?.exists) {
      tx.update(hashLookupRef, { revokedAt: now });
    }
    tx.set(indexRef, { updatedAt: now }, { merge: true });

    if (pinActive && grantRef) {
      tx.update(grantRef, { consumed: true, consumedAt: now });
    }
  });

  return {
    success: true,
    keyId,
    revokedAt: resultRevokedAt,
    ...(alreadyRevoked ? { alreadyRevoked: true } : {}),
  };
}

export const revokeAccessKey = onCall<RevokeAccessKeyRequest, Promise<RevokeAccessKeyResponse>>(async (request) => {
  return handleRevokeAccessKey(request, defaultAccessKeyDeps);
});

/**
 * Backend Event Trigger: onOrderCreated
 * 
 * Automatically and reliably notifies the seller when a buyer places a new order.
 * - Validates order fields and seller ID
 * - Uses orderId for deterministic document identity (idempotent, no duplicates)
 * - Writes to users/{sellerId}/notifications/{notificationId} via Admin SDK (bypasses client security rules)
 * - Safe against failures (does not fail order transaction)
 */
export const onOrderCreated = onDocumentCreated(
  {
    document: "orders/{orderId}",
    database: DATABASE_ID
  },
  async (event) => {
    try {
      const snapshot = event.data;
      if (!snapshot) {
        console.warn("[onOrderCreated] No snapshot data available in event.");
        return;
      }

      const orderData = snapshot.data();
      if (!orderData) {
        console.warn("[onOrderCreated] Document data is empty.");
        return;
      }

      const orderId = event.params.orderId || snapshot.id;
      const { sellerId, buyerId, listingId, itemTitle } = orderData;

      // 1. Validate required order fields & identify seller
      if (!sellerId || typeof sellerId !== "string" || !sellerId.trim()) {
        console.warn(`[onOrderCreated] Order ${orderId} missing or invalid sellerId.`);
        return;
      }

      // Avoid self-notifications
      if (buyerId && buyerId === sellerId) {
        console.log(`[onOrderCreated] Order ${orderId} buyer matches seller (${sellerId}). Skipping notification.`);
        return;
      }

      const cleanSellerId = sellerId.trim();
      const firestore = snapshot.ref.firestore || db;

      // 2. Deterministic notification ID for strict idempotency
      const notificationId = `market_order_${orderId}`;
      const notifRef = firestore
        .collection("users")
        .doc(cleanSellerId)
        .collection("notifications")
        .doc(notificationId);

      // Check if already created (duplicate event protection)
      const existingSnap = await notifRef.get();
      if (existingSnap.exists) {
        console.log(`[onOrderCreated] Order notification ${notificationId} already exists. Skipping.`);
        return;
      }

      const title = "New Order Received";
      const titleKa = "მიღებულია ახალი შეკვეთა";
      const shortId = orderId.length > 6 ? orderId.slice(-6).toUpperCase() : orderId;
      const itemLabel = itemTitle || "an item";
      const message = `You received a new order for "${itemLabel}" (#${shortId}).`;
      const messageKa = `თქვენ მიიღეთ ახალი შეკვეთა: "${itemLabel}" (#${shortId}).`;

      const notificationDoc = {
        id: notificationId,
        title,
        titleKa,
        message,
        messageKa,
        timestamp: Date.now(),
        read: false,
        category: "market",
        type: "market_order",
        targetView: "market",
        orderId: orderId,
        listingId: listingId || "",
        buyerId: buyerId || "",
        sellerId: cleanSellerId,
        metadata: {
          type: "market_order",
          orderId: orderId,
          listingId: listingId || "",
          buyerId: buyerId || "",
          sellerId: cleanSellerId
        }
      };

      await notifRef.set(notificationDoc);
      console.log(`[onOrderCreated] Successfully created seller notification ${notificationId} for seller ${cleanSellerId}`);
    } catch (error) {
      // Failure safety: Log error clearly without throwing to prevent cascading failures
      console.error(`[onOrderCreated] Error creating seller notification for order ${event.params?.orderId}:`, error);
    }
  }
);

export interface MarketMessageNotificationDeps {
  messageId: string;
  messageData: Record<string, any> | undefined | null;
  firestore: {
    collection: (name: string) => any;
  };
  now?: () => number;
  logger?: Pick<Console, "log" | "warn" | "error">;
}

export interface MarketMessageNotificationResult {
  created: boolean;
  recipientId?: string;
  notificationId?: string;
  reason?: string;
}

const getTrimmedNonEmptyString = (val: unknown): string => {
  return typeof val === "string" ? val.trim() : "";
};

const MARKET_SAFE_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export type MarketMessageTrustSource = "listing" | "conversation" | "order";

export type MarketMessageTrustFailureReason =
  | "seller_mismatch"
  | "listing_not_found"
  | "conversation_participant_mismatch"
  | "order_mismatch";

export type MarketMessageTrustResult =
  | {
      trusted: true;
      source: MarketMessageTrustSource;
      listingData: Record<string, any>;
      conversationData?: Record<string, any>;
      orderData?: Record<string, any>;
    }
  | {
      trusted: false;
      reason: MarketMessageTrustFailureReason;
      details: string;
    };

function hasMatchingStoredParticipants(
  docData: Record<string, any>,
  buyerId: string,
  sellerId: string
): boolean {
  if (!("participants" in docData) || docData.participants === undefined) {
    return true;
  }
  if (!Array.isArray(docData.participants) || docData.participants.length !== 2) {
    return false;
  }
  const cleanParticipants = docData.participants.map((p) => getTrimmedNonEmptyString(p));
  const participantSet = new Set(cleanParticipants);
  return participantSet.size === 2 && participantSet.has(buyerId) && participantSet.has(sellerId);
}

/**
 * Shared Dual-Branch Trust Verification (MH-03)
 * Mirrors `isTrustedMarketMessageSource` in firestore.rules identically:
 *   A. Active listing exists -> listing.sellerId MUST match incoming sellerId (never bypassed).
 *   B. Listing deleted ->
 *      B1. If market_conversations/{conversationId} exists -> listingId, buyerId, sellerId
 *          (and participants when present) MUST strictly match.
 *      B2. Else if valid orderId is provided and orders/{orderId} exists ->
 *          listingId, buyerId, sellerId MUST strictly match.
 *      Else -> deny with diagnostic reason `listing_not_found`.
 */
export async function verifyMarketMessageTrustSource({
  messageId,
  conversationId,
  listingId,
  buyerId,
  sellerId,
  orderId,
  firestore,
  logPrefix,
  logger = console
}: {
  messageId: string;
  conversationId: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  orderId?: unknown;
  firestore: { collection: (name: string) => any };
  logPrefix: string;
  logger?: Pick<Console, "log" | "warn" | "error">;
}): Promise<MarketMessageTrustResult> {
  // Branch A: Active listing exists -> strictly verify authoritative sellerId
  const listingSnap = await firestore.collection("listings").doc(listingId).get();
  if (listingSnap.exists) {
    const listingData = listingSnap.data() || {};
    const authoritativeSellerId = getTrimmedNonEmptyString(listingData.sellerId);
    if (!authoritativeSellerId || authoritativeSellerId !== sellerId) {
      const details =
        `listingId=${listingId} claimedSellerId=${sellerId} ` +
        `authoritativeSellerId=${authoritativeSellerId || "missing"}`;
      logger.warn(`${logPrefix} Forged or mismatched sellerId for message ${messageId}: ${details}.`);
      return { trusted: false, reason: "seller_mismatch", details };
    }
    return {
      trusted: true,
      source: "listing",
      listingData
    };
  }

  // Branch B1: Listing deleted -> verify existing server-authoritative market_conversations doc
  const convSnap = await firestore.collection("market_conversations").doc(conversationId).get();
  if (convSnap.exists) {
    const convData = convSnap.data() || {};
    const convListingId = getTrimmedNonEmptyString(convData.listingId);
    const convBuyerId = getTrimmedNonEmptyString(convData.buyerId);
    const convSellerId = getTrimmedNonEmptyString(convData.sellerId);
    const participantsOk = hasMatchingStoredParticipants(convData, buyerId, sellerId);

    if (
      convListingId !== listingId ||
      convBuyerId !== buyerId ||
      convSellerId !== sellerId ||
      !participantsOk
    ) {
      const details =
        `conversationId=${conversationId} ` +
        `listingId=${listingId}(conv=${convListingId || "missing"}) ` +
        `buyerId=${buyerId}(conv=${convBuyerId || "missing"}) ` +
        `sellerId=${sellerId}(conv=${convSellerId || "missing"}) ` +
        `participantsOk=${participantsOk}`;
      logger.warn(
        `${logPrefix} Conversation participant mismatch for deleted listing message ${messageId}: ${details}.`
      );
      return { trusted: false, reason: "conversation_participant_mismatch", details };
    }

    return {
      trusted: true,
      source: "conversation",
      listingData: {},
      conversationData: convData
    };
  }

  // Branch B2: Listing deleted and no existing conversation -> verify referenced orders/{orderId}
  const cleanOrderId = getTrimmedNonEmptyString(orderId);
  if (cleanOrderId && MARKET_SAFE_DOC_ID_RE.test(cleanOrderId)) {
    const orderSnap = await firestore.collection("orders").doc(cleanOrderId).get();
    if (orderSnap.exists) {
      const orderData = orderSnap.data() || {};
      const orderListingId = getTrimmedNonEmptyString(orderData.listingId);
      const orderBuyerId = getTrimmedNonEmptyString(orderData.buyerId);
      const orderSellerId = getTrimmedNonEmptyString(orderData.sellerId);

      if (
        orderListingId !== listingId ||
        orderBuyerId !== buyerId ||
        orderSellerId !== sellerId
      ) {
        const details =
          `orderId=${cleanOrderId} ` +
          `listingId=${listingId}(order=${orderListingId || "missing"}) ` +
          `buyerId=${buyerId}(order=${orderBuyerId || "missing"}) ` +
          `sellerId=${sellerId}(order=${orderSellerId || "missing"})`;
        logger.warn(
          `${logPrefix} Order participant/listing mismatch for deleted listing message ${messageId}: ${details}.`
        );
        return { trusted: false, reason: "order_mismatch", details };
      }

      return {
        trusted: true,
        source: "order",
        listingData: {},
        orderData
      };
    }
  }

  // Neither active listing, trusted conversation, nor matching order exists
  const details =
    `listingId=${listingId} conversationId=${conversationId} ` +
    `orderId=${cleanOrderId || "none"} buyerId=${buyerId} sellerId=${sellerId}`;
  logger.warn(
    `${logPrefix} Unverified message source (listing deleted and no matching conversation/order) ` +
    `for message ${messageId}: ${details}.`
  );
  return { trusted: false, reason: "listing_not_found", details };
}

export async function processMarketMessageNotification({
  messageId,
  messageData,
  firestore,
  now = () => Date.now(),
  logger = console
}: MarketMessageNotificationDeps): Promise<MarketMessageNotificationResult> {
  const cleanMessageId = getTrimmedNonEmptyString(messageId);
  if (!cleanMessageId) {
    logger.warn("[onMarketMessageCreated] Missing or invalid messageId.");
    return { created: false, reason: "invalid_message_id" };
  }

  if (!messageData || typeof messageData !== "object") {
    logger.warn(`[onMarketMessageCreated] Document data is empty for message ${cleanMessageId}.`);
    return { created: false, reason: "empty_message_data" };
  }

  const cleanSenderId = getTrimmedNonEmptyString(messageData.senderId);
  const cleanSellerId = getTrimmedNonEmptyString(messageData.sellerId);
  const cleanBuyerId = getTrimmedNonEmptyString(messageData.buyerId);
  const cleanListingId = getTrimmedNonEmptyString(messageData.listingId);
  const cleanConversationId = getTrimmedNonEmptyString(messageData.conversationId);

  // 1. Validate required identity and routing fields
  if (!cleanSenderId || !cleanSellerId || !cleanBuyerId || !cleanListingId || !cleanConversationId) {
    logger.warn(`[onMarketMessageCreated] Message ${cleanMessageId} missing required identity/routing fields.`);
    return { created: false, reason: "missing_required_fields" };
  }

  // 2. Prevent self-messaging / self-notifications
  if (cleanBuyerId === cleanSellerId) {
    logger.warn(`[onMarketMessageCreated] Message ${cleanMessageId} rejected: buyerId matches sellerId (${cleanSellerId}).`);
    return { created: false, reason: "self_messaging_forbidden" };
  }

  // 3. Enforce canonical conversationId = listingId + "_" + buyerId
  const canonicalConversationId = `${cleanListingId}_${cleanBuyerId}`;
  if (cleanConversationId !== canonicalConversationId) {
    logger.warn(
      `[onMarketMessageCreated] Message ${cleanMessageId} conversationId mismatch: ` +
      `got=${cleanConversationId}, expected=${canonicalConversationId}.`
    );
    return { created: false, reason: "conversation_id_mismatch" };
  }

  // 4. Verify sender is strictly one of the two declared participants
  if (cleanSenderId !== cleanBuyerId && cleanSenderId !== cleanSellerId) {
    logger.warn(`[onMarketMessageCreated] Message ${cleanMessageId} senderId ${cleanSenderId} is neither buyer nor seller.`);
    return { created: false, reason: "sender_not_participant" };
  }

  // 5. Verify participants array strictly matches [buyerId, sellerId]
  const rawParticipants = messageData.participants;
  if (!Array.isArray(rawParticipants) || rawParticipants.length !== 2) {
    logger.warn(`[onMarketMessageCreated] Message ${cleanMessageId} missing or invalid participants array.`);
    return { created: false, reason: "participants_invalid" };
  }
  const cleanParticipants = rawParticipants.map((p) => getTrimmedNonEmptyString(p));
  const participantSet = new Set(cleanParticipants);
  if (
    participantSet.size !== 2 ||
    !participantSet.has(cleanBuyerId) ||
    !participantSet.has(cleanSellerId)
  ) {
    logger.warn(`[onMarketMessageCreated] Message ${cleanMessageId} participants mismatch.`);
    return { created: false, reason: "participants_mismatch" };
  }

  // 6. Dual-branch trust verification (active listing OR existing conversation / matching order)
  const trustResult = await verifyMarketMessageTrustSource({
    messageId: cleanMessageId,
    conversationId: canonicalConversationId,
    listingId: cleanListingId,
    buyerId: cleanBuyerId,
    sellerId: cleanSellerId,
    orderId: messageData.orderId,
    firestore,
    logPrefix: "[onMarketMessageCreated]",
    logger
  });
  if (!trustResult.trusted) {
    return { created: false, reason: trustResult.reason };
  }
  const listingData = trustResult.listingData;
  const trustedConvData = trustResult.conversationData || {};
  const trustedOrderData = trustResult.orderData || {};

  // 7. Determine two-way recipient (never notify sender)
  const isBuyerSending = cleanSenderId === cleanBuyerId;
  const recipientId = isBuyerSending ? cleanSellerId : cleanBuyerId;
  if (!recipientId || recipientId === cleanSenderId) {
    logger.warn(`[onMarketMessageCreated] Could not resolve distinct recipient for message ${cleanMessageId}.`);
    return { created: false, reason: "invalid_recipient" };
  }

  // Validate receiverId if present on document
  if (messageData.receiverId !== undefined) {
    const cleanReceiverId = getTrimmedNonEmptyString(messageData.receiverId);
    if (!cleanReceiverId || cleanReceiverId !== recipientId) {
      logger.warn(
        `[onMarketMessageCreated] receiverId mismatch for message ${cleanMessageId}: ` +
        `got=${cleanReceiverId || "invalid"}, expected=${recipientId}. Skipping notification.`
      );
      return { created: false, reason: "receiver_mismatch" };
    }
  }

  // 8. Deterministic notification ID & atomic idempotency
  const notificationId = `market_msg_${cleanMessageId}`;
  const notifRef = firestore
    .collection("users")
    .doc(recipientId)
    .collection("notifications")
    .doc(notificationId);

  const existingSnap = await notifRef.get();
  if (existingSnap.exists) {
    logger.log(`[onMarketMessageCreated] Message notification ${notificationId} already exists for ${recipientId}. Skipping.`);
    return { created: false, recipientId, notificationId, reason: "already_exists" };
  }

  const itemLabel =
    getTrimmedNonEmptyString(messageData.listingTitle) ||
    getTrimmedNonEmptyString(listingData.title) ||
    getTrimmedNonEmptyString(trustedConvData.listingTitle) ||
    getTrimmedNonEmptyString(trustedOrderData.itemTitle) ||
    "Marketplace Item";
  const senderLabel =
    getTrimmedNonEmptyString(messageData.senderName) ||
    (isBuyerSending
      ? (getTrimmedNonEmptyString(trustedConvData.buyerName) || "Buyer")
      : (getTrimmedNonEmptyString(listingData.sellerName) ||
        getTrimmedNonEmptyString(trustedConvData.sellerName) ||
        getTrimmedNonEmptyString(trustedOrderData.sellerName) ||
        "Seller"));
  const rawText = typeof messageData.text === "string" ? messageData.text.trim() : "";
  const snippet = rawText.length > 80 ? `${rawText.slice(0, 77)}...` : (rawText || "New message");
  const cleanOrderId = getTrimmedNonEmptyString(messageData.orderId);

  const title = `New Message: ${itemLabel}`;
  const titleKa = `ახალი შეტყობინება: ${itemLabel}`;
  const message = `${senderLabel}: "${snippet}"`;
  const messageKa = `${senderLabel}: "${snippet}"`;

  const notificationDoc = {
    id: notificationId,
    title,
    titleKa,
    message,
    messageKa,
    timestamp: now(),
    read: false,
    category: "market",
    type: "market_message",
    targetView: "market",
    sellerId: cleanSellerId,
    buyerId: cleanBuyerId,
    listingId: cleanListingId,
    conversationId: canonicalConversationId,
    ...(cleanOrderId ? { orderId: cleanOrderId } : {}),
    metadata: {
      type: "market_message",
      sellerId: cleanSellerId,
      buyerId: cleanBuyerId,
      listingId: cleanListingId,
      conversationId: canonicalConversationId,
      messageId: cleanMessageId,
      senderId: cleanSenderId,
      recipientId,
      ...(cleanOrderId ? { orderId: cleanOrderId } : {})
    }
  };

  try {
    await notifRef.create(notificationDoc);
  } catch (createError: any) {
    if (
      createError?.code === 6 ||
      createError?.code === "already-exists" ||
      /already exists/i.test(createError?.message || "")
    ) {
      logger.log(`[onMarketMessageCreated] Message notification ${notificationId} already created concurrently for ${recipientId}. Skipping.`);
      return { created: false, recipientId, notificationId, reason: "already_exists" };
    }
    throw createError;
  }

  logger.log(`[onMarketMessageCreated] Successfully created notification ${notificationId} for recipient ${recipientId} (${isBuyerSending ? "buyer->seller" : "seller->buyer"})`);
  return { created: true, recipientId, notificationId };
}

// ============================================================================
// CHAT-AUD-02 STAGE 1: UNREAD MESSAGES & READ CURSOR BACKEND FOUNDATION
// ============================================================================

export const DEFAULT_UNREAD_RECONCILE_CHUNK_SIZE = 200;

export interface MarketConversationDocument {
  conversationId: string;
  listingId: string;
  listingTitle: string;
  orderId: string | null;
  buyerId: string;
  sellerId: string;
  buyerName: string;
  sellerName: string;
  participants: string[];
  lastMessageId: string | null;
  lastMessageText: string;
  lastMessageAt: number | null;
  lastSenderId: string | null;
  buyerUnreadCount: number;
  sellerUnreadCount: number;
  buyerLastReadAt: number | null;
  sellerLastReadAt: number | null;
  buyerLastReadMessageId: string | null;
  sellerLastReadMessageId: string | null;
  updatedAt: number;
}

export function extractTimestampMs(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) {
    return val;
  }
  if (!val) return null;
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof val === "object") {
    const obj = val as Record<string, any>;
    if (typeof obj.toMillis === "function") {
      const ms = obj.toMillis();
      return typeof ms === "number" && Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.seconds === "number") {
      const nanos = typeof obj.nanoseconds === "number" ? obj.nanoseconds : 0;
      return obj.seconds * 1000 + Math.floor(nanos / 1e6);
    }
    if (typeof obj._seconds === "number") {
      const nanos = typeof obj._nanoseconds === "number" ? obj._nanoseconds : 0;
      return obj._seconds * 1000 + Math.floor(nanos / 1e6);
    }
  }
  if (typeof val === "string") {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function compareMessageOrder(
  aCreatedAtMs: number,
  aMessageId: string,
  bCreatedAtMs: number,
  bMessageId: string
): number {
  if (aCreatedAtMs !== bCreatedAtMs) {
    return aCreatedAtMs > bCreatedAtMs ? 1 : -1;
  }
  if (aMessageId === bMessageId) return 0;
  return aMessageId > bMessageId ? 1 : -1;
}

export interface MarketConversationUpdateDeps {
  messageId: string;
  messageData: Record<string, any> | undefined | null;
  firestore: {
    collection: (name: string) => any;
    runTransaction: <T>(updateFunction: (transaction: any) => Promise<T>) => Promise<T>;
  };
  now?: () => number;
  logger?: Pick<Console, "log" | "warn" | "error">;
}

export interface MarketConversationUpdateResult {
  updated: boolean;
  duplicate?: boolean;
  markedUnread?: boolean;
  conversationId?: string;
  recipientId?: string;
  reason?: string;
}

export async function processMarketMessageConversationUpdate({
  messageId,
  messageData,
  firestore,
  now = () => Date.now(),
  logger = console
}: MarketConversationUpdateDeps): Promise<MarketConversationUpdateResult> {
  const cleanMessageId = getTrimmedNonEmptyString(messageId);
  if (!cleanMessageId) {
    logger.warn("[onMarketMessageCreated:conv] Missing or invalid messageId.");
    return { updated: false, reason: "invalid_message_id" };
  }

  if (!messageData || typeof messageData !== "object") {
    logger.warn(`[onMarketMessageCreated:conv] Document data is empty for message ${cleanMessageId}.`);
    return { updated: false, reason: "empty_message_data" };
  }

  const cleanSenderId = getTrimmedNonEmptyString(messageData.senderId);
  const cleanSellerId = getTrimmedNonEmptyString(messageData.sellerId);
  const cleanBuyerId = getTrimmedNonEmptyString(messageData.buyerId);
  const cleanListingId = getTrimmedNonEmptyString(messageData.listingId);
  const cleanConversationId = getTrimmedNonEmptyString(messageData.conversationId);

  if (!cleanSenderId || !cleanSellerId || !cleanBuyerId || !cleanListingId || !cleanConversationId) {
    logger.warn(`[onMarketMessageCreated:conv] Message ${cleanMessageId} missing required identity/routing fields.`);
    return { updated: false, reason: "missing_required_fields" };
  }

  if (cleanBuyerId === cleanSellerId) {
    logger.warn(`[onMarketMessageCreated:conv] Message ${cleanMessageId} rejected: buyerId matches sellerId (${cleanSellerId}).`);
    return { updated: false, reason: "self_messaging_forbidden" };
  }

  const canonicalConversationId = `${cleanListingId}_${cleanBuyerId}`;
  if (cleanConversationId !== canonicalConversationId) {
    logger.warn(
      `[onMarketMessageCreated:conv] Message ${cleanMessageId} conversationId mismatch: ` +
      `got=${cleanConversationId}, expected=${canonicalConversationId}.`
    );
    return { updated: false, reason: "conversation_id_mismatch" };
  }

  if (cleanSenderId !== cleanBuyerId && cleanSenderId !== cleanSellerId) {
    logger.warn(`[onMarketMessageCreated:conv] Message ${cleanMessageId} senderId ${cleanSenderId} is neither buyer nor seller.`);
    return { updated: false, reason: "sender_not_participant" };
  }

  const rawParticipants = messageData.participants;
  if (!Array.isArray(rawParticipants) || rawParticipants.length !== 2) {
    logger.warn(`[onMarketMessageCreated:conv] Message ${cleanMessageId} missing or invalid participants array.`);
    return { updated: false, reason: "participants_invalid" };
  }
  const cleanParticipants = rawParticipants.map((p) => getTrimmedNonEmptyString(p));
  const participantSet = new Set(cleanParticipants);
  if (
    participantSet.size !== 2 ||
    !participantSet.has(cleanBuyerId) ||
    !participantSet.has(cleanSellerId)
  ) {
    logger.warn(`[onMarketMessageCreated:conv] Message ${cleanMessageId} participants mismatch.`);
    return { updated: false, reason: "participants_mismatch" };
  }

  // Dual-branch trust verification (active listing OR existing conversation / matching order)
  const trustResult = await verifyMarketMessageTrustSource({
    messageId: cleanMessageId,
    conversationId: canonicalConversationId,
    listingId: cleanListingId,
    buyerId: cleanBuyerId,
    sellerId: cleanSellerId,
    orderId: messageData.orderId,
    firestore,
    logPrefix: "[onMarketMessageCreated:conv]",
    logger
  });
  if (!trustResult.trusted) {
    return { updated: false, reason: trustResult.reason };
  }
  const listingData = trustResult.listingData;
  const trustedConvData = trustResult.conversationData || {};
  const trustedOrderData = trustResult.orderData || {};

  const isBuyerSending = cleanSenderId === cleanBuyerId;
  const recipientId = isBuyerSending ? cleanSellerId : cleanBuyerId;
  if (!recipientId || recipientId === cleanSenderId) {
    return { updated: false, reason: "invalid_recipient" };
  }

  if (messageData.receiverId !== undefined) {
    const cleanReceiverId = getTrimmedNonEmptyString(messageData.receiverId);
    if (!cleanReceiverId || cleanReceiverId !== recipientId) {
      return { updated: false, reason: "receiver_mismatch" };
    }
  }

  const nowMs = now();
  const messageCreatedAtMs = extractTimestampMs(messageData.createdAt) ?? nowMs;
  const rawText = typeof messageData.text === "string" ? messageData.text.trim() : "";
  const previewText = rawText.length > 500 ? `${rawText.slice(0, 497)}...` : rawText;
  const incomingOrderId = getTrimmedNonEmptyString(messageData.orderId) || null;
  const incomingListingTitle =
    getTrimmedNonEmptyString(messageData.listingTitle) ||
    getTrimmedNonEmptyString(listingData.title) ||
    getTrimmedNonEmptyString(trustedConvData.listingTitle) ||
    getTrimmedNonEmptyString(trustedOrderData.itemTitle) ||
    "Marketplace Item";

  const convRef = firestore.collection("market_conversations").doc(canonicalConversationId);
  const procRef = convRef.collection("processed_messages").doc(cleanMessageId);
  const unreadMsgRef = convRef.collection("unread").doc(recipientId).collection("messages").doc(cleanMessageId);

  return firestore.runTransaction(async (tx) => {
    const convSnap = await tx.get(convRef);
    const procSnap = await tx.get(procRef);

    if (procSnap.exists) {
      logger.log(`[onMarketMessageCreated:conv] Message ${cleanMessageId} already processed for ${canonicalConversationId}. Skipping.`);
      return {
        updated: false,
        duplicate: true,
        conversationId: canonicalConversationId,
        recipientId,
        reason: "already_processed"
      };
    }

    const existingConv = convSnap.exists ? ((convSnap.data() || {}) as Partial<MarketConversationDocument>) : null;
    if (existingConv) {
      const existingBuyer = getTrimmedNonEmptyString(existingConv.buyerId);
      const existingSeller = getTrimmedNonEmptyString(existingConv.sellerId);
      const existingListing = getTrimmedNonEmptyString(existingConv.listingId);
      if (
        (existingBuyer && existingBuyer !== cleanBuyerId) ||
        (existingSeller && existingSeller !== cleanSellerId) ||
        (existingListing && existingListing !== cleanListingId)
      ) {
        logger.warn(`[onMarketMessageCreated:conv] Conversation ${canonicalConversationId} participant mismatch on existing doc.`);
        return { updated: false, reason: "conversation_participant_conflict" };
      }
    }

    const prevBuyerUnread =
      typeof existingConv?.buyerUnreadCount === "number" && existingConv.buyerUnreadCount >= 0
        ? existingConv.buyerUnreadCount
        : 0;
    const prevSellerUnread =
      typeof existingConv?.sellerUnreadCount === "number" && existingConv.sellerUnreadCount >= 0
        ? existingConv.sellerUnreadCount
        : 0;

    const recipientLastReadAt = isBuyerSending
      ? (typeof existingConv?.sellerLastReadAt === "number" ? existingConv.sellerLastReadAt : null)
      : (typeof existingConv?.buyerLastReadAt === "number" ? existingConv.buyerLastReadAt : null);
    const recipientLastReadMessageId = isBuyerSending
      ? getTrimmedNonEmptyString(existingConv?.sellerLastReadMessageId)
      : getTrimmedNonEmptyString(existingConv?.buyerLastReadMessageId);

    const isAlreadyReadByCursor =
      recipientLastReadAt !== null &&
      compareMessageOrder(
        messageCreatedAtMs,
        cleanMessageId,
        recipientLastReadAt,
        recipientLastReadMessageId
      ) <= 0;

    const shouldMarkUnread = !isAlreadyReadByCursor;

    const nextBuyerUnread = !isBuyerSending && shouldMarkUnread ? prevBuyerUnread + 1 : prevBuyerUnread;
    const nextSellerUnread = isBuyerSending && shouldMarkUnread ? prevSellerUnread + 1 : prevSellerUnread;

    const prevLastMessageAt = typeof existingConv?.lastMessageAt === "number" ? existingConv.lastMessageAt : null;
    const prevLastMessageId = getTrimmedNonEmptyString(existingConv?.lastMessageId);

    const isNewerLastMessage =
      prevLastMessageAt === null ||
      compareMessageOrder(messageCreatedAtMs, cleanMessageId, prevLastMessageAt, prevLastMessageId) > 0;

    const nextSellerName =
      (!isBuyerSending ? getTrimmedNonEmptyString(messageData.senderName) : "") ||
      getTrimmedNonEmptyString(listingData.sellerName) ||
      getTrimmedNonEmptyString(existingConv?.sellerName) ||
      getTrimmedNonEmptyString(trustedOrderData.sellerName) ||
      "Seller";

    const nextBuyerName =
      (isBuyerSending ? getTrimmedNonEmptyString(messageData.senderName) : "") ||
      getTrimmedNonEmptyString(messageData.buyerName) ||
      getTrimmedNonEmptyString(existingConv?.buyerName) ||
      "Buyer";

    const existingOrderId = getTrimmedNonEmptyString(existingConv?.orderId) || null;
    const nextOrderId = isNewerLastMessage
      ? (incomingOrderId || existingOrderId)
      : (existingOrderId || incomingOrderId);

    const nextConvDoc: MarketConversationDocument = {
      conversationId: canonicalConversationId,
      listingId: cleanListingId,
      listingTitle: isNewerLastMessage
        ? incomingListingTitle
        : (getTrimmedNonEmptyString(existingConv?.listingTitle) || incomingListingTitle),
      orderId: nextOrderId,
      buyerId: cleanBuyerId,
      sellerId: cleanSellerId,
      buyerName: nextBuyerName,
      sellerName: nextSellerName,
      participants: [cleanBuyerId, cleanSellerId],
      lastMessageId: isNewerLastMessage ? cleanMessageId : (prevLastMessageId || cleanMessageId),
      lastMessageText: isNewerLastMessage
        ? previewText
        : (typeof existingConv?.lastMessageText === "string" ? existingConv.lastMessageText : previewText),
      lastMessageAt: isNewerLastMessage ? messageCreatedAtMs : prevLastMessageAt,
      lastSenderId: isNewerLastMessage
        ? cleanSenderId
        : (getTrimmedNonEmptyString(existingConv?.lastSenderId) || cleanSenderId),
      buyerUnreadCount: nextBuyerUnread,
      sellerUnreadCount: nextSellerUnread,
      buyerLastReadAt: typeof existingConv?.buyerLastReadAt === "number" ? existingConv.buyerLastReadAt : null,
      sellerLastReadAt: typeof existingConv?.sellerLastReadAt === "number" ? existingConv.sellerLastReadAt : null,
      buyerLastReadMessageId: getTrimmedNonEmptyString(existingConv?.buyerLastReadMessageId) || null,
      sellerLastReadMessageId: getTrimmedNonEmptyString(existingConv?.sellerLastReadMessageId) || null,
      updatedAt: now()
    };

    tx.set(procRef, {
      messageId: cleanMessageId,
      conversationId: canonicalConversationId,
      senderId: cleanSenderId,
      recipientId,
      createdAt: messageCreatedAtMs,
      processedAt: nextConvDoc.updatedAt
    });

    if (shouldMarkUnread) {
      tx.set(unreadMsgRef, {
        messageId: cleanMessageId,
        conversationId: canonicalConversationId,
        senderId: cleanSenderId,
        recipientId,
        createdAt: messageCreatedAtMs,
        recordedAt: nextConvDoc.updatedAt
      });
    }

    tx.set(convRef, nextConvDoc, { merge: true });

    return {
      updated: true,
      duplicate: false,
      markedUnread: shouldMarkUnread,
      conversationId: canonicalConversationId,
      recipientId
    };
  });
}

export async function processMarketMessageCreated(
  deps: MarketConversationUpdateDeps
): Promise<{
  conversation: MarketConversationUpdateResult;
  notification: MarketMessageNotificationResult;
}> {
  let conversation: MarketConversationUpdateResult = { updated: false, reason: "not_run" };
  let notification: MarketMessageNotificationResult = { created: false, reason: "not_run" };

  try {
    conversation = await processMarketMessageConversationUpdate(deps);
  } catch (err) {
    (deps.logger || console).error(
      `[onMarketMessageCreated] Error updating conversation state for message ${deps.messageId}:`,
      err
    );
    conversation = { updated: false, reason: "error" };
  }

  try {
    notification = await processMarketMessageNotification(deps);
  } catch (err) {
    (deps.logger || console).error(
      `[onMarketMessageCreated] Error creating message notification for message ${deps.messageId}:`,
      err
    );
    notification = { created: false, reason: "error" };
  }

  return { conversation, notification };
}

export interface MarkMarketConversationReadRequest {
  conversationId: string;
  lastVisibleMessageId: string;
}

export interface MarkMarketConversationReadDeps {
  callerUid: string | null | undefined;
  conversationId: unknown;
  lastVisibleMessageId: unknown;
  firestore: {
    collection: (name: string) => any;
    runTransaction: <T>(updateFunction: (transaction: any) => Promise<T>) => Promise<T>;
  };
  now?: () => number;
  chunkSize?: number;
  logger?: Pick<Console, "log" | "warn" | "error">;
}

export interface MarkMarketConversationReadResult {
  success: boolean;
  conversationId: string;
  role: "buyer" | "seller";
  unreadCount: number;
  lastReadAt: number;
  lastReadMessageId: string;
  clearedCount: number;
}

export async function processMarkMarketConversationRead({
  callerUid,
  conversationId,
  lastVisibleMessageId,
  firestore,
  now = () => Date.now(),
  chunkSize = DEFAULT_UNREAD_RECONCILE_CHUNK_SIZE,
  logger = console
}: MarkMarketConversationReadDeps): Promise<MarkMarketConversationReadResult> {
  const cleanCallerUid = getTrimmedNonEmptyString(callerUid);
  if (!cleanCallerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to mark conversation as read.");
  }

  const cleanConversationId = getTrimmedNonEmptyString(conversationId);
  const cleanLastVisibleMessageId = getTrimmedNonEmptyString(lastVisibleMessageId);
  if (!cleanConversationId || cleanConversationId.length > 260) {
    throw new HttpsError("invalid-argument", "conversationId must be a valid non-empty string.");
  }
  if (!cleanLastVisibleMessageId || cleanLastVisibleMessageId.length > 128) {
    throw new HttpsError("invalid-argument", "lastVisibleMessageId must be a valid non-empty string.");
  }

  const convRef = firestore.collection("market_conversations").doc(cleanConversationId);
  const initialConvSnap = await convRef.get();
  if (!initialConvSnap.exists) {
    throw new HttpsError("not-found", "Conversation not found.");
  }

  const initialConvData = (initialConvSnap.data() || {}) as Partial<MarketConversationDocument>;
  const convBuyerId = getTrimmedNonEmptyString(initialConvData.buyerId);
  const convSellerId = getTrimmedNonEmptyString(initialConvData.sellerId);
  if (!convBuyerId || !convSellerId || convBuyerId === convSellerId) {
    throw new HttpsError("failed-precondition", "Conversation participant metadata is invalid.");
  }
  if (cleanCallerUid !== convBuyerId && cleanCallerUid !== convSellerId) {
    throw new HttpsError("permission-denied", "Only conversation participants can mark messages as read.");
  }

  const msgSnap = await firestore.collection("market_messages").doc(cleanLastVisibleMessageId).get();
  if (!msgSnap.exists) {
    throw new HttpsError("not-found", "Target message not found.");
  }

  const msgData = msgSnap.data() || {};
  const msgListingId = getTrimmedNonEmptyString(msgData.listingId);
  const msgBuyerId = getTrimmedNonEmptyString(msgData.buyerId);
  const msgConversationId =
    getTrimmedNonEmptyString(msgData.conversationId) ||
    (msgListingId && msgBuyerId ? `${msgListingId}_${msgBuyerId}` : "");

  if (!msgConversationId || msgConversationId !== cleanConversationId) {
    throw new HttpsError(
      "permission-denied",
      "Target message does not belong to the specified conversation."
    );
  }

  if (Array.isArray(msgData.participants)) {
    const cleanMsgParticipants = msgData.participants.map((p: unknown) => getTrimmedNonEmptyString(p));
    if (!cleanMsgParticipants.includes(cleanCallerUid)) {
      throw new HttpsError("permission-denied", "Caller is not a participant of the target message.");
    }
  }

  const role: "buyer" | "seller" = cleanCallerUid === convBuyerId ? "buyer" : "seller";
  const targetCreatedAtMs = extractTimestampMs(msgData.createdAt) ?? now();
  const safeChunkSize = Math.max(1, Math.min(chunkSize, 250));
  const unreadMsgsCol = convRef.collection("unread").doc(cleanCallerUid).collection("messages");

  let totalCleared = 0;
  let finalUnreadCount = 0;
  let finalLastReadAt = targetCreatedAtMs;
  let finalLastReadMessageId = cleanLastVisibleMessageId;

  const MAX_CHUNKS = 100;
  for (let iteration = 0; iteration < MAX_CHUNKS; iteration++) {
    const stepOutcome = await firestore.runTransaction(async (tx) => {
      const freshConvSnap = await tx.get(convRef);
      if (!freshConvSnap.exists) {
        throw new HttpsError("not-found", "Conversation not found.");
      }

      const freshConv = (freshConvSnap.data() || {}) as Partial<MarketConversationDocument>;
      const freshBuyerId = getTrimmedNonEmptyString(freshConv.buyerId);
      const freshSellerId = getTrimmedNonEmptyString(freshConv.sellerId);
      if (cleanCallerUid !== freshBuyerId && cleanCallerUid !== freshSellerId) {
        throw new HttpsError("permission-denied", "Caller is no longer a participant in this conversation.");
      }

      const activeRole: "buyer" | "seller" = cleanCallerUid === freshBuyerId ? "buyer" : "seller";
      const prevReadAt = activeRole === "buyer"
        ? (typeof freshConv.buyerLastReadAt === "number" ? freshConv.buyerLastReadAt : null)
        : (typeof freshConv.sellerLastReadAt === "number" ? freshConv.sellerLastReadAt : null);
      const prevReadMsgId = activeRole === "buyer"
        ? getTrimmedNonEmptyString(freshConv.buyerLastReadMessageId)
        : getTrimmedNonEmptyString(freshConv.sellerLastReadMessageId);

      // Monotonic cursor progression: never regress read cursor if an older messageId arrives late
      const useIncomingCursor =
        prevReadAt === null ||
        compareMessageOrder(targetCreatedAtMs, cleanLastVisibleMessageId, prevReadAt, prevReadMsgId) > 0;

      const effectiveCursorMs = useIncomingCursor ? targetCreatedAtMs : (prevReadAt as number);
      const effectiveCursorMsgId = useIncomingCursor ? cleanLastVisibleMessageId : prevReadMsgId;

      const unreadQuery = unreadMsgsCol.orderBy("createdAt", "asc").limit(safeChunkSize + 1);
      const unreadSnap = await tx.get(unreadQuery);
      const docs = unreadSnap?.docs || [];

      const toDelete: any[] = [];
      const remainingUnread: any[] = [];

      for (const docSnap of docs) {
        const dData = typeof docSnap.data === "function" ? (docSnap.data() || {}) : {};
        const dCreatedAtMs = extractTimestampMs(dData.createdAt) ?? 0;
        const dMsgId = getTrimmedNonEmptyString(dData.messageId) || docSnap.id;

        if (compareMessageOrder(dCreatedAtMs, dMsgId, effectiveCursorMs, effectiveCursorMsgId) <= 0) {
          toDelete.push(docSnap);
        } else {
          remainingUnread.push(docSnap);
        }
      }

      const batchToDelete = toDelete.slice(0, safeChunkSize);
      for (const docSnap of batchToDelete) {
        tx.delete(docSnap.ref);
      }

      const lastReturnedDoc = docs.length > 0 ? docs[docs.length - 1] : null;
      const lastReturnedData = lastReturnedDoc && typeof lastReturnedDoc.data === "function"
        ? (lastReturnedDoc.data() || {})
        : null;
      const lastReturnedMs = lastReturnedData ? (extractTimestampMs(lastReturnedData.createdAt) ?? 0) : 0;
      const hasMoreAtOrBeforeCursor =
        docs.length > safeChunkSize &&
        batchToDelete.length === safeChunkSize &&
        lastReturnedMs <= effectiveCursorMs;

      const currentUnreadCount = activeRole === "buyer"
        ? (typeof freshConv.buyerUnreadCount === "number" ? freshConv.buyerUnreadCount : 0)
        : (typeof freshConv.sellerUnreadCount === "number" ? freshConv.sellerUnreadCount : 0);

      const nextUnreadCount =
        !hasMoreAtOrBeforeCursor && docs.length <= safeChunkSize
          ? remainingUnread.length
          : Math.max(remainingUnread.length, currentUnreadCount - batchToDelete.length);

      const updatedAt = now();
      const updatePatch: Record<string, any> =
        activeRole === "buyer"
          ? {
              buyerUnreadCount: nextUnreadCount,
              buyerLastReadAt: effectiveCursorMs,
              buyerLastReadMessageId: effectiveCursorMsgId,
              updatedAt
            }
          : {
              sellerUnreadCount: nextUnreadCount,
              sellerLastReadAt: effectiveCursorMs,
              sellerLastReadMessageId: effectiveCursorMsgId,
              updatedAt
            };

      tx.update(convRef, updatePatch);

      return {
        clearedThisChunk: batchToDelete.length,
        hasMore: hasMoreAtOrBeforeCursor,
        unreadCount: nextUnreadCount,
        lastReadAt: effectiveCursorMs,
        lastReadMessageId: effectiveCursorMsgId
      };
    });

    totalCleared += stepOutcome.clearedThisChunk;
    finalUnreadCount = stepOutcome.unreadCount;
    finalLastReadAt = stepOutcome.lastReadAt;
    finalLastReadMessageId = stepOutcome.lastReadMessageId;

    if (!stepOutcome.hasMore || stepOutcome.clearedThisChunk === 0) {
      break;
    }
  }

  logger.log(
    `[markMarketConversationRead] ${role} (${cleanCallerUid}) read ${cleanConversationId} ` +
    `up to ${finalLastReadMessageId} (${finalLastReadAt}); cleared=${totalCleared}, remaining=${finalUnreadCount}`
  );

  return {
    success: true,
    conversationId: cleanConversationId,
    role,
    unreadCount: finalUnreadCount,
    lastReadAt: finalLastReadAt,
    lastReadMessageId: finalLastReadMessageId,
    clearedCount: totalCleared
  };
}

/**
 * Callable Cloud Function: markMarketConversationRead
 *
 * Allows an authenticated buyer or seller participant to advance their read cursor
 * up to a verified message in that conversation and clear their unread markers.
 */
export const markMarketConversationRead = onCall<MarkMarketConversationReadRequest>(
  async (request) => {
    return processMarkMarketConversationRead({
      callerUid: request.auth?.uid,
      conversationId: request.data?.conversationId,
      lastVisibleMessageId: request.data?.lastVisibleMessageId,
      firestore: db
    });
  }
);

/**
 * Backend Event Trigger: onMarketMessageCreated
 * 
 * - Transactionally maintains server-authoritative `market_conversations/{conversationId}`
 *   unread counts, lastMessage ordering, and per-message idempotency markers.
 * - Preserves verified two-way buyer <-> seller notifications in `users/{recipientId}/notifications`.
 */
export const onMarketMessageCreated = onDocumentCreated(
  {
    document: "market_messages/{messageId}",
    database: DATABASE_ID
  },
  async (event) => {
    try {
      const snapshot = event.data;
      if (!snapshot) {
        console.warn("[onMarketMessageCreated] No snapshot data available in event.");
        return;
      }

      const messageData = snapshot.data();
      const messageId = event.params.messageId || snapshot.id;
      const firestore = snapshot.ref.firestore || db;

      await processMarketMessageCreated({
        messageId,
        messageData,
        firestore
      });
    } catch (error) {
      // Failure safety: Do not fail core message transaction
      console.error(`[onMarketMessageCreated] Error processing market message ${event.params?.messageId}:`, error);
    }
  }
);

export interface OrderUpdatedRestorationDeps {
  orderId: string;
  beforeData: Record<string, any> | undefined | null;
  afterData: Record<string, any> | undefined | null;
  firestore: {
    collection: (name: string) => any;
    runTransaction: <T>(fn: (tx: any) => Promise<T>) => Promise<T>;
  };
  deleteSentinel?: unknown;
  logger?: Pick<Console, "log" | "warn" | "error">;
}

export interface OrderUpdatedRestorationResult {
  restored: boolean;
  reason: string;
  nextStock?: number;
}

function getAuthoritativeStockCF(data: Record<string, any> | null | undefined): number | undefined {
  if (!data) return undefined;
  if (typeof data.stock === "number" && Number.isFinite(data.stock)) {
    return Math.max(0, Math.floor(data.stock));
  }
  if (typeof data.quantity === "number" && Number.isFinite(data.quantity)) {
    return Math.max(0, Math.floor(data.quantity));
  }
  return undefined;
}

function isUniqueDigitalAssetListingCF(data: Record<string, any> | null | undefined): boolean {
  if (!data) return false;
  const cat = typeof data.category === "string" ? data.category.trim().toLowerCase() : "";
  const type = typeof data.listingType === "string" ? data.listingType.trim().toLowerCase() : "";
  return ["social-accounts", "youtube-channels", "digital-projects", "digital"].includes(cat) || type === "digital";
}

function normalizeOrderQtyCF(rawQty: unknown): number {
  if (typeof rawQty === "number" && Number.isInteger(rawQty) && rawQty >= 1) {
    return rawQty;
  }
  return 1;
}

export async function processOrderUpdatedRestoration({
  orderId,
  beforeData,
  afterData,
  firestore,
  deleteSentinel = FieldValue.delete(),
  logger = console
}: OrderUpdatedRestorationDeps): Promise<OrderUpdatedRestorationResult> {
  if (!beforeData || !afterData) {
    return { restored: false, reason: "missing_snapshot" };
  }

  const oldStatus = beforeData.status;
  const newStatus = afterData.status;

  if (
    (oldStatus !== "pending" && oldStatus !== "booked") ||
    (newStatus !== "cancelled" && newStatus !== "refunded")
  ) {
    return { restored: false, reason: "non_cancellation_transition" };
  }

  const listingId = getTrimmedNonEmptyString(afterData.listingId || beforeData.listingId);
  const sellerId = getTrimmedNonEmptyString(afterData.sellerId || beforeData.sellerId);
  if (!listingId || !sellerId) {
    logger.warn(`[onOrderUpdated] Order ${orderId} cancelled but missing listingId or sellerId.`);
    return { restored: false, reason: "missing_order_metadata" };
  }

  const rawOrderType = afterData.orderType || beforeData.orderType || "product";
  const orderType = typeof rawOrderType === "string" ? rawOrderType.trim().toLowerCase() : "product";
  const isPhysical = orderType === "product";
  const isProjectAsset = orderType === "project";

  if (!isPhysical && !isProjectAsset) {
    logger.log(`[onOrderUpdated] Order ${orderId} cancelled for repeatable/non-exclusive order (${orderType}). No listing restoration needed.`);
    return { restored: false, reason: "non_restorable_order_type" };
  }

  const orderRef = firestore.collection("orders").doc(orderId);
  const listingRef = firestore.collection("listings").doc(listingId);

  return await firestore.runTransaction(async (tx: any) => {
    const freshOrderSnap = await tx.get(orderRef);
    const hasFreshOrder = Boolean(freshOrderSnap && freshOrderSnap.exists);
    const freshOrder = hasFreshOrder ? (freshOrderSnap.data() as Record<string, any> | undefined) : undefined;

    if (freshOrder) {
      if (freshOrder.stockRestored === true) {
        return { restored: false, reason: "already_restored" };
      }
      if (freshOrder.status !== "cancelled" && freshOrder.status !== "refunded") {
        return { restored: false, reason: "order_not_cancelled" };
      }
    } else if (afterData.stockRestored === true) {
      return { restored: false, reason: "already_restored" };
    }

    const freshListingSnap = await tx.get(listingRef);
    if (!freshListingSnap.exists) {
      logger.log(`[onOrderUpdated] Order ${orderId} cancelled, but associated listing ${listingId} no longer exists.`);
      return { restored: false, reason: "listing_not_found" };
    }

    const freshListing = freshListingSnap.data();
    if (!freshListing) {
      return { restored: false, reason: "empty_listing" };
    }

    if (freshListing.sellerId !== sellerId) {
      logger.warn(`[onOrderUpdated] Transaction aborted: sellerId mismatch for listing ${listingId}.`);
      return { restored: false, reason: "seller_mismatch" };
    }

    const currentListingStatus = typeof freshListing.status === "string"
      ? freshListing.status.trim().toLowerCase()
      : "";

    const isStockTracked = isPhysical && (
      freshOrder
        ? freshOrder.stockTracked === true
        : (afterData.stockTracked === true || beforeData.stockTracked === true)
    );

    if (isStockTracked) {
      if (isUniqueDigitalAssetListingCF(freshListing)) {
        logger.warn(`[onOrderUpdated] Protected digital asset ${listingId} from tracked stock restoration on order ${orderId}.`);
        return { restored: false, reason: "digital_asset_protected" };
      }

      if (currentListingStatus !== "active" && currentListingStatus !== "sold") {
        logger.log(`[onOrderUpdated] Tracked physical listing ${listingId} status is '${freshListing.status}'. No action taken.`);
        return { restored: false, reason: "unexpected_status" };
      }

      const currentStock = getAuthoritativeStockCF(freshListing);
      if (currentStock === undefined) {
        logger.log(`[onOrderUpdated] Tracked order ${orderId} references listing ${listingId} with no numeric stock field.`);
        return { restored: false, reason: "missing_tracked_stock" };
      }

      const orderQty = normalizeOrderQtyCF(freshOrder?.quantity ?? afterData.quantity ?? beforeData.quantity);
      const nextStock = currentStock + orderQty;

      const listingPatch: Record<string, any> = {
        stock: nextStock,
        status: "active",
        isSold: false,
        lastRestoredOrderId: orderId
      };
      if (freshListing.activeOrderId === orderId || (currentListingStatus === "sold" && freshListing.activeOrderId)) {
        listingPatch.activeOrderId = deleteSentinel;
      }

      tx.update(listingRef, listingPatch);
      if (hasFreshOrder) {
        tx.update(orderRef, { stockRestored: true });
      }
      logger.log(`[onOrderUpdated] Safely restored +${orderQty} stock (${currentStock} -> ${nextStock}) on listing ${listingId} for order ${orderId}.`);
      return { restored: true, reason: "restored_stock", nextStock };
    }

    if (freshListing.activeOrderId !== orderId) {
      logger.warn(
        `[onOrderUpdated] Restoration skipped/aborted for listing ${listingId}: ` +
        `activeOrderId '${freshListing.activeOrderId || ""}' does not match order '${orderId}'.`
      );
      return { restored: false, reason: "active_order_mismatch" };
    }

    if (currentListingStatus === "active") {
      // Already restored atomically by client transaction; safe no-op prevents duplicate writes.
      return { restored: false, reason: "already_active" };
    }

    if (isProjectAsset) {
      if (currentListingStatus === "sold" || freshListing.isSold === true) {
        logger.warn(`[onOrderUpdated] Protected sold digital asset ${listingId} from restoration on order ${orderId}.`);
        return { restored: false, reason: "digital_asset_already_sold" };
      }
      if (currentListingStatus !== "reserved") {
        logger.log(`[onOrderUpdated] Digital asset ${listingId} status is '${freshListing.status}' (not reserved). No action taken.`);
        return { restored: false, reason: "unexpected_status" };
      }
    } else if (currentListingStatus !== "sold" && currentListingStatus !== "reserved") {
      logger.log(`[onOrderUpdated] Physical listing ${listingId} status is '${freshListing.status}'. No action taken.`);
      return { restored: false, reason: "unexpected_status" };
    }

    tx.update(listingRef, {
      status: "active",
      isSold: false,
      activeOrderId: deleteSentinel
    });
    logger.log(`[onOrderUpdated] Safely restored listing ${listingId} to active for verified order ${orderId}.`);
    return { restored: true, reason: "restored" };
  });
}

/**
 * Backend Event Trigger: onOrderUpdated
 *
 * Safe Order Cancellation Audit & Transactional Listing/Stock Restoration:
 * - Handles cancellations/refunds from 'pending' or 'booked' state.
 * - Supports physical 'product' orders (regardless of shippingDetails) and unique digital asset 'project' orders.
 * - Tracked-stock physical orders restore `stock += order.quantity` idempotently using `order.stockRestored === true`.
 * - Untracked/digital asset orders require strict sellerId + activeOrderId provenance match inside Firestore transaction.
 * - NEVER restores a 'sold' digital asset and safely no-ops if client transaction already restored.
 */
export const onOrderUpdated = onDocumentUpdated(
  {
    document: "orders/{orderId}",
    database: DATABASE_ID
  },
  async (event) => {
    try {
      const beforeSnap = event.data?.before;
      const afterSnap = event.data?.after;
      if (!beforeSnap || !afterSnap) return;

      const orderId = event.params.orderId || afterSnap.id;
      const firestore = afterSnap.ref.firestore || db;

      await processOrderUpdatedRestoration({
        orderId,
        beforeData: beforeSnap.data(),
        afterData: afterSnap.data(),
        firestore
      });
    } catch (error) {
      console.error(`[onOrderUpdated] Error handling cancellation event for order ${event.params?.orderId}:`, error);
    }
  }
);

/**
 * Helper to delete a subcollection on a deleted Clip document in bounded batches.
 */
async function deleteClipSubcollectionBatch(
  firestore: any,
  clipId: string,
  subcollectionName: "likes" | "comments",
  batchSize = 400
): Promise<number> {
  const subRef = firestore.collection("clips").doc(clipId).collection(subcollectionName);
  let totalDeleted = 0;

  // Sweep in bounded chunks so large clips with > 400 likes/comments never hit batch limits
  while (true) {
    const snap = await subRef.limit(batchSize).get();
    if (!snap || snap.empty || !Array.isArray(snap.docs) || snap.docs.length === 0) {
      break;
    }

    const batch = firestore.batch();
    for (const docSnap of snap.docs) {
      batch.delete(docSnap.ref);
    }
    await batch.commit();
    totalDeleted += snap.docs.length;

    if (snap.docs.length < batchSize) {
      break;
    }
  }

  return totalDeleted;
}

export async function processClipDeletedCleanup(params: {
  clipId: string;
  firestore: any;
}): Promise<{ likesDeleted: number; commentsDeleted: number }> {
  const { clipId, firestore } = params;
  if (!clipId || typeof clipId !== "string" || !clipId.trim()) {
    return { likesDeleted: 0, commentsDeleted: 0 };
  }

  const likesDeleted = await deleteClipSubcollectionBatch(firestore, clipId, "likes");
  const commentsDeleted = await deleteClipSubcollectionBatch(firestore, clipId, "comments");
  return { likesDeleted, commentsDeleted };
}

/**
 * Backend Event Trigger: onClipDeleted
 *
 * Cleans up per-user `likes/{userId}` documents (which have `allow list: if false`)
 * and any overflow `comments/{commentId}` documents when a Clip document is deleted.
 */
export const onClipDeleted = onDocumentDeleted(
  {
    document: "clips/{clipId}",
    database: DATABASE_ID
  },
  async (event) => {
    try {
      const snap = event.data;
      const clipId = event.params?.clipId || snap?.id;
      if (!clipId) return;
      const firestore = snap?.ref?.firestore || db;

      const result = await processClipDeletedCleanup({ clipId, firestore });
      console.log(
        `[onClipDeleted] Cleaned up clip ${clipId}: ${result.likesDeleted} likes, ${result.commentsDeleted} comments removed.`
      );
    } catch (error) {
      console.error(`[onClipDeleted] Error cleaning up subcollections for clip ${event.params?.clipId}:`, error);
    }
  }
);
