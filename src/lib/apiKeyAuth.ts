import crypto from 'crypto';
import type express from 'express';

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
export const DEFAULT_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const DEFAULT_RATE_LIMIT_MAX = 120;
export const DEFAULT_FAILED_AUTH_WINDOW_MS = 15 * 60 * 1000;
export const DEFAULT_FAILED_AUTH_MAX = 20;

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

/**
 * Derives a domain-separated, non-reversible SHA-256 identifier for rate-limit buckets.
 * Never embeds the plaintext token or raw `access_key_hashes` document ID.
 */
export function deriveNonReversibleRateLimitKeyId(token: string): string {
  const tokenHash = hashProtonApiKey(token);
  return crypto
    .createHash('sha256')
    .update(`proton_api_key_rl_v1:${tokenHash}`, 'utf8')
    .digest('hex');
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

export interface ApiKeyRateLimitRecord {
  totalHits: number;
  resetTime?: Date;
}

/**
 * Injectable rate-limit store adapter interface for API key authentication.
 *
 * ARCHITECTURE LIMITATION:
 * No distributed shared backend store (such as Redis) is provisioned by default.
 * When `rateLimitStore` is omitted, `createInMemoryApiKeyRateLimitStore()` is used
 * as a process-local fallback (`localOnly: true`). Process-local counters do NOT
 * provide distributed rate limiting across multiple Cloud Run or Vercel instances.
 * Inject a shared store (`localOnly: false`) via `rateLimitStore` in production
 * multi-instance deployments.
 */
export interface ApiKeyRateLimitStore {
  increment(key: string, windowMs: number): Promise<ApiKeyRateLimitRecord> | ApiKeyRateLimitRecord;
  get?(key: string): Promise<ApiKeyRateLimitRecord | undefined> | ApiKeyRateLimitRecord | undefined;
  resetKey?(key: string): Promise<void> | void;
  readonly localOnly?: boolean;
}

export interface InMemoryRateLimitStoreOptions {
  nowMs?: () => number;
  maxEntries?: number;
}

/**
 * Process-local in-memory `ApiKeyRateLimitStore` fallback (`localOnly: true`).
 * Does NOT synchronize counters across multiple server instances.
 */
export function createInMemoryApiKeyRateLimitStore(
  options: InMemoryRateLimitStoreOptions = {}
): ApiKeyRateLimitStore {
  const { nowMs = () => Date.now(), maxEntries = 10_000 } = options;
  const buckets = new Map<string, { totalHits: number; resetTimeMs: number }>();

  function pruneExpired(now: number): void {
    for (const [k, entry] of buckets.entries()) {
      if (entry.resetTimeMs <= now) {
        buckets.delete(k);
      }
    }
    if (buckets.size > maxEntries) {
      buckets.clear();
    }
  }

  return {
    localOnly: true,
    get(key: string): ApiKeyRateLimitRecord | undefined {
      const now = nowMs();
      const existing = buckets.get(key);
      if (!existing) return undefined;
      if (existing.resetTimeMs <= now) {
        buckets.delete(key);
        return undefined;
      }
      return {
        totalHits: existing.totalHits,
        resetTime: new Date(existing.resetTimeMs),
      };
    },
    increment(key: string, windowMs: number): ApiKeyRateLimitRecord {
      const now = nowMs();
      const safeWindowMs = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : DEFAULT_RATE_LIMIT_WINDOW_MS;
      const existing = buckets.get(key);
      if (existing && existing.resetTimeMs > now) {
        existing.totalHits += 1;
        return {
          totalHits: existing.totalHits,
          resetTime: new Date(existing.resetTimeMs),
        };
      }
      if (buckets.size >= maxEntries) {
        pruneExpired(now);
      }
      const resetTimeMs = now + safeWindowMs;
      buckets.set(key, { totalHits: 1, resetTimeMs });
      return {
        totalHits: 1,
        resetTime: new Date(resetTimeMs),
      };
    },
    resetKey(key: string): void {
      buckets.delete(key);
    },
  };
}

export interface TrustProxyValidationResult {
  valid: boolean;
  mode: 'disabled' | 'hops' | 'subnet_or_list' | 'custom_fn' | 'permissive_boolean';
  clientIp: string;
  warning?: string;
  reason?: string;
}

/**
 * Validates Express `trust proxy` configuration for IP-based failed-auth throttling.
 *
 * Trust-proxy assumptions:
 * - Behind Cloud Run / Vercel / reverse proxies, configure a bounded hop count
 *   (e.g. `app.set('trust proxy', 1)`, as set in `src/serverApp.ts`) or trusted
 *   subnet list so `req.ip` reflects the true edge-forwarded client IP.
 * - `app.set('trust proxy', true)` is UNSAFE because clients can spoof
 *   `X-Forwarded-For` headers to bypass IP rate limits (`valid: false`).
 * - When `trust proxy` is unset/false, `req.socket.remoteAddress` / `req.ip` is used
 *   and any client-supplied `X-Forwarded-For` header is not trusted.
 */
export function validateExpressTrustProxy(req: express.Request): TrustProxyValidationResult {
  const trustProxy = typeof req.app?.get === 'function' ? req.app.get('trust proxy') : undefined;
  const socketIp =
    (typeof req.socket?.remoteAddress === 'string' && req.socket.remoteAddress) ||
    (typeof (req as any).connection?.remoteAddress === 'string' && (req as any).connection.remoteAddress) ||
    '';
  const hasForwardedHeader = Boolean(req.headers?.['x-forwarded-for']);

  if (trustProxy === true) {
    return {
      valid: false,
      mode: 'permissive_boolean',
      clientIp: socketIp || 'unknown',
      reason:
        "Express 'trust proxy' must not be set to boolean true; arbitrary X-Forwarded-For headers allow IP rate-limit bypass. Configure a bounded hop count (e.g. 1) or trusted proxy list.",
    };
  }

  if (typeof trustProxy === 'number') {
    return {
      valid: true,
      mode: 'hops',
      clientIp: (typeof req.ip === 'string' && req.ip) || socketIp || 'unknown',
    };
  }

  if (typeof trustProxy === 'function') {
    return {
      valid: true,
      mode: 'custom_fn',
      clientIp: (typeof req.ip === 'string' && req.ip) || socketIp || 'unknown',
    };
  }

  if (Boolean(trustProxy)) {
    return {
      valid: true,
      mode: 'subnet_or_list',
      clientIp: (typeof req.ip === 'string' && req.ip) || socketIp || 'unknown',
    };
  }

  return {
    valid: true,
    mode: 'disabled',
    clientIp: socketIp || (typeof req.ip === 'string' && req.ip) || 'unknown',
    ...(hasForwardedHeader
      ? {
          warning:
            "X-Forwarded-For header present while Express 'trust proxy' is disabled; ignoring forwarded header and using socket address.",
        }
      : {}),
  };
}

function hashFailedAuthSubject(clientIp: string): string {
  return crypto
    .createHash('sha256')
    .update(`proton_failed_auth_ip_v1:${clientIp.trim() || 'unknown'}`, 'utf8')
    .digest('hex');
}

function setStandardRateLimitHeaders(
  res: express.Response,
  limit: number,
  record: ApiKeyRateLimitRecord,
  nowMs: number,
  isExceeded: boolean
): void {
  const remaining = Math.max(0, limit - record.totalHits);
  res.setHeader('RateLimit-Limit', String(limit));
  res.setHeader('RateLimit-Remaining', String(remaining));
  if (record.resetTime instanceof Date && Number.isFinite(record.resetTime.getTime())) {
    const resetSeconds = Math.max(1, Math.ceil((record.resetTime.getTime() - nowMs) / 1000));
    res.setHeader('RateLimit-Reset', String(resetSeconds));
    if (isExceeded) {
      res.setHeader('Retry-After', String(resetSeconds));
    }
  }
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
  /** Window duration in ms for per-key authenticated API-key rate limits (default: 15m). */
  rateLimitWindowMs?: number;
  /** Max requests per window for each valid API key (default: 120). */
  rateLimitMax?: number;
  /** Window duration in ms for failed/missing credential throttling (default: `rateLimitWindowMs`). */
  failedAuthRateLimitWindowMs?: number;
  /** Stricter max failed/missing credential attempts per IP per window (default: 20, or <= half of rateLimitMax). */
  failedAuthRateLimitMax?: number;
  /**
   * Injectable shared rate-limit store adapter (e.g. Redis/KV/Firestore).
   * Falls back to process-local `createInMemoryApiKeyRateLimitStore()` (`localOnly: true`) if omitted.
   */
  rateLimitStore?: ApiKeyRateLimitStore;
  /** Optional dedicated store override for failed/missing auth buckets (defaults to `rateLimitStore`). */
  failedAuthRateLimitStore?: ApiKeyRateLimitStore;
  /** Reject requests when Express `trust proxy` is dangerously set to boolean `true` (default: true). */
  rejectPermissiveTrustProxy?: boolean;
  /** Optional hook invoked once when Express trust-proxy validation emits a warning or error. */
  onTrustProxyWarning?: (result: TrustProxyValidationResult) => void;
  allowFirebaseFallback?: boolean;
  verifyFirebaseBearer?: (
    req: express.Request
  ) => Promise<{ uid?: string; email?: string; error?: string; status?: number; code?: string }>;
}

/**
 * Reusable Express middleware for authenticating external API requests via PROTON API Access Keys
 * (`Authorization: Bearer proton_sk_<keyId>_<secret>`), featuring:
 * - Separated rate limits for failed/missing credentials (IP-scoped, stricter) vs valid API keys
 *   (per-key non-reversible SHA-256 bucket key).
 * - Clean injectable `ApiKeyRateLimitStore` adapter for shared distributed backends (with explicit
 *   `localOnly: true` in-memory fallback for single-process execution).
 * - Express `trust proxy` validation preventing `X-Forwarded-For` IP spoofing bypasses.
 * - Optional preserved Firebase ID-token fallback authentication.
 */
export function createApiKeyAuthMiddleware(
  options: CreateApiKeyAuthMiddlewareOptions
): express.RequestHandler[] {
  const {
    getFirestore,
    requiredScopes = [],
    nowMs = () => Date.now(),
    lastUsedThrottleMs = DEFAULT_LAST_USED_THROTTLE_MS,
    rateLimitWindowMs = DEFAULT_RATE_LIMIT_WINDOW_MS,
    rateLimitMax = DEFAULT_RATE_LIMIT_MAX,
    failedAuthRateLimitWindowMs = rateLimitWindowMs,
    failedAuthRateLimitMax = options.rateLimitMax !== undefined
      ? Math.max(1, Math.min(DEFAULT_FAILED_AUTH_MAX, Math.floor(options.rateLimitMax / 2)))
      : DEFAULT_FAILED_AUTH_MAX,
    rateLimitStore,
    failedAuthRateLimitStore,
    rejectPermissiveTrustProxy = true,
    onTrustProxyWarning,
    allowFirebaseFallback = false,
    verifyFirebaseBearer,
  } = options;

  const cooldownCache = new Map<string, number>();
  const defaultStore = rateLimitStore || createInMemoryApiKeyRateLimitStore({ nowMs });
  const validKeyStore: ApiKeyRateLimitStore = defaultStore;
  const failedAuthStore: ApiKeyRateLimitStore = failedAuthRateLimitStore || defaultStore;
  let trustProxyWarningEmitted = false;

  const isActiveBucket = (record: ApiKeyRateLimitRecord | undefined, now: number): record is ApiKeyRateLimitRecord => {
    if (!record) return false;
    if (record.resetTime instanceof Date && record.resetTime.getTime() <= now) {
      return false;
    }
    return true;
  };

  const handleFailedAuth = async (
    res: express.Response,
    failBucketKey: string,
    now: number,
    failureStatus: number,
    failureError: string,
    failureCode: string
  ) => {
    const failRecord = await failedAuthStore.increment(failBucketKey, failedAuthRateLimitWindowMs);
    const exceeded = failRecord.totalHits > failedAuthRateLimitMax;
    setStandardRateLimitHeaders(res, failedAuthRateLimitMax, failRecord, now, exceeded);
    if (exceeded) {
      return res.status(429).json({
        error: 'Too many failed authentication attempts. Please retry later.',
        code: 'auth/rate-limited',
      });
    }
    return res.status(failureStatus).json({
      error: failureError,
      code: failureCode,
    });
  };

  const authenticate: express.RequestHandler = async (req, res, next) => {
    const now = nowMs();
    const trustProxyCheck = validateExpressTrustProxy(req);
    if (!trustProxyCheck.valid) {
      if (!trustProxyWarningEmitted) {
        trustProxyWarningEmitted = true;
        onTrustProxyWarning?.(trustProxyCheck);
      }
      if (rejectPermissiveTrustProxy) {
        return res.status(500).json({
          error: 'Server configuration error: insecure Express trust proxy setting',
          code: 'auth/invalid-trust-proxy-config',
        });
      }
    } else if (trustProxyCheck.warning && !trustProxyWarningEmitted) {
      trustProxyWarningEmitted = true;
      onTrustProxyWarning?.(trustProxyCheck);
    }

    const failBucketKey = `api_key:failed:ip:${hashFailedAuthSubject(trustProxyCheck.clientIp)}`;
    const token = extractBearerToken(req);

    // 1. Missing Authorization Bearer token -> stricter failed-auth bucket (zero Firestore calls)
    if (!token) {
      return handleFailedAuth(
        res,
        failBucketKey,
        now,
        OPAQUE_INVALID_KEY_FAILURE.status,
        OPAQUE_INVALID_KEY_FAILURE.error,
        OPAQUE_INVALID_KEY_FAILURE.code
      );
    }

    const tokenKind = classifyBearerToken(token);

    // 2. Preserve existing Firebase ID-token fallback behavior when explicitly enabled
    if (tokenKind === 'firebase_jwt' && allowFirebaseFallback && verifyFirebaseBearer) {
      const fbResult = await verifyFirebaseBearer(req);
      if (!fbResult.uid) {
        return handleFailedAuth(
          res,
          failBucketKey,
          now,
          fbResult.status || 401,
          fbResult.error || 'Unauthorized: Invalid authentication token',
          fbResult.code || 'auth/invalid-id-token'
        );
      }
      (req as any).apiAuth = {
        authType: 'firebase',
        uid: fbResult.uid,
        email: fbResult.email,
      } satisfies ApiKeyAuthContext;
      return next();
    }

    // 3. Non-API-key or syntactically invalid API-key -> stricter failed-auth bucket (zero Firestore calls)
    if (tokenKind !== 'api_key' || !parseProtonApiKeyToken(token)) {
      return handleFailedAuth(
        res,
        failBucketKey,
        now,
        OPAQUE_INVALID_KEY_FAILURE.status,
        OPAQUE_INVALID_KEY_FAILURE.error,
        OPAQUE_INVALID_KEY_FAILURE.code
      );
    }

    // 4. Short-circuit brute-force IP lockout before hitting Firestore
    if (typeof failedAuthStore.get === 'function') {
      const existingFailed = await failedAuthStore.get(failBucketKey);
      if (isActiveBucket(existingFailed, now) && existingFailed.totalHits >= failedAuthRateLimitMax) {
        setStandardRateLimitHeaders(res, failedAuthRateLimitMax, existingFailed, now, true);
        return res.status(429).json({
          error: 'Too many failed authentication attempts. Please retry later.',
          code: 'auth/rate-limited',
        });
      }
    }

    // 5. Short-circuit already-exhausted valid key quota before hitting Firestore
    const nonReversibleKeyBucketId = deriveNonReversibleRateLimitKeyId(token);
    const validBucketKey = `api_key:valid:${nonReversibleKeyBucketId}`;
    if (typeof validKeyStore.get === 'function') {
      const existingValid = await validKeyStore.get(validBucketKey);
      if (isActiveBucket(existingValid, now) && existingValid.totalHits >= rateLimitMax) {
        setStandardRateLimitHeaders(res, rateLimitMax, existingValid, now, true);
        return res.status(429).json({
          error: 'Too many API authentication requests. Please retry later.',
          code: 'auth/rate-limited',
        });
      }
    }

    // 6. Authoritative SHA-256 verification against Firestore
    const result = await verifyProtonApiKeyToken({
      token,
      getFirestore,
      requiredScopes,
      nowMs,
      lastUsedThrottleMs,
      lastUsedCooldownCache: cooldownCache,
    });

    if (result.ok === false) {
      if (result.status === 401) {
        return handleFailedAuth(
          res,
          failBucketKey,
          now,
          result.status,
          result.error,
          result.code
        );
      }

      if (result.status === 403) {
        // Valid key lacking required scope: apply per-key rate limit, not failed-IP lockout
        const keyRecord = await validKeyStore.increment(validBucketKey, rateLimitWindowMs);
        const exceeded = keyRecord.totalHits > rateLimitMax;
        setStandardRateLimitHeaders(res, rateLimitMax, keyRecord, now, exceeded);
        if (exceeded) {
          return res.status(429).json({
            error: 'Too many API authentication requests. Please retry later.',
            code: 'auth/rate-limited',
          });
        }
      }

      return res.status(result.status).json({
        error: result.error,
        code: result.code,
      });
    }

    // 7. Authenticated API-key traffic: apply separated per-key rate limit
    const validRecord = await validKeyStore.increment(validBucketKey, rateLimitWindowMs);
    const exceeded = validRecord.totalHits > rateLimitMax;
    setStandardRateLimitHeaders(res, rateLimitMax, validRecord, now, exceeded);
    if (exceeded) {
      return res.status(429).json({
        error: 'Too many API authentication requests. Please retry later.',
        code: 'auth/rate-limited',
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

  return [authenticate];
}
