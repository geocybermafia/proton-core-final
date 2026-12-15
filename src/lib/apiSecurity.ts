import crypto from "crypto";
import type express from "express";
import {
  classifyBearerToken,
  createInMemoryApiKeyRateLimitStore,
  extractBearerToken,
  validateExpressTrustProxy,
  type ApiKeyRateLimitRecord,
  type ApiKeyRateLimitStore,
  type TrustProxyValidationResult,
} from "./apiKeyAuth.js";

export const PRIMARY_FIREBASE_PROJECT_ID = "proton-core-ai";
export const KNOWN_FIRESTORE_DATABASE_ID = "ai-studio-01dfb83a-da41-4952-8647-6368b0e05d51";
const ALLOWED_SERVER_FIREBASE_PROJECT_IDS = new Set<string>([PRIMARY_FIREBASE_PROJECT_ID]);

const GOOGLE_SECURETOKEN_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

export class AuthServiceUnavailableError extends Error {
  readonly status = 503;
  readonly code = "auth/service-unavailable";

  constructor(message = "Authentication verification service temporarily unavailable") {
    super(message);
    this.name = "AuthServiceUnavailableError";
  }
}

export interface VerifiedFirebaseIdentity {
  uid: string;
  email?: string;
  aud: string;
}

export interface VerifyBearerResult {
  uid?: string;
  email?: string;
  aud?: string;
  error?: string;
  status?: number;
  code?: string;
  reason?: string;
}

export interface RequestAuthContext {
  authType: "firebase";
  uid: string;
  email?: string;
  aud?: string;
}

export interface GeminiRateLimitOptions {
  windowMs?: number;
  maxPerUser?: number;
  maxPerIp?: number;
  failedAuthWindowMs?: number;
  failedAuthMaxPerIp?: number;
  rateLimitStore?: ApiKeyRateLimitStore;
  failedAuthRateLimitStore?: ApiKeyRateLimitStore;
  nowMs?: () => number;
  rejectPermissiveTrustProxy?: boolean;
  onTrustProxyWarning?: (result: TrustProxyValidationResult) => void;
}

export const DEFAULT_GEMINI_RATE_LIMITS = {
  WINDOW_MS: 15 * 60 * 1000, // 15 minutes
  MAX_PER_USER: 60, // Authenticated user ceiling per window
  MAX_PER_IP: 120, // Shared/NAT IP ceiling per window
  FAILED_AUTH_WINDOW_MS: 15 * 60 * 1000, // 15 minutes
  FAILED_AUTH_MAX_PER_IP: 25, // Failed/missing auth attempts per IP before lockout
} as const;

export const DEFAULT_STORAGE_WRITE_RATE_LIMITS = {
  WINDOW_MS: 15 * 60 * 1000,
  MAX_PER_IP: 120,
} as const;

/**
 * Authoritative security contract for all Express routes mounted on `apiRouter`.
 * Used both as architectural documentation and automated regression verification.
 */
