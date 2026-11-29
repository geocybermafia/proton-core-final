import crypto from 'crypto';
import type express from 'express';
import { rateLimit } from 'express-rate-limit';

export const PROTON_API_KEY_PREFIX = 'proton_sk_';
export const PROTON_API_KEY_REGEX = /^proton_sk_([a-f0-9]{16})_([A-Za-z0-9_-]{43})$/;
export const ALLOWED_API_KEY_SCOPES = [
  'read:profile',
  'read:analytics',
  'read:listings',
  'ai:generate',
] as const;

export type ApiKeyScope = (typeof ALLOWED_API_KEY_SCOPES)[number];

export const DEFAULT_LAST_USED_THROTTLE_MS = 60 * 1000;

export type BearerTokenKind = 'api_key' | 'firebase_jwt' | 'unknown';

export function isProtonApiKeyToken(token: string): boolean {
  return typeof token === 'string' && token.trim().startsWith(PROTON_API_KEY_PREFIX);
}

export function parseProtonApiKeyToken(token: string): { keyId: string; secret: string } | null {
  if (typeof token !== 'string') return null;
  const trimmed = token.trim();
  const match = PROTON_API_KEY_REGEX.exec(trimmed);
  if (!match) return null;
  return {
    keyId: match[1],
    secret: match[2],
  };
}

export function classifyBearerToken(token: string): BearerTokenKind {
  if (typeof token !== 'string') return 'unknown';
  const trimmed = token.trim();
  if (!trimmed) return 'unknown';
  if (trimmed.startsWith(PROTON_API_KEY_PREFIX)) {
    return 'api_key';
  }
  const parts = trimmed.split('.');
  if (parts.length === 3 && parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) {
    return 'firebase_jwt';
  }
  return 'unknown';
}

export function hashProtonApiKey(token: string): string {
  return crypto.createHash('sha256').update(token.trim(), 'utf8').digest('hex');
}