export const API_ROUTE_SECURITY_POLICY = [
  { method: "GET", path: "/health", access: "public", auth: "none", rateLimit: "none" },
  { method: "GET", path: "/storage/file/:uid/:filename", access: "public_cdn_proxy", auth: "none", rateLimit: "none" },
  { method: "POST", path: "/storage/upload-listing-image", access: "authenticated", auth: "firebase_id_token", rateLimit: "ip" },
  { method: "POST", path: "/storage/upload-avatar", access: "authenticated", auth: "firebase_id_token", rateLimit: "ip" },
  { method: "POST", path: "/storage/delete-listing-image", access: "authenticated_owner", auth: "firebase_id_token", rateLimit: "ip" },
  { method: "DELETE", path: "/storage/file/:uid/:filename", access: "authenticated_owner", auth: "firebase_id_token", rateLimit: "ip" },
  { method: "POST", path: "/storage/create-clip-upload-url", access: "authenticated", auth: "firebase_id_token", rateLimit: "ip" },
  { method: "POST", path: "/storage/delete-clip-video", access: "authenticated_owner", auth: "firebase_id_token", rateLimit: "ip" },
  { method: "POST", path: "/gemini", access: "authenticated", auth: "firebase_id_token", rateLimit: "uid_and_ip_plus_failed_auth" },
  { method: "POST", path: "/market/listing-event", access: "hybrid_optional_auth", auth: "firebase_id_token_if_present", rateLimit: "ip" },
  { method: "POST", path: "/market/seller-funnel-event", access: "hybrid_confirmed_requires_auth", auth: "firebase_id_token_required_for_confirmed", rateLimit: "ip" },
  { method: "GET", path: "/market/listing-stats", access: "authenticated_owner", auth: "firebase_id_token", rateLimit: "ip" },
  { method: "GET", path: "/market/rankings", access: "public_aggregated", auth: "none", rateLimit: "ip" },
  { method: "POST", path: "/market/competition-preference", access: "authenticated", auth: "firebase_id_token", rateLimit: "ip" },
  { method: "POST", path: "/market/listings", access: "authenticated_owner", auth: "firebase_id_token", rateLimit: "ip" },
  { method: "GET", path: "/market-preview", access: "public_ssr_metadata", auth: "none", rateLimit: "none" },
  { method: "GET", path: "/market-hub", access: "public_ssr_metadata", auth: "none", rateLimit: "none" },
  { method: "GET", path: "/market-hub/:listingId", access: "public_ssr_metadata", auth: "none", rateLimit: "none" },
  { method: "GET", path: "/profile-preview", access: "public", auth: "none", rateLimit: "ip" },
] as const;

const _adminAuthMap = new Map<string, any>();
let _googlePublicCerts: Record<string, string> | null = null;
let _googlePublicCertsExpiresAt = 0;

export function resetGooglePublicCertsCacheForTests(): void {
  _googlePublicCerts = null;
  _googlePublicCertsExpiresAt = 0;
}

export async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (_googlePublicCerts && now < _googlePublicCertsExpiresAt) {
    return _googlePublicCerts;
  }

  try {
    const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      throw new AuthServiceUnavailableError(`Google public certs request failed (${res.status})`);
    }
    const payload = (await res.json()) as Record<string, unknown>;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new AuthServiceUnavailableError("Google public certs payload invalid");
    }

    const validCerts: Record<string, string> = {};
    for (const [kid, pem] of Object.entries(payload)) {
      if (
        typeof kid === "string" &&
        kid.trim() &&
        typeof pem === "string" &&
        (pem.includes("BEGIN CERTIFICATE") || pem.includes("BEGIN PUBLIC KEY"))
      ) {
        validCerts[kid] = pem;
      }
    }

    if (Object.keys(validCerts).length === 0) {
      throw new AuthServiceUnavailableError("Google public certs response contained no certificates");
    }

    const cc = res.headers.get("cache-control") || "";
    const match = cc.match(/max-age=(\d+)/i);
    const parsedMaxAge = match ? parseInt(match[1], 10) : 3600;
    const boundedMaxAgeSec = Number.isFinite(parsedMaxAge)
      ? Math.max(60, Math.min(parsedMaxAge, 86_400))
      : 3600;

    _googlePublicCerts = validCerts;
    _googlePublicCertsExpiresAt = now + boundedMaxAgeSec * 1000;
    return _googlePublicCerts;
  } catch (err: any) {
    // Fail-closed once cached certs have expired — never continue trusting stale certs past max-age
    _googlePublicCerts = null;
    _googlePublicCertsExpiresAt = 0;
    console.warn("[AuthSecurity] Failed to fetch Google public certs:", err?.message || String(err));
    if (err instanceof AuthServiceUnavailableError) {
      throw err;
    }
    throw new AuthServiceUnavailableError("Unable to reach Firebase public certificate authority");
  }
}

export function getTrustedFirebaseProjectIds(): string[] {
  const configuredEnvProjectId =
    typeof process.env.FIREBASE_PROJECT_ID === "string" ? process.env.FIREBASE_PROJECT_ID.trim() : "";

  if (
    configuredEnvProjectId &&
    configuredEnvProjectId !== KNOWN_FIRESTORE_DATABASE_ID &&
    ALLOWED_SERVER_FIREBASE_PROJECT_IDS.has(configuredEnvProjectId)
  ) {
    return [configuredEnvProjectId];
  }

  return [PRIMARY_FIREBASE_PROJECT_ID];
}

type DirectVerifyDetailedResult =
  | { ok: true; identity: VerifiedFirebaseIdentity }
  | { ok: false; reason: "invalid_token" | "service_unavailable" };