export function extractBearerToken(req: Pick<express.Request, 'headers'>): string | null {
  const authHeader = req.headers?.authorization || (req.headers as Record<string, any>)?.Authorization;
  if (typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim().replace(/^["']|["']$/g, '');
  return token || null;
}

export interface ApiKeyVerificationSuccess {
  ok: true;
  uid: string;
  keyId: string;
  scopes: string[];
  /** Non-blocking background write handle (internal/testing only; never serialized in responses). */
  _lastUsedUpdatePromise?: Promise<void>;
}

export interface ApiKeyVerificationFailure {
  ok: false;
  status: 401 | 403 | 503;
  error: string;
  code: string;
}

export type ApiKeyVerificationResult = ApiKeyVerificationSuccess | ApiKeyVerificationFailure;

export interface VerifyApiKeyOptions {
  token: string;
  getFirestore: () => Promise<any>;
  requiredScopes?: string[];
  nowMs?: () => number;
  lastUsedThrottleMs?: number;
  lastUsedCooldownCache?: Map<string, number>;
}

const OPAQUE_INVALID_KEY_FAILURE: ApiKeyVerificationFailure = {
  ok: false,
  status: 401,
  error: 'Unauthorized: Invalid or expired API access key',
  code: 'auth/invalid-api-key',
};

const OPAQUE_INSUFFICIENT_SCOPE_FAILURE: ApiKeyVerificationFailure = {
  ok: false,
  status: 403,
  error: 'Forbidden: API access key lacks required scope',
  code: 'auth/insufficient-scope',
};

const defaultCooldownCache = new Map<string, number>();

export async function verifyProtonApiKeyToken(
  options: VerifyApiKeyOptions
): Promise<ApiKeyVerificationResult> {
  const {
    token,
    getFirestore,
    requiredScopes = [],
    nowMs = () => Date.now(),
    lastUsedThrottleMs = DEFAULT_LAST_USED_THROTTLE_MS,
    lastUsedCooldownCache = defaultCooldownCache,
  } = options;

  const parsed = parseProtonApiKeyToken(token);
  if (!parsed) {
    return OPAQUE_INVALID_KEY_FAILURE;
  }

  let db: any;
  try {
    db = await getFirestore();
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'Service unavailable: API authentication store unavailable',
      code: 'auth/service-unavailable',
    };
  }

  const tokenHash = hashProtonApiKey(token);
  const hashDocRef = db.collection('access_key_hashes').doc(tokenHash);

  let hashSnap: any;
  try {
    hashSnap = await hashDocRef.get();
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'Service unavailable: API authentication store unavailable',
      code: 'auth/service-unavailable',
    };
  }

  if (!hashSnap || !hashSnap.exists) {
    return OPAQUE_INVALID_KEY_FAILURE;
  }

  const record = typeof hashSnap.data === 'function' ? hashSnap.data() : hashSnap;
  if (!record || typeof record !== 'object') {
    return OPAQUE_INVALID_KEY_FAILURE;
  }

  const uid = typeof record.uid === 'string' ? record.uid.trim() : '';
  const keyId = typeof record.keyId === 'string' ? record.keyId.trim() : '';
  if (!uid || !keyId || keyId !== parsed.keyId) {
    return OPAQUE_INVALID_KEY_FAILURE;
  }

  // Reject revoked keys (opaque 401)
  if (record.revokedAt !== null && record.revokedAt !== undefined) {
    return OPAQUE_INVALID_KEY_FAILURE;
  }

  const now = nowMs();

  // Reject expired keys (opaque 401)
  if (typeof record.expiresAt === 'number' && record.expiresAt <= now) {
    return OPAQUE_INVALID_KEY_FAILURE;
  }

  // Enforce required scopes
  const keyScopes: string[] = Array.isArray(record.scopes)
    ? record.scopes.filter((s: unknown): s is string => typeof s === 'string')
    : [];

  if (requiredScopes.length > 0) {
    const missingScope = requiredScopes.some((reqScope) => !keyScopes.includes(reqScope));
    if (missingScope) {
      return OPAQUE_INSUFFICIENT_SCOPE_FAILURE;
    }
  }

  // Throttled non-blocking lastUsedAt update
  const recordedLastUsed = typeof record.lastUsedAt === 'number' ? record.lastUsedAt : 0;
  const cachedLastUsed = lastUsedCooldownCache.get(tokenHash) ?? 0;
  const effectiveLastUsed = Math.max(recordedLastUsed, cachedLastUsed);

  let _lastUsedUpdatePromise: Promise<void> | undefined;
  if (now - effectiveLastUsed >= lastUsedThrottleMs) {
    if (lastUsedCooldownCache.size > 5000) {
      lastUsedCooldownCache.clear();
    }
    lastUsedCooldownCache.set(tokenHash, now);

    const userKeyRef = db.collection('users').doc(uid).collection('accessKeys').doc(keyId);
    _lastUsedUpdatePromise = Promise.allSettled([
      hashDocRef.update({ lastUsedAt: now }),
      userKeyRef.update({ lastUsedAt: now }),
    ])
      .then(() => undefined)
      .catch(() => {
        // Non-blocking audit timestamp best-effort; never log token or hash
      });
  }

  return {
    ok: true,
    uid,
    keyId,
    scopes: keyScopes,
    ...(_lastUsedUpdatePromise ? { _lastUsedUpdatePromise } : {}),
  };
}

export interface ApiKeyAuthContext {
  authType: 'api_key' | 'firebase';
  uid: string;
  keyId?: string;
  scopes?: string[];
  email?: string;
}

export interface CreateApiKeyAuthMiddlewareOptions {
  getFirestore: () => Promise<any>;
  requiredScopes?: string[];
  nowMs?: () => number;
  lastUsedThrottleMs?: number;
  rateLimitWindowMs?: number;
  rateLimitMax?: number;
  allowFirebaseFallback?: boolean;
  verifyFirebaseBearer?: (
    req: express.Request
  ) => Promise<{ uid?: string; email?: string; error?: string; status?: number; code?: string }>;
}

/**
 * Reusable Express middleware for authenticating external API requests via PROTON API Access Keys
 * (`Authorization: Bearer proton_sk_<keyId>_<secret>`), with rate limiting, SHA-256 hash lookup,
 * revocation/expiration/scope enforcement, and throttled non-blocking `lastUsedAt` tracking.
 */
export function createApiKeyAuthMiddleware(
  options: CreateApiKeyAuthMiddlewareOptions
): express.RequestHandler[] {
  const {
    getFirestore,
    requiredScopes = [],
    nowMs = () => Date.now(),
    lastUsedThrottleMs = DEFAULT_LAST_USED_THROTTLE_MS,
    rateLimitWindowMs = 15 * 60 * 1000,
    rateLimitMax = 120,
    allowFirebaseFallback = false,
    verifyFirebaseBearer,
  } = options;

  const cooldownCache = new Map<string, number>();

  const limiter = rateLimit({
    windowMs: rateLimitWindowMs,
    max: rateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: 'Too many API authentication requests. Please retry later.',
        code: 'auth/rate-limited',
      });
    },
  });

  const authenticate: express.RequestHandler = async (req, res, next) => {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({
        error: OPAQUE_INVALID_KEY_FAILURE.error,
        code: OPAQUE_INVALID_KEY_FAILURE.code,
      });
    }

    const tokenKind = classifyBearerToken(token);

    if (tokenKind === 'firebase_jwt' && allowFirebaseFallback && verifyFirebaseBearer) {
      const fbResult = await verifyFirebaseBearer(req);
      if (!fbResult.uid) {
        return res.status(fbResult.status || 401).json({
          error: fbResult.error || 'Unauthorized: Invalid authentication token',
          code: fbResult.code || 'auth/invalid-id-token',
        });
      }
      (req as any).apiAuth = {
        authType: 'firebase',
        uid: fbResult.uid,
        email: fbResult.email,
      } satisfies ApiKeyAuthContext;
      return next();
    }

    if (tokenKind !== 'api_key') {
      return res.status(401).json({
        error: OPAQUE_INVALID_KEY_FAILURE.error,
        code: OPAQUE_INVALID_KEY_FAILURE.code,
      });
    }

    const result = await verifyProtonApiKeyToken({
      token,
      getFirestore,
      requiredScopes,
      nowMs,
      lastUsedThrottleMs,
      lastUsedCooldownCache: cooldownCache,
    });

    if (result.ok === false) {
      return res.status(result.status).json({
        error: result.error,
        code: result.code,
      });
    }

    (req as any).apiAuth = {
      authType: 'api_key',
      uid: result.uid,
      keyId: result.keyId,
      scopes: result.scopes,
    } satisfies ApiKeyAuthContext;

    return next();
  };

  return [limiter, authenticate];
}