export async function verifyFirebaseTokenDirectlyDetailed(
  idToken: string,
  trustedProjects: string[] = getTrustedFirebaseProjectIds(),
  certProvider?: () => Promise<Record<string, string>>
): Promise<DirectVerifyDetailedResult> {
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    return { ok: false, reason: "invalid_token" };
  }

  const allowedProjects = Array.from(
    new Set(
      (Array.isArray(trustedProjects) ? trustedProjects : [])
        .map((p) => (typeof p === "string" ? p.trim() : ""))
        .filter((p) => Boolean(p) && p !== KNOWN_FIRESTORE_DATABASE_ID)
    )
  );
  if (allowedProjects.length === 0) {
    return { ok: false, reason: "invalid_token" };
  }

  let header: Record<string, any>;
  let payload: Record<string, any>;
  try {
    const unpaddedHeader = parts[0].replace(/-/g, "+").replace(/_/g, "/");
    const headerB64 = unpaddedHeader + "=".repeat((4 - (unpaddedHeader.length % 4)) % 4);
    header = JSON.parse(Buffer.from(headerB64, "base64").toString("utf8"));

    const unpaddedPayload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payloadB64 = unpaddedPayload + "=".repeat((4 - (unpaddedPayload.length % 4)) % 4);
    payload = JSON.parse(Buffer.from(payloadB64, "base64").toString("utf8"));
  } catch {
    return { ok: false, reason: "invalid_token" };
  }

  if (!header || typeof header !== "object" || Array.isArray(header)) {
    return { ok: false, reason: "invalid_token" };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, reason: "invalid_token" };
  }

  // Validate header & claims BEFORE certificate verification so invalid/foreign tokens fail immediately as 401
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid.trim()) {
    return { ok: false, reason: "invalid_token" };
  }
  if (typeof payload.aud !== "string" || !allowedProjects.includes(payload.aud)) {
    return { ok: false, reason: "invalid_token" };
  }
  if (payload.aud === KNOWN_FIRESTORE_DATABASE_ID) {
    return { ok: false, reason: "invalid_token" };
  }
  if (payload.iss !== `https://securetoken.google.com/${payload.aud}`) {
    return { ok: false, reason: "invalid_token" };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp) || payload.exp <= nowSec) {
    return { ok: false, reason: "invalid_token" };
  }
  if (typeof payload.iat !== "number" || !Number.isFinite(payload.iat) || payload.iat > nowSec + 300) {
    return { ok: false, reason: "invalid_token" };
  }
  if (
    payload.nbf !== undefined &&
    (typeof payload.nbf !== "number" || !Number.isFinite(payload.nbf) || payload.nbf > nowSec + 300)
  ) {
    return { ok: false, reason: "invalid_token" };
  }
  if (
    payload.auth_time !== undefined &&
    (typeof payload.auth_time !== "number" || !Number.isFinite(payload.auth_time) || payload.auth_time > nowSec + 300)
  ) {
    return { ok: false, reason: "invalid_token" };
  }
  if (typeof payload.sub !== "string" || !payload.sub.trim() || payload.sub.length > 128) {
    return { ok: false, reason: "invalid_token" };
  }

  let certs: Record<string, string>;
  try {
    certs = certProvider ? await certProvider() : await getGooglePublicCerts();
  } catch {
    return { ok: false, reason: "service_unavailable" };
  }

  if (!certs || typeof certs !== "object" || Object.keys(certs).length === 0) {
    return { ok: false, reason: "service_unavailable" };
  }

  const cert = certs[header.kid];
  if (!cert) {
    return { ok: false, reason: "invalid_token" };
  }

  try {
    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${parts[0]}.${parts[1]}`);
    const unpaddedSig = parts[2].replace(/-/g, "+").replace(/_/g, "/");
    const sigB64 = unpaddedSig + "=".repeat((4 - (unpaddedSig.length % 4)) % 4);
    const sig = Buffer.from(sigB64, "base64");
    if (!verifier.verify(cert, sig)) {
      return { ok: false, reason: "invalid_token" };
    }
  } catch {
    return { ok: false, reason: "invalid_token" };
  }

  return {
    ok: true,
    identity: {
      uid: payload.sub,
      email: typeof payload.email === "string" ? payload.email : undefined,
      aud: payload.aud,
    },
  };
}

export async function verifyFirebaseTokenDirectly(
  idToken: string,
  trustedProjects: string[] = getTrustedFirebaseProjectIds(),
  certProvider?: () => Promise<Record<string, string>>
): Promise<VerifiedFirebaseIdentity | null> {
  const result = await verifyFirebaseTokenDirectlyDetailed(idToken, trustedProjects, certProvider);
  return result.ok ? result.identity : null;
}

async function getVerifiedAdminAuth(targetProjectId?: string) {
  const trustedProjects = getTrustedFirebaseProjectIds();
  const projectId = targetProjectId || trustedProjects[0] || PRIMARY_FIREBASE_PROJECT_ID;
  if (!trustedProjects.includes(projectId) || projectId === KNOWN_FIRESTORE_DATABASE_ID) {
    throw new Error(`Untrusted Firebase project ID rejected: ${projectId}`);
  }

  const { initializeApp: initAdminApp, getApps: getAdminApps } = await import("firebase-admin/app");
  const { getAuth: getAdminAuth } = await import("firebase-admin/auth");

  if (!_adminAuthMap.has(projectId)) {
    const existing = getAdminApps().find(
      (a: any) => a.name === projectId || (a.name === "[DEFAULT]" && a.options?.projectId === projectId)
    );
    const adminApp = existing || initAdminApp({ projectId }, projectId);
    _adminAuthMap.set(projectId, getAdminAuth(adminApp));
  }
  return _adminAuthMap.get(projectId);
}

const DEFINITIVE_INVALID_TOKEN_ADMIN_CODES = new Set([
  "auth/id-token-expired",
  "auth/id-token-revoked",
  "auth/invalid-id-token",
  "auth/argument-error",
  "auth/user-disabled",
  "auth/user-not-found",
]);

export async function verifyBearerTokenFromRequest(
  req: express.Request,
  customVerifier?: (token: string) => Promise<{ uid: string; email?: string } | null>,
  customCertProvider?: () => Promise<Record<string, string>>
): Promise<VerifyBearerResult> {
  const authHeader = req.headers.authorization || (req.headers as Record<string, any>)["Authorization"];
  const bearerMatch = typeof authHeader === "string" ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
  if (!bearerMatch) {
    return {
      error: "Unauthorized: Missing or invalid Authorization header",
      status: 401,
      code: "auth/missing-id-token",
    };
  }
  const idToken = bearerMatch[1].trim().replace(/^["']|["']$/g, "");
  if (!idToken) {
    return {
      error: "Unauthorized: Empty authentication token",
      status: 401,
      code: "auth/missing-id-token",
    };
  }

  if (customVerifier) {
    try {
      const customResult = await customVerifier(idToken);
      if (customResult?.uid) {
        return { uid: customResult.uid, email: customResult.email };
      }
      return {
        error: "Unauthorized: Invalid or expired Firebase authentication token",
        status: 401,
        code: "auth/invalid-id-token",
      };
    } catch (e: any) {
      if (e instanceof AuthServiceUnavailableError || e?.code === "auth/service-unavailable" || e?.status === 503) {
        return {
          error: "Service unavailable: Authentication verification service temporarily unavailable",
          status: 503,
          code: "auth/service-unavailable",
        };
      }
      return {
        error: "Unauthorized: Invalid or expired Firebase authentication token",
        status: 401,
        code: e?.code || "auth/invalid-id-token",
      };
    }
  }

  const tokenKind = classifyBearerToken(idToken);
  if (tokenKind === "api_key") {
    return {
      error: "Unauthorized: This endpoint requires a Firebase ID token rather than a PROTON API access key",
      status: 401,
      code: "auth/invalid-id-token",
      reason: "API access keys are not accepted on interactive Firebase routes.",
    };
  }

  const tokenParts = idToken.split(".");
  if (tokenParts.length !== 3) {
    return {
      error: "Unauthorized: Invalid or expired Firebase authentication token",
      status: 401,
      code: "auth/invalid-id-token",
      reason: "Malformed JWT structure. Expected 3 segments.",
    };
  }

  // Strictly use server-configured trusted Firebase Project IDs (never trust unverified JWT aud)
  const trustedProjects = getTrustedFirebaseProjectIds();

  if (customCertProvider) {
    const directResult = await verifyFirebaseTokenDirectlyDetailed(idToken, trustedProjects, customCertProvider);
    if (directResult.ok) {
      return {
        uid: directResult.identity.uid,
        email: directResult.identity.email,
        aud: directResult.identity.aud,
      };
    }
    if (directResult.reason === "service_unavailable") {
      return {
        error: "Service unavailable: Authentication verification service temporarily unavailable",
        status: 503,
        code: "auth/service-unavailable",
        reason: "Certificate authority unavailable",
      };
    }
    return {
      error: "Unauthorized: Invalid or expired Firebase authentication token",
      status: 401,
      code: "auth/invalid-id-token",
      reason: "Token verification rejected",
    };
  }

  // 1. Prefer Firebase Admin SDK verifyIdToken strictly against trusted server-configured projects
  let lastAuthError: any = null;
  let adminExplicitlyRejectedToken = false;
  for (const projId of trustedProjects) {
    try {
      const authInstance = await getVerifiedAdminAuth(projId);
      const decoded = await authInstance.verifyIdToken(idToken);
      if (
        decoded?.uid &&
        typeof decoded.aud === "string" &&
        trustedProjects.includes(decoded.aud) &&
        decoded.aud === projId &&
        decoded.aud !== KNOWN_FIRESTORE_DATABASE_ID
      ) {
        return { uid: decoded.uid, email: decoded.email, aud: decoded.aud };
      }
      adminExplicitlyRejectedToken = true;
    } catch (authErr: any) {
      lastAuthError = authErr;
      if (typeof authErr?.code === "string" && DEFINITIVE_INVALID_TOKEN_ADMIN_CODES.has(authErr.code)) {
        adminExplicitlyRejectedToken = true;
      }
    }
  }

  // If Admin SDK definitively rejected a revoked/expired/disabled token, fail immediately
  if (adminExplicitlyRejectedToken && lastAuthError?.code === "auth/id-token-revoked") {
    return {
      error: "Unauthorized: Firebase authentication token has been revoked",
      status: 401,
      code: "auth/id-token-revoked",
      reason: "Token revoked",
    };
  }

  // 2. Cryptographic public-cert fallback strictly enforcing the same trusted server allowlist
  const directResult = await verifyFirebaseTokenDirectlyDetailed(idToken, trustedProjects);
  if (directResult.ok) {
    return {
      uid: directResult.identity.uid,
      email: directResult.identity.email,
      aud: directResult.identity.aud,
    };
  }

  if (directResult.reason === "service_unavailable") {
    return {
      error: "Service unavailable: Authentication verification service temporarily unavailable",
      status: 503,
      code: "auth/service-unavailable",
      reason: "Firebase Admin SDK and Google public certificates unavailable",
    };
  }

  return {
    error: "Unauthorized: Invalid or expired Firebase authentication token",
    status: 401,
    code: lastAuthError?.code || "auth/invalid-id-token",
    reason: lastAuthError?.message || "Token verification rejected",
  };
}

function hashRateBucketKey(prefix: string, rawSubject: string): string {
  const digest = crypto.createHash("sha256").update(`${prefix}:${rawSubject}`, "utf8").digest("hex");
  return `${prefix}:${digest}`;
}

function isActiveRateLimitBucket(
  record: ApiKeyRateLimitRecord | undefined,
  now: number
): record is ApiKeyRateLimitRecord {
  if (!record) return false;
  if (record.resetTime instanceof Date && record.resetTime.getTime() <= now) {
    return false;
  }
  return true;
}

function applyRateLimitHeaders(
  res: express.Response,
  limit: number,
  record: ApiKeyRateLimitRecord,
  now: number,
  exceeded: boolean
): void {
  const remaining = Math.max(0, limit - record.totalHits);
  res.setHeader("RateLimit-Limit", String(limit));
  res.setHeader("RateLimit-Remaining", String(remaining));
  if (record.resetTime instanceof Date && Number.isFinite(record.resetTime.getTime())) {
    const resetSeconds = Math.max(1, Math.ceil((record.resetTime.getTime() - now) / 1000));
    res.setHeader("RateLimit-Reset", String(resetSeconds));
    if (exceeded) {
      res.setHeader("Retry-After", String(resetSeconds));
    }
  }
}

export interface CreateGeminiSecurityMiddlewareOptions {
  verifyIdToken?: (token: string) => Promise<{ uid: string; email?: string } | null>;
  getPublicCerts?: () => Promise<Record<string, string>>;
  rateLimitOptions?: GeminiRateLimitOptions;
}

/**
 * Creates the defense-in-depth middleware chain protecting `POST /api/gemini` and `POST /gemini`:
 * 1. Express `trust proxy` configuration check (prevents X-Forwarded-For spoofing).
 * 2. IP-scoped failed-authentication brute-force lockout (`429 auth/rate-limited`).
 * 3. Fail-closed Firebase ID Token cryptographic authentication (`401` / `503`).
 * 4. Dual-layer authenticated rate limiting:
 *    - Per-verified-UID quota (`60 / 15 min` default) — immune to IP rotation.
 *    - Per-client-IP ceiling (`120 / 15 min` default) — blocks multi-account IP abuse.
 *
 * NOTE: Unless `rateLimitOptions.rateLimitStore` is injected with a shared store
 * (e.g., Redis/KV/Firestore adapter), counters fall back to process-local memory
 * (`localOnly: true`), which applies per server instance.
 */
export function createGeminiSecurityMiddleware(
  options: CreateGeminiSecurityMiddlewareOptions = {}
): express.RequestHandler[] {
  const rl = options.rateLimitOptions || {};
  const nowMs = rl.nowMs || (() => Date.now());
  const windowMs = rl.windowMs ?? DEFAULT_GEMINI_RATE_LIMITS.WINDOW_MS;
  const maxPerUser = rl.maxPerUser ?? DEFAULT_GEMINI_RATE_LIMITS.MAX_PER_USER;
  const maxPerIp = rl.maxPerIp ?? DEFAULT_GEMINI_RATE_LIMITS.MAX_PER_IP;
  const failedAuthWindowMs = rl.failedAuthWindowMs ?? DEFAULT_GEMINI_RATE_LIMITS.FAILED_AUTH_WINDOW_MS;
  const failedAuthMaxPerIp = rl.failedAuthMaxPerIp ?? DEFAULT_GEMINI_RATE_LIMITS.FAILED_AUTH_MAX_PER_IP;
  const rejectPermissiveTrustProxy = rl.rejectPermissiveTrustProxy ?? true;

  const mainStore: ApiKeyRateLimitStore = rl.rateLimitStore || createInMemoryApiKeyRateLimitStore({ nowMs });
  const failedAuthStore: ApiKeyRateLimitStore =
    rl.failedAuthRateLimitStore || createInMemoryApiKeyRateLimitStore({ nowMs });

  let trustProxyNoticeSent = false;

  const authenticateAndRateLimit: express.RequestHandler = async (req, res, next) => {
    const now = nowMs();

    // Layer 1: Validate Express trust proxy setting
    const trustCheck = validateExpressTrustProxy(req);
    if (!trustCheck.valid) {
      if (!trustProxyNoticeSent) {
        trustProxyNoticeSent = true;
        rl.onTrustProxyWarning?.(trustCheck);
      }
      if (rejectPermissiveTrustProxy) {
        return res.status(500).json({
          error: "Server configuration error: insecure Express trust proxy setting",
          code: "auth/invalid-trust-proxy-config",
        });
      }
    } else if (trustCheck.warning && !trustProxyNoticeSent) {
      trustProxyNoticeSent = true;
      rl.onTrustProxyWarning?.(trustCheck);
    }

    const clientIp = trustCheck.clientIp || req.ip || "unknown";
    const failedIpBucket = hashRateBucketKey("gemini_failed_ip_v1", clientIp);

    // Layer 2: Short-circuit IP brute-force lockout before expensive crypto / verifier calls
    if (typeof failedAuthStore.get === "function") {
      const existingFailed = await failedAuthStore.get(failedIpBucket);
      if (isActiveRateLimitBucket(existingFailed, now) && existingFailed.totalHits >= failedAuthMaxPerIp) {
        applyRateLimitHeaders(res, failedAuthMaxPerIp, existingFailed, now, true);
        return res.status(429).json({
          error: "Too many failed authentication attempts. Please retry later.",
          code: "auth/rate-limited",
          isQuotaError: true,
        });
      }
    }

    const recordFailedAttempt = async (
      status: number,
      error: string,
      code: string
    ) => {
      if (status === 401) {
        const failRecord = await failedAuthStore.increment(failedIpBucket, failedAuthWindowMs);
        const exceeded = failRecord.totalHits > failedAuthMaxPerIp;
        applyRateLimitHeaders(res, failedAuthMaxPerIp, failRecord, now, exceeded);
        if (exceeded) {
          return res.status(429).json({
            error: "Too many failed authentication attempts. Please retry later.",
            code: "auth/rate-limited",
            isQuotaError: true,
          });
        }
      }
      return res.status(status).json({ error, code });
    };

    // Layer 3: Strict Fail-Closed Firebase ID Token Verification
    const token = extractBearerToken(req);
    if (!token) {
      return recordFailedAttempt(
        401,
        "Unauthorized: Authentication required for AI endpoints",
        "auth/missing-id-token"
      );
    }

    const authResult = await verifyBearerTokenFromRequest(
      req,
      options.verifyIdToken,
      options.getPublicCerts
    );

    if (!authResult.uid) {
      return recordFailedAttempt(
        authResult.status || 401,
        authResult.error || "Unauthorized: Invalid or expired Firebase authentication token",
        authResult.code || "auth/invalid-id-token"
      );
    }

    const verifiedUid = authResult.uid;

    // Bind trusted identity exclusively from verified token (never request body/headers)
    (req as any).apiAuth = {
      authType: "firebase",
      uid: verifiedUid,
      email: authResult.email,
      aud: authResult.aud,
    } satisfies RequestAuthContext;

    // Layer 4: Dual-Layer Rate Limiting (Per-Verified-UID + Per-Client-IP)
    const userBucket = hashRateBucketKey("gemini_uid_v1", verifiedUid);
    const ipBucket = hashRateBucketKey("gemini_ip_v1", clientIp);

    // Check IP bucket before incrementing UID bucket so IP floods don't poison shared metrics
    if (typeof mainStore.get === "function") {
      const existingIp = await mainStore.get(ipBucket);
      if (isActiveRateLimitBucket(existingIp, now) && existingIp.totalHits >= maxPerIp) {
        applyRateLimitHeaders(res, maxPerIp, existingIp, now, true);
        return res.status(429).json({
          isQuotaError: true,
          code: "gemini/rate-limited",
          error: "Too many AI requests from this IP. Please try again shortly.",
          messageEn: "Too many AI requests from this IP. Please try again shortly.",
          messageKa: "ამ IP მისამართიდან ზედმეტად ბევრი AI მოთხოვნა დაფიქსირდა. გთხოვთ სცადოთ მოგვიანებით.",
        });
      }
    }

    const userRecord = await mainStore.increment(userBucket, windowMs);
    if (userRecord.totalHits > maxPerUser) {
      applyRateLimitHeaders(res, maxPerUser, userRecord, now, true);
      return res.status(429).json({
        isQuotaError: true,
        code: "gemini/rate-limited",
        error: "AI request quota exceeded for this account. Please wait before trying again.",
        messageEn: "AI request quota exceeded for this account. Please wait before trying again.",
        messageKa: "თქვენი ანგარიშის AI მოთხოვნების ლიმიტი ამოიწურა. გთხოვთ დაელოდოთ და სცადოთ თავიდან.",
      });
    }

    const ipRecord = await mainStore.increment(ipBucket, windowMs);
    if (ipRecord.totalHits > maxPerIp) {
      applyRateLimitHeaders(res, maxPerIp, ipRecord, now, true);
      return res.status(429).json({
        isQuotaError: true,
        code: "gemini/rate-limited",
        error: "Too many AI requests from this IP. Please try again shortly.",
        messageEn: "Too many AI requests from this IP. Please try again shortly.",
        messageKa: "ამ IP მისამართიდან ზედმეტად ბევრი AI მოთხოვნა დაფიქსირდა. გთხოვთ სცადოთ მოგვიანებით.",
      });
    }

    applyRateLimitHeaders(res, maxPerUser, userRecord, now, false);
    return next();
  };

  return [authenticateAndRateLimit];
}
