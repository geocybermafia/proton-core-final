import dotenv from "dotenv";
dotenv.config();

import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import crypto from "crypto";
import { 
  chatWithPersona, 
  generateNewPersona, 
  summarizeConversation, 
  analyzeWorkflow, 
  generatePersonaAvatar, 
  generateOrEditImage, 
  generateSpeech, 
  architectTask,
  translateText,
  generateTechSpec,
  breakdownTask,
  generateStrategicObjective,
  expandObjectiveAnalysis,
  detectClipIssues,
  analyzeExpiryDate,
  GeminiServiceError
} from "./lib/gemini-server.js";
import { GEMINI_LIMITS, validateAnalyzeExpiryRequest, validateGeminiRequest } from "./lib/geminiValidation.js";
import {
  AnalyticsConfigError,
  MarketAnalyticsService,
  isAdminCredentialsError,
  getAdminFirestoreInstance
} from "./lib/analyticsServer.js";
import {
  fetchListingPreviewData,
  loadBaseHtml,
  injectListingMetaToHtml
} from "./lib/marketListingMeta.js";
import { inferListingType, normalizeExplicitListingType } from "./lib/listingClassification.js";
import { MAX_LISTING_PHOTOS, resolveListingPrimaryAndGalleryImages } from "./lib/listingPhotos.js";
import { validateAndNormalizeListingPrice } from "./lib/listingPricing.js";
import { resolveCanonicalOrigin, resolveLegacyPublicRedirect } from "./lib/seo.js";
import {
  normalizePublicHandle,
  resolveLocalizedPublicBio,
  validatePublicHandle,
} from "./lib/publicProfile.js";
import firebaseAppletConfig from "../firebase-applet-config.json";
import {
  classifyBearerToken,
  createApiKeyAuthMiddleware,
  verifyProtonApiKeyToken,
  type CreateApiKeyAuthMiddlewareOptions
} from "./lib/apiKeyAuth.js";
import {
  API_ROUTE_SECURITY_POLICY,
  createGeminiSecurityMiddleware,
  getTrustedFirebaseProjectIds,
  resetGooglePublicCertsCacheForTests,
  verifyBearerTokenFromRequest,
  verifyFirebaseTokenDirectly,
  DEFAULT_STORAGE_WRITE_RATE_LIMITS,
  type GeminiRateLimitOptions,
} from "./lib/apiSecurity.js";

export {
  createApiKeyAuthMiddleware,
  verifyProtonApiKeyToken,
  classifyBearerToken,
  getTrustedFirebaseProjectIds,
  verifyFirebaseTokenDirectly,
  verifyBearerTokenFromRequest,
  createGeminiSecurityMiddleware,
  API_ROUTE_SECURITY_POLICY,
  resetGooglePublicCertsCacheForTests,
};

/**
 * Detects real image MIME type from binary magic bytes (JPEG, PNG, WebP).
 * Prevents MIME-spoofing attacks where non-image files are labelled as images.
 */
export function detectImageMimeType(buffer: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (!buffer || buffer.length < 12) return null;
  // JPEG magic bytes: FF D8 FF
  if (buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
    return 'image/jpeg';
  }
  // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47 &&
    buffer[4] === 0x0D && buffer[5] === 0x0A && buffer[6] === 0x1A && buffer[7] === 0x0A
  ) {
    return 'image/png';
  }
  // WebP magic bytes: RIFF (bytes 0-3: 52 49 46 46) and WEBP (bytes 8-11: 57 45 42 50)
  if (
    buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
    buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export interface CreateApiAppOptions {
  analyticsService?: MarketAnalyticsService;
  verifyIdToken?: (token: string) => Promise<{ uid: string; email?: string } | null>;
  getPublicCerts?: () => Promise<Record<string, string>>;
  getAdminFirestore?: () => Promise<any>;
  geminiRateLimitOptions?: GeminiRateLimitOptions;
}

export function createApiApp(options?: CreateApiAppOptions): express.Express {
  const app = express();
  const analyticsService = options?.analyticsService || new MarketAnalyticsService();
  const resolveFirestore = options?.getAdminFirestore || getAdminFirestoreInstance;

  // Reusable API-key auth middleware factory for future external integration endpoints.
  // Existing interactive routes continue to enforce Firebase ID token authentication exclusively.
  app.locals.createApiKeyAuth = (
    overrideOptions?: Partial<Omit<CreateApiKeyAuthMiddlewareOptions, 'getFirestore'>>
  ) =>
    createApiKeyAuthMiddleware({
      getFirestore: resolveFirestore,
      ...overrideOptions,
    });

  // Set trust proxy to trust the proxy headers in front of Cloud Run and Vercel Edge
  app.set("trust proxy", 1);

  // 1. Industry-standard Security Headers via Helmet
  // Note: xFrameOptions and originAgentCluster are disabled to permit embedding in Google AI Studio iframes & mobile webviews
  app.use(helmet({
    contentSecurityPolicy: false, 
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: false,
    crossOriginResourcePolicy: false,
    xFrameOptions: false,
    originAgentCluster: false,
  }));

  // 2. Storage Write Rate Limiter (protects Supabase upload/delete endpoints)
  const storageWriteLimiter = rateLimit({
    windowMs: DEFAULT_STORAGE_WRITE_RATE_LIMITS.WINDOW_MS,
    max: DEFAULT_STORAGE_WRITE_RATE_LIMITS.MAX_PER_IP,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: "Too many storage write requests from this IP. Please try again later.",
        code: "storage/rate-limited",
      });
    },
  });

  // Enforce tighter 2 MB JSON ceiling on Gemini proxy routes before general 10 MB upload parser
  app.use(["/api/gemini", "/gemini"], express.json({ limit: '2mb' }));

  // Accept up to 10 MB payload for base64 image uploads (max 5 MB binary file)
  app.use(express.json({ limit: '10mb' }));

  // 3. Server-side 301 Permanent Redirects for legacy public routes (/market -> /market-hub, /reels -> /clips)
  // Registered directly on `app` before `apiRouter` so `/api/market/*` endpoints are never intercepted.
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return next();
    }
    const target = resolveLegacyPublicRedirect(req.originalUrl || req.url || req.path);
    if (target) {
      return res.redirect(301, target);
    }
    return next();
  });

  // Middleware to disable caching for all API routes & ensure dynamic rendering
  const cacheControlMiddleware: express.RequestHandler = (req, res, next) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    next();
  };

  // Create API router that defines the API endpoints
  const apiRouter = express.Router();
  apiRouter.use(cacheControlMiddleware);

  // Defense-in-depth Gemini security layer:
  // trust proxy validation + failed-auth IP lockout + fail-closed Firebase ID Token auth + dual UID/IP rate limiting
  const geminiSecurityMiddleware = createGeminiSecurityMiddleware({
    verifyIdToken: options?.verifyIdToken,
    getPublicCerts: options?.getPublicCerts,
    rateLimitOptions: options?.geminiRateLimitOptions,
  });
  apiRouter.use("/gemini", ...geminiSecurityMiddleware);

  // Health route - reports status and runtime platform without exposing secret configuration indicators
  const healthHandler: express.RequestHandler = (req, res) => {
    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      environment: {
        platform: process.env.VERCEL ? "vercel" : "server"
      }
    });
  };

  apiRouter.get("/health", healthHandler);

  // Secure Server-side Market Hub Listing Image Upload
  const uploadHandler: express.RequestHandler = async (req, res) => {
    // 1. Authenticate user via centralized PROTON Firebase ID Token verifier
    const authResult = await authenticateFirebaseUser(req);
    if ('error' in authResult) {
      return res.status(authResult.statusCode).json({
        error: authResult.error,
        reason: authResult.reason,
        code: authResult.code
      });
    }

    const verifiedUid = authResult.uid;
    if (!verifiedUid) {
      return res.status(401).json({ error: "Unauthorized: User UID not found in verified token" });
    }

    // 2. Validate payload and image format
    const { image, productId } = req.body || {};
    if (!image || typeof image !== 'string') {
      return res.status(400).json({ error: "Bad Request: Image data is required" });
    }

    const matches = image.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
    if (!matches) {
      return res.status(400).json({ error: "Bad Request: Invalid image format. Must be a valid Base64 data URI." });
    }

    const mimeType = matches[1].toLowerCase();
    const base64Data = matches[2];

    const ALLOWED_MIME_TYPES: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    };

    if (!ALLOWED_MIME_TYPES[mimeType]) {
      return res.status(400).json({ 
        error: `Bad Request: Unsupported image format (${mimeType}). Allowed formats are JPEG, PNG, and WebP.` 
      });
    }

    const buffer = Buffer.from(base64Data, 'base64');

    // 5 MB max file size limit
    const MAX_FILE_SIZE = 5 * 1024 * 1024;
    if (buffer.length > MAX_FILE_SIZE) {
      return res.status(400).json({ 
        error: `Bad Request: Image exceeds 5 MB limit. Received size: ${(buffer.length / (1024 * 1024)).toFixed(2)} MB.` 
      });
    }

    // Binary magic-bytes validation to prevent MIME-spoofing
    const detectedMimeType = detectImageMimeType(buffer);
    if (!detectedMimeType) {
      return res.status(400).json({ 
        error: "Bad Request: Invalid image content. Magic bytes do not match an allowed image type (JPEG, PNG, WebP).",
        code: "storage/invalid-magic-bytes"
      });
    }

    const ext = detectedMimeType === 'image/jpeg' ? 'jpg' : detectedMimeType === 'image/png' ? 'png' : 'webp';

    // 3. Supabase client with server-only service role key
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://ntndwrpruyrttlpjptzf.supabase.co';
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

    // 4. Generate safe unique path strictly under verified user's folder
    const timestamp = Date.now();
    const randomSuffix = crypto.randomUUID().replace(/-/g, '').substring(0, 10);
    const cleanProdId = typeof productId === 'string'
      ? productId.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 32)
      : 'prod';
    const storagePath = `${verifiedUid}/${cleanProdId}_${timestamp}_${randomSuffix}.${ext}`;

    if (!serviceRoleKey) {
      console.error("[StorageServer] Upload aborted: SUPABASE_SERVICE_ROLE_KEY is not configured in server environment.");
      return res.status(503).json({ 
        error: "Server storage configuration incomplete: SUPABASE_SERVICE_ROLE_KEY is required on the server.",
        code: "storage/configuration-missing"
      });
    }

    const { createClient } = await import("@supabase/supabase-js");
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });

    try {
      const { data, error: uploadErr } = await supabaseAdmin.storage
        .from('listings')
        .upload(storagePath, buffer, {
          contentType: detectedMimeType,
          upsert: true,
        });

      if (uploadErr) {
        console.error("[StorageServer] Supabase storage upload failed:", uploadErr.message);
        return res.status(502).json({ 
          error: `Storage service error: ${uploadErr.message}`,
          code: "storage/upload-failed"
        });
      }

      const { data: publicUrlData } = supabaseAdmin.storage
        .from('listings')
        .getPublicUrl(storagePath);

      return res.status(200).json({
        success: true,
        publicUrl: publicUrlData.publicUrl,
        path: storagePath,
      });
    } catch (err: any) {
      console.error("[StorageServer] Unexpected error during upload:", err);
      return res.status(500).json({ error: "Internal server error during image storage" });
    }
  };

  // Secure Server-side Profile Avatar Upload (Supabase Storage under avatars/${uid}/...)
  const uploadAvatarHandler: express.RequestHandler = async (req, res) => {
    const authResult = await authenticateFirebaseUser(req);
    if ('error' in authResult) {
      return res.status(authResult.statusCode).json({
        error: authResult.error,
        reason: authResult.reason,
        code: authResult.code
      });
    }

    const verifiedUid = authResult.uid;
    if (!verifiedUid) {
      return res.status(401).json({ error: "Unauthorized: User UID not found in verified token" });
    }

    const rawImage = req.body?.image ?? req.body?.avatar;
    if (!rawImage || typeof rawImage !== 'string') {
      return res.status(400).json({ error: "Bad Request: Image data is required" });
    }

    const matches = rawImage.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
    if (!matches) {
      return res.status(400).json({ error: "Bad Request: Invalid image format. Must be a valid Base64 data URI." });
    }

    const mimeType = matches[1].toLowerCase();
    const base64Data = matches[2];

    const ALLOWED_MIME_TYPES: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    };

    if (!ALLOWED_MIME_TYPES[mimeType]) {
      return res.status(400).json({
        error: `Bad Request: Unsupported image format (${mimeType}). Allowed formats are JPEG, PNG, and WebP.`
      });
    }

    const buffer = Buffer.from(base64Data, 'base64');

    const MAX_FILE_SIZE = 5 * 1024 * 1024;
    if (buffer.length > MAX_FILE_SIZE) {
      return res.status(400).json({
        error: `Bad Request: Image exceeds 5 MB limit. Received size: ${(buffer.length / (1024 * 1024)).toFixed(2)} MB.`
      });
    }

    const detectedMimeType = detectImageMimeType(buffer);
    if (!detectedMimeType) {
      return res.status(400).json({
        error: "Bad Request: Invalid image content. Magic bytes do not match an allowed image type (JPEG, PNG, WebP).",
        code: "storage/invalid-magic-bytes"
      });
    }

    const ext = detectedMimeType === 'image/jpeg' ? 'jpg' : detectedMimeType === 'image/png' ? 'png' : 'webp';

    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://ntndwrpruyrttlpjptzf.supabase.co';
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

    const safeUid = verifiedUid.replace(/[^a-zA-Z0-9_-]/g, '_');
    if (!safeUid) {
      return res.status(400).json({ error: "Bad Request: Invalid authenticated user ID" });
    }

    const timestamp = Date.now();
    const randomSuffix = crypto.randomUUID().replace(/-/g, '').substring(0, 10);
    const storagePath = `avatars/${safeUid}/avatar_${timestamp}_${randomSuffix}.${ext}`;

    if (!serviceRoleKey) {
      console.error("[StorageServer] Avatar upload aborted: SUPABASE_SERVICE_ROLE_KEY is not configured in server environment.");
      return res.status(503).json({
        error: "Server storage configuration incomplete: SUPABASE_SERVICE_ROLE_KEY is required on the server.",
        code: "storage/configuration-missing"
      });
    }

    const { createClient } = await import("@supabase/supabase-js");
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });

    try {
      const { error: uploadErr } = await supabaseAdmin.storage
        .from('listings')
        .upload(storagePath, buffer, {
          contentType: detectedMimeType,
          upsert: true,
        });

      if (uploadErr) {
        console.error("[StorageServer] Supabase avatar upload failed:", uploadErr.message);
        return res.status(502).json({
          error: `Storage service error: ${uploadErr.message}`,
          code: "storage/upload-failed"
        });
      }

      const { data: publicUrlData } = supabaseAdmin.storage
        .from('listings')
        .getPublicUrl(storagePath);

      return res.status(200).json({
        success: true,
        url: publicUrlData.publicUrl,
        publicUrl: publicUrlData.publicUrl,
        path: storagePath,
      });
    } catch (err: any) {
      console.error("[StorageServer] Unexpected error during avatar upload:", err);
      return res.status(500).json({ error: "Internal server error during avatar storage" });
    }
  };

  // Proxy / file retrieval endpoint from Supabase Storage with directory traversal protection
  apiRouter.get("/storage/file/:uid/:filename", async (req, res) => {
    const { uid, filename } = req.params;
    const uidRegex = /^[a-zA-Z0-9_-]{1,128}$/;
    const filenameRegex = /^[a-zA-Z0-9_.-]{1,128}$/;

    if (!uid || !filename || !uidRegex.test(uid) || !filenameRegex.test(filename) || uid.includes('..') || filename.includes('..')) {
      return res.status(400).json({ error: "Bad Request: Invalid path parameters", code: "storage/invalid-path" });
    }

    const storagePath = `${uid}/${filename}`;
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://ntndwrpruyrttlpjptzf.supabase.co';
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

    try {
      if (serviceRoleKey) {
        const { createClient } = await import("@supabase/supabase-js");
        const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false }
        });
        const { data, error } = await supabaseAdmin.storage.from('listings').download(storagePath);
        if (error || !data) {
          return res.status(404).json({ error: "Not Found: Image not found in storage", code: "storage/object-not-found" });
        }
        const arrayBuffer = await data.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const mimeType = detectImageMimeType(buffer) || (data.type || 'application/octet-stream');
        res.setHeader("Content-Type", mimeType);
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        return res.send(buffer);
      } else {
        // Direct public fetch from Supabase Storage
        const publicFetchUrl = `${supabaseUrl}/storage/v1/object/public/listings/${storagePath}`;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);
        let supRes: Response;
        try {
          supRes = await fetch(publicFetchUrl, { signal: controller.signal });
        } finally {
          clearTimeout(timeoutId);
        }

        if (!supRes.ok) {
          let isNotFound = supRes.status === 404;
          try {
            const errJson = await supRes.json();
            if (
              errJson.statusCode === "404" ||
              errJson.statusCode === 404 ||
              errJson.error === "not_found" ||
              errJson.code === "NoSuchKey" ||
              (typeof errJson.message === 'string' && errJson.message.toLowerCase().includes("not found"))
            ) {
              isNotFound = true;
            }
          } catch {}

          return res.status(isNotFound ? 404 : 503).json({
            error: isNotFound ? "Not Found: Image not found in storage" : "Storage service unavailable",
            code: isNotFound ? "storage/object-not-found" : "storage/service-unavailable"
          });
        }

        const arrayBuffer = await supRes.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const mimeType = detectImageMimeType(buffer) || (supRes.headers.get("content-type") || 'application/octet-stream');
        res.setHeader("Content-Type", mimeType);
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        return res.send(buffer);
      }
    } catch (err: any) {
      console.warn(`[StorageServer] File retrieval notice for ${storagePath}:`, err?.message);
      return res.status(404).json({ error: "Not Found: Image not found in storage", code: "storage/object-not-found" });
    }
  });

  // Secure server-side listing image deletion endpoint enforcing token authentication and strict user ownership
  const deleteHandler: express.RequestHandler = async (req, res) => {
    const authResult = await authenticateFirebaseUser(req);
    if ('error' in authResult) {
      return res.status(authResult.statusCode).json({
        error: authResult.error,
        reason: authResult.reason,
        code: authResult.code
      });
    }

    const verifiedUid = authResult.uid;
    const { path, url } = req.body || {};
    const target = path || url;

    if (!target || typeof target !== 'string') {
      return res.status(400).json({ error: "Bad Request: 'path' or 'url' is required" });
    }

    // Normalize target path
    let normalizedPath = target.trim();
    if (normalizedPath.startsWith("http://") || normalizedPath.startsWith("https://")) {
      try {
        const parsed = new URL(normalizedPath);
        const match = parsed.pathname.match(/\/storage\/(?:v1\/object\/(?:public\/)?)?listings\/(.+)$/);
        if (match) {
          normalizedPath = decodeURIComponent(match[1]);
        } else {
          const fileMatch = parsed.pathname.match(/\/api\/storage\/file\/(.+)$/);
          if (fileMatch) {
            normalizedPath = decodeURIComponent(fileMatch[1]);
          } else {
            return res.status(400).json({ error: "Bad Request: Unrecognized listing storage URL" });
          }
        }
      } catch {
        return res.status(400).json({ error: "Bad Request: Malformed URL" });
      }
    }

    normalizedPath = normalizedPath.replace(/^\/+/, '');
    if (normalizedPath.startsWith("listings/")) {
      normalizedPath = normalizedPath.substring("listings/".length);
    }
    normalizedPath = normalizedPath.split('?')[0].split('#')[0];

    if (normalizedPath.includes('\\') || /%2e|%2f|%5c/i.test(normalizedPath)) {
      return res.status(400).json({ error: "Bad Request: Path traversal or invalid path encoding" });
    }

    const segments = normalizedPath.split('/');
    if (segments.length < 2 || segments.some(s => s === '..' || s === '.' || s === '')) {
      return res.status(400).json({ error: "Bad Request: Path traversal or invalid path segments" });
    }

    // Strict ownership isolation: users can ONLY delete images within their own verifiedUid folder
    if (!normalizedPath.startsWith(`${verifiedUid}/`)) {
      return res.status(403).json({
        error: "Forbidden: You are not authorized to delete images belonging to other users",
        code: "storage/ownership-mismatch"
      });
    }

    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://ntndwrpruyrttlpjptzf.supabase.co';
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

    if (!serviceRoleKey) {
      return res.status(503).json({
        error: "Server storage configuration incomplete: SUPABASE_SERVICE_ROLE_KEY is required on the server.",
        code: "storage/configuration-missing"
      });
    }

    try {
      const { createClient } = await import("@supabase/supabase-js");
      const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });

      const { data, error: delErr } = await supabaseAdmin.storage
        .from('listings')
        .remove([normalizedPath]);

      if (delErr) {
        console.warn(`[StorageServer] Supabase deletion notice for ${normalizedPath}:`, delErr.message);
        return res.status(502).json({
          error: `Storage service error: ${delErr.message}`,
          code: "storage/deletion-failed"
        });
      }

      return res.status(200).json({
        success: true,
        deletedPath: normalizedPath,
      });
    } catch (err: any) {
      console.error("[StorageServer] Unexpected error during deletion:", err);
      return res.status(500).json({ error: "Internal server error during image deletion" });
    }
  };

  apiRouter.post("/storage/upload-listing-image", storageWriteLimiter, uploadHandler);
  apiRouter.post("/storage/upload-avatar", storageWriteLimiter, uploadAvatarHandler);
  apiRouter.post("/storage/delete-listing-image", storageWriteLimiter, deleteHandler);
  apiRouter.delete("/storage/file/:uid/:filename", storageWriteLimiter, (req, res, next) => {
    req.body = { path: `${req.params.uid}/${req.params.filename}` };
    return deleteHandler(req, res, next);
  });

  // Reusable centralized Firebase Authentication helper for Storage endpoints
  const authenticateFirebaseUser = async (req: express.Request): Promise<{ uid: string; email?: string } | { error: string; statusCode: number; code?: string; reason?: string }> => {
    const authRes = await verifyBearerTokenFromRequest(
      req,
      options?.verifyIdToken,
      options?.getPublicCerts
    );
    if (!authRes.uid) {
      return {
        error: authRes.error || "Unauthorized: Invalid or expired Firebase authentication token",
        statusCode: authRes.status || 401,
        code: authRes.code,
        reason: authRes.reason,
      };
    }
    return { uid: authRes.uid, email: authRes.email };
  };

  // Secure Server-side Clips Video Signed Upload URL Generator
  const createClipUploadUrlHandler: express.RequestHandler = async (req, res) => {
    // 1. Authenticate user strictly via Firebase ID Token
    const authResult = await authenticateFirebaseUser(req);
    if ('error' in authResult) {
      return res.status(authResult.statusCode).json({
        error: authResult.error,
        reason: authResult.reason,
        code: authResult.code
      });
    }

    const verifiedUid = authResult.uid;
    if (!verifiedUid) {
      return res.status(401).json({ error: "Unauthorized: User UID not found in verified token" });
    }

    // 2. Validate requested file extension (mp4, mov, webm)
    const { fileExt, extension, mimeType, filename } = req.body || {};
    let ext = 'mp4';
    const candidateExt = (fileExt || extension || (filename ? String(filename).split('.').pop() : ''))?.toLowerCase().replace(/^\./, '').trim();

    if (candidateExt === 'mov' || candidateExt === 'quicktime') {
      ext = 'mov';
    } else if (candidateExt === 'webm') {
      ext = 'webm';
    } else if (candidateExt === 'mp4') {
      ext = 'mp4';
    } else if (typeof mimeType === 'string') {
      const mt = mimeType.toLowerCase();
      if (mt.includes('webm')) ext = 'webm';
      else if (mt.includes('quicktime') || mt.includes('mov')) ext = 'mov';
      else if (mt.includes('mp4')) ext = 'mp4';
      else {
        return res.status(400).json({
          error: "Bad Request: Unsupported video format. Allowed formats are mp4, mov, webm.",
          code: "storage/unsupported-video-format"
        });
      }
    } else if (candidateExt && !['mp4', 'mov', 'webm'].includes(candidateExt)) {
      return res.status(400).json({
        error: `Bad Request: Unsupported video extension (.${candidateExt}). Allowed formats are mp4, mov, webm.`,
        code: "storage/unsupported-video-format"
      });
    }

    // 3. Generate safe unique Storage path strictly on server under verified user's UID folder
    const timestamp = Date.now();
    const uniqueSuffix = crypto.randomUUID().replace(/-/g, '').substring(0, 8);
    const storagePath = `${verifiedUid}/clip_${timestamp}_${uniqueSuffix}.${ext}`;

    // 4. Verify Supabase Service Role Key configuration
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://ntndwrpruyrttlpjptzf.supabase.co';
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

    if (!serviceRoleKey) {
      console.error("[StorageServer] Signed upload URL aborted: SUPABASE_SERVICE_ROLE_KEY is not configured in server environment.");
      return res.status(503).json({
        error: "Server storage configuration incomplete: SUPABASE_SERVICE_ROLE_KEY is required on the server.",
        code: "storage/configuration-missing"
      });
    }

    try {
      const { createClient } = await import("@supabase/supabase-js");
      const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });

      // 5. Generate signed upload URL on 'clips' bucket using official Supabase Storage SDK
      const { data, error: signError } = await supabaseAdmin.storage
        .from('clips')
        .createSignedUploadUrl(storagePath);

      if (signError || !data?.signedUrl) {
        console.error("[StorageServer] Failed to create signed upload URL:", signError?.message);
        return res.status(502).json({
          error: "Storage service error: Failed to create signed upload URL",
          code: "storage/signed-url-failed"
        });
      }

      // 6. Generate public URL for playback
      const { data: publicData } = supabaseAdmin.storage
        .from('clips')
        .getPublicUrl(storagePath);

      return res.status(200).json({
        success: true,
        signedUrl: data.signedUrl,
        token: data.token,
        path: storagePath,
        publicUrl: publicData.publicUrl
      });
    } catch (err: any) {
      console.error("[StorageServer] Unexpected error generating signed upload URL:", err);
      return res.status(500).json({ error: "Internal server error during upload URL generation" });
    }
  };

  // Secure Server-side Clips Video Deletion Endpoint
  const deleteClipVideoHandler: express.RequestHandler = async (req, res) => {
    // 1. Authenticate user strictly via Firebase ID Token
    const authResult = await authenticateFirebaseUser(req);
    if ('error' in authResult) {
      return res.status(authResult.statusCode).json({
        error: authResult.error,
        reason: authResult.reason,
        code: authResult.code
      });
    }

    const verifiedUid = authResult.uid;
    if (!verifiedUid) {
      return res.status(401).json({ error: "Unauthorized: User UID not found in verified token" });
    }

    // 2. Validate target path or URL
    const { path, url } = req.body || {};
    const target = path || url;

    if (!target || typeof target !== 'string') {
      return res.status(400).json({ error: "Bad Request: 'path' or 'url' is required" });
    }

    // Normalize path (handle full URL or relative path)
    let normalizedPath = target.trim();
    if (normalizedPath.startsWith("http://") || normalizedPath.startsWith("https://")) {
      try {
        const parsed = new URL(normalizedPath);
        const match = parsed.pathname.match(/\/storage\/(?:v1\/object\/(?:public\/)?)?clips\/(.+)$/);
        if (match) {
          normalizedPath = decodeURIComponent(match[1]);
        }
      } catch {
        return res.status(400).json({ error: "Bad Request: Malformed URL" });
      }
    }

    normalizedPath = normalizedPath.replace(/^\/+/, '');
    if (normalizedPath.startsWith("clips/")) {
      normalizedPath = normalizedPath.substring("clips/".length);
    }
    normalizedPath = normalizedPath.split('?')[0].split('#')[0];

    // 3. Strict path structure: exactly {folder}/{filename} (no subfolders, no traversal)
    const segments = normalizedPath.split('/');
    if (segments.length !== 2 || segments.some(s => s === '..' || s === '.' || !s.trim())) {
      return res.status(400).json({
        error: "Bad Request: Path traversal or invalid path format. Expected format: '{userId}/{filename}'",
        code: "storage/invalid-path"
      });
    }

    const [folderUid, filename] = segments;

    // 4. Strict user ownership check: folder must match verified UID
    if (folderUid !== verifiedUid) {
      return res.status(403).json({
        error: "Forbidden: You are not authorized to delete clips belonging to other users",
        code: "storage/ownership-mismatch"
      });
    }

    if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(filename)) {
      return res.status(400).json({
        error: "Bad Request: Invalid filename in path",
        code: "storage/invalid-filename"
      });
    }

    // 5. Verify Supabase Service Role Key configuration
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://ntndwrpruyrttlpjptzf.supabase.co';
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

    if (!serviceRoleKey) {
      return res.status(503).json({
        error: "Server storage configuration incomplete: SUPABASE_SERVICE_ROLE_KEY is required on the server.",
        code: "storage/configuration-missing"
      });
    }

    try {
      const { createClient } = await import("@supabase/supabase-js");
      const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });

      // 6. Delete file strictly from 'clips' bucket
      const { data, error: delErr } = await supabaseAdmin.storage
        .from('clips')
        .remove([normalizedPath]);

      if (delErr) {
        console.warn(`[StorageServer] Supabase clip deletion notice for ${normalizedPath}:`, delErr.message);
        return res.status(502).json({
          error: "Storage service error: Failed to delete clip",
          code: "storage/deletion-failed"
        });
      }

      return res.status(200).json({
        success: true,
        deletedPath: normalizedPath
      });
    } catch (err: any) {
      console.error("[StorageServer] Unexpected error during clip deletion:", err);
      return res.status(500).json({ error: "Internal server error during clip deletion" });
    }
  };

  // Clips Video Storage Endpoints (Server-side signed URL & ownership-verified deletion)
  apiRouter.post("/storage/create-clip-upload-url", storageWriteLimiter, createClipUploadUrlHandler);
  apiRouter.post("/storage/delete-clip-video", storageWriteLimiter, deleteClipVideoHandler);

  // Gemini API Proxy
  const geminiHandler: express.RequestHandler = async (req, res) => {
    const validation = validateGeminiRequest(req.body, {
      contentLengthHeader: req.headers['content-length'],
      customApiKeyHeader: req.headers['x-custom-api-key'],
    });

    if (!validation.ok) {
      return res.status(validation.status).json({
        error: validation.error,
        code: validation.code,
      });
    }

    const { action, args, customApiKey } = validation;

    try {
      let result;
      switch (action) {
        case "chatWithPersona":
          result = await chatWithPersona(
            args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7], args[8], customApiKey
          );
          break;
        case "generateNewPersona":
          result = await generateNewPersona(args[0], args[1], customApiKey);
          break;
        case "summarizeConversation":
          result = await summarizeConversation(args[0], customApiKey);
          break;
        case "analyzeWorkflow":
          result = await analyzeWorkflow(args[0], customApiKey);
          break;
        case "generatePersonaAvatar":
          result = await generatePersonaAvatar(args[0], customApiKey);
          break;
        case "generateOrEditImage":
          result = await generateOrEditImage(args[0], args[1], customApiKey);
          break;
        case "generateSpeech":
          result = await generateSpeech(args[0], args[1], customApiKey);
          break;
        case "architectTask":
          result = await architectTask(args[0], args[1], customApiKey);
          break;
        case "translateText":
          result = await translateText(args[0], args[1], args[2], args[3], customApiKey);
          break;
        case "generateTechSpec":
          result = await generateTechSpec(args[0], args[1], customApiKey);
          break;
        case "breakdownTask":
          result = await breakdownTask(args[0], args[1], customApiKey);
          break;
        case "generateStrategicObjective":
          result = await generateStrategicObjective(args[0], customApiKey);
          break;
        case "expandObjectiveAnalysis":
          result = await expandObjectiveAnalysis(args[0], args[1], args[2], customApiKey);
          break;
        case "detectClipIssues":
          result = await detectClipIssues(args[0], args[1], args[2], args[3], customApiKey);
          break;
      }
      res.json(result);
    } catch (error: any) {
      const errStr = error?.message || String(error || "");
      let safeErrSummary = errStr;
      for (const secret of [process.env.GEMINI_API_KEY, process.env.CLOUDFLARE_API_TOKEN, customApiKey]) {
        const trimmed = typeof secret === "string" ? secret.trim() : "";
        if (trimmed.length >= 8 && safeErrSummary.includes(trimmed)) {
          safeErrSummary = safeErrSummary.split(trimmed).join("[REDACTED_SECRET]");
        }
      }
      safeErrSummary = safeErrSummary
        .replace(/AIza[0-9A-Za-z\-_]{15,}/g, "[REDACTED_API_KEY]")
        .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
        .replace(/([?&](?:key|api_key|token|access_token)=)[^&\s"']+/gi, "$1[REDACTED]")
        .replace(/(x-goog-api-key|x-custom-api-key)\s*[:=]\s*[^\s,;]+/gi, "$1:[REDACTED]")
        .substring(0, 200);
      console.warn(`Gemini Request [action: ${action}] error:`, safeErrSummary);
      
      if (error instanceof GeminiServiceError || error?.statusCode === 502 || error?.statusCode === 503) {
        const statusCode = error?.statusCode === 503 ? 503 : 502;
        return res.status(statusCode).json({
          error: error instanceof GeminiServiceError
            ? error.message
            : (statusCode === 503
              ? "AI service is not configured or unavailable."
              : "Upstream Gemini processing failed."),
          code: error instanceof GeminiServiceError
            ? error.code
            : (statusCode === 503 ? "gemini/service-unavailable" : "gemini/upstream-error"),
        });
      }

      if (errStr.includes("429") || errStr.toLowerCase().includes("quota") || errStr.toLowerCase().includes("limit") || errStr.includes("RESOURCE_EXHAUSTED")) {
        const errorMsg = JSON.stringify({
          isQuotaError: true,
          messageEn: `Quota Exceeded (Error 429). The shared environment API key has reached its direct rate limit. Please navigate to the "System Settings" panel in the top-right ⚙️ and configure your own custom Gemini API Key to bypass this shared limit immediately. Thanks for your understanding!`,
          messageKa: `Quota Exceeded (Error 429). The shared environment API key has reached its direct rate limit. Please navigate to the "System Settings" panel in the top-right ⚙️ and configure your own custom Gemini API Key to bypass this shared limit immediately. Thanks for your understanding!`
        });
        res.status(429).send(errorMsg);
      } else if (errStr.includes("404") || errStr.toLowerCase().includes("not found")) {
        const errorMsg = JSON.stringify({
          isModelError: true,
          messageEn: `Model request failed. A legacy model may have been defined. Returning default setup fallback. Please configure a modern Gemini model.`,
          messageKa: `Model request failed. A legacy model may have been defined. Returning default setup fallback. Please configure a modern Gemini model.`
        });
        res.status(404).send(errorMsg);
      } else {
        res.status(500).json({
          error: "Gemini processing failed. Please try again later.",
          code: "gemini/internal-error",
        });
      }
    }
  };

  apiRouter.post("/gemini", geminiHandler);

  apiRouter.post("/gemini/analyze-expiry", async (req, res) => {
    const validation = validateAnalyzeExpiryRequest(req.body, {
      contentLengthHeader: req.headers['content-length'],
      customApiKeyHeader: req.headers['x-custom-api-key'],
    });
    if (!validation.ok) {
      return res.status(validation.status).json({
        error: validation.error,
        code: validation.code,
      });
    }

    const lang = validation.language;
    try {
      const result = await analyzeExpiryDate(
        validation.imageBase64,
        lang,
        validation.customApiKey,
        { mimeType: validation.mimeType }
      );
      res.json(result);
    } catch (error: any) {
      const safeFallbackByCode: Record<string, { en: string; ka: string }> = {
        "gemini/configuration-missing": {
          en: "AI expiry analysis service is temporarily unavailable. Please try again later.",
          ka: "ვადის AI ანალიზის სერვისი დროებით მიუწვდომელია. სცადეთ მოგვიანებით.",
        },
        "gemini/rate-limited": {
          en: "AI request limit reached. Please wait a moment and try again.",
          ka: "AI მოთხოვნების ლიმიტი ამოიწურა. გთხოვთ სცადოთ მცირე ხნით მოგვიანებით.",
        },
        "gemini/timeout": {
          en: "Expiry date recognition timed out. Please try again.",
          ka: "ვადის ამოცნობამ დროზე მეტხანს გასტანა. გთხოვთ სცადოთ ხელახლა.",
        },
        "gemini/service-unavailable": {
          en: "AI service is temporarily unavailable. Please try again later.",
          ka: "AI სერვისი დროებით მიუწვდომელია. გთხოვთ სცადოთ მოგვიანებით.",
        },
        "gemini/invalid-response": {
          en: "Could not process the AI response. Please try again.",
          ka: "AI პასუხის დამუშავება ვერ მოხერხდა. გთხოვთ სცადოთ ხელახლა.",
        },
        "gemini/expiry-analysis-failed": {
          en: "Expiry date analysis failed. Please try again.",
          ka: "ვადის ამოცნობა ვერ შესრულდა. გთხოვთ სცადოთ ხელახლა.",
        },
      };

      if (error instanceof GeminiServiceError) {
        const msgs = safeFallbackByCode[error.code] || safeFallbackByCode["gemini/expiry-analysis-failed"];
        return res.status(error.statusCode).json({
          error: lang === 'ka' ? msgs.ka : msgs.en,
          code: error.code,
          messageEn: msgs.en,
          messageKa: msgs.ka,
        });
      }

      const fallback = safeFallbackByCode["gemini/expiry-analysis-failed"];
      return res.status(500).json({
        error: lang === 'ka' ? fallback.ka : fallback.en,
        code: "gemini/internal-error",
        messageEn: fallback.en,
        messageKa: fallback.ka,
      });
    }
  });

  apiRouter.all("/gemini/analyze-expiry", (_req, res) => {
    res.setHeader("Allow", "POST");
    return res.status(405).json({
      error: "Method Not Allowed. Use POST for /api/gemini/analyze-expiry.",
      code: "gemini/method-not-allowed",
    });
  });

  // Market Hub Analytics & Healthy Competition Rate Limiters
  const analyticsEventLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (_req, res) => {
      res.status(429).json({
        recorded: false,
        reason: "rate_limited",
        error: "Too many analytics events from this IP"
      });
    }
  });

  const analyticsReadLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 90,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: "Too many analytics requests from this IP",
        code: "analytics/rate-limited"
      });
    }
  });

  // 1. Record Impression or View event (server-only writes, salted hash, bot & cooldown guards)
  apiRouter.post("/market/listing-event", analyticsEventLimiter, async (req, res) => {
    try {
      const hasAuthHeader = Boolean(req.headers.authorization || (req.headers as any)['Authorization']);
      let verifiedUid: string | null = null;
      if (hasAuthHeader) {
        const authRes = await verifyBearerTokenFromRequest(req, options?.verifyIdToken, options?.getPublicCerts);
        if (!authRes.uid) {
          return res.status(authRes.status || 401).json({
            error: authRes.error || "Unauthorized",
            code: authRes.code || "auth/invalid-id-token"
          });
        }
        verifiedUid = authRes.uid;
      }

      const { listingId, eventType, visitorToken } = req.body || {};
      const result = await analyticsService.recordListingEvent({
        listingId,
        eventType,
        visitorToken,
        verifiedUid,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
        clientIp: req.ip
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      if (isAdminCredentialsError(err)) {
        const isConfigErr = err instanceof AnalyticsConfigError;
        return res.status(503).json({
          recorded: false,
          code: isConfigErr ? err.code : "analytics/admin-credentials-missing",
          error: isConfigErr ? err.message : "Analytics persistence requires server Firebase Admin credentials for proton-core-ai."
        });
      }
      console.error("[MarketAnalytics] listing-event error:", err);
      return res.status(500).json({ error: "Failed to record listing analytics event" });
    }
  });

  // PHASE 2C: Record Seller Funnel Event (seller_profile_view, listing_to_seller, contact_click, contact_confirmed, order_intent, order_confirmed)
  apiRouter.post("/market/seller-funnel-event", analyticsEventLimiter, async (req, res) => {
    try {
      const hasAuthHeader = Boolean(req.headers.authorization || (req.headers as any)['Authorization']);
      let verifiedUid: string | null = null;
      if (hasAuthHeader) {
        const authRes = await verifyBearerTokenFromRequest(req, options?.verifyIdToken, options?.getPublicCerts);
        if (!authRes.uid) {
          return res.status(authRes.status || 401).json({
            error: authRes.error || "Unauthorized",
            code: authRes.code || "auth/invalid-id-token"
          });
        }
        verifiedUid = authRes.uid;
      }

      const { sellerId, eventType, visitorToken, sourceId, listingId } = req.body || {};
      if ((eventType === "contact_confirmed" || eventType === "order_confirmed") && !verifiedUid) {
        return res.status(401).json({
          recorded: false,
          error: "Unauthorized: Authentication required for confirmed funnel events",
          code: "analytics/auth-required"
        });
      }

      const result = await analyticsService.recordSellerFunnelEvent({
        sellerId,
        eventType,
        visitorToken,
        verifiedUid,
        sourceId,
        listingId,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
        clientIp: req.ip
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      if (isAdminCredentialsError(err)) {
        const isConfigErr = err instanceof AnalyticsConfigError;
        return res.status(503).json({
          recorded: false,
          code: isConfigErr ? err.code : "analytics/admin-credentials-missing",
          error: isConfigErr ? err.message : "Seller analytics requires server Firebase Admin credentials for proton-core-ai."
        });
      }
      console.error("[MarketAnalytics] seller-funnel-event error:", err);
      return res.status(500).json({ error: "Failed to record seller funnel event" });
    }
  });

  // 2. Owner-only Private Listing & Seller Statistics (24h, 7d, 30d, all + period comparisons)
  apiRouter.get("/market/listing-stats", analyticsReadLimiter, async (req, res) => {
    try {
      const authRes = await verifyBearerTokenFromRequest(req, options?.verifyIdToken, options?.getPublicCerts);
      if (!authRes.uid) {
        return res.status(authRes.status || 401).json({
          error: authRes.error || "Unauthorized",
          code: authRes.code || "auth/invalid-id-token"
        });
      }

      const listingId = typeof req.query.listingId === 'string' && req.query.listingId.trim()
        ? req.query.listingId.trim()
        : undefined;

      const result = await analyticsService.getSellerStats({
        verifiedUid: authRes.uid,
        listingId
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      if (isAdminCredentialsError(err)) {
        const isConfigErr = err instanceof AnalyticsConfigError;
        return res.status(503).json({
          code: isConfigErr ? err.code : "analytics/admin-credentials-missing",
          error: isConfigErr ? err.message : "Analytics storage requires server Firebase Admin credentials for proton-core-ai."
        });
      }
      console.error("[MarketAnalytics] listing-stats error:", err);
      return res.status(500).json({ error: "Failed to fetch listing statistics" });
    }
  });

  // 3. Public Aggregated Healthy Competition Rankings (no PII, no raw viewerHash/UID/IP)
  apiRouter.get("/market/rankings", analyticsReadLimiter, async (req, res) => {
    try {
      const result = await analyticsService.getRankings({
        scope: typeof req.query.scope === 'string' ? req.query.scope : 'global',
        period: typeof req.query.period === 'string' ? req.query.period : '7d',
        listingType: typeof req.query.listingType === 'string' ? req.query.listingType : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        country: typeof req.query.country === 'string' ? req.query.country : undefined,
        region: typeof req.query.region === 'string' ? req.query.region : undefined
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      if (isAdminCredentialsError(err)) {
        const isConfigErr = err instanceof AnalyticsConfigError;
        return res.status(503).json({
          rankings: [],
          availableCountries: [],
          availableRegions: [],
          code: isConfigErr ? err.code : "analytics/admin-credentials-missing",
          error: isConfigErr ? err.message : "Public rankings storage requires server Firebase Admin credentials for proton-core-ai."
        });
      }
      console.error("[MarketAnalytics] rankings error:", err);
      return res.status(500).json({ error: "Failed to load market rankings" });
    }
  });

  // 4. Seller Opt-Out Control for Public Competition Rankings
  apiRouter.post("/market/competition-preference", analyticsReadLimiter, async (req, res) => {
    try {
      const authRes = await verifyBearerTokenFromRequest(req, options?.verifyIdToken, options?.getPublicCerts);
      if (!authRes.uid) {
        return res.status(authRes.status || 401).json({
          error: authRes.error || "Unauthorized",
          code: authRes.code || "auth/invalid-id-token"
        });
      }
      const { optedOut } = req.body || {};
      if (typeof optedOut !== 'boolean') {
        return res.status(400).json({ error: "Bad Request: 'optedOut' boolean is required" });
      }
      const result = await analyticsService.updateCompetitionOptOut({
        verifiedUid: authRes.uid,
        optedOut
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      if (isAdminCredentialsError(err)) {
        const isConfigErr = err instanceof AnalyticsConfigError;
        return res.status(503).json({
          code: isConfigErr ? err.code : "analytics/admin-credentials-missing",
          error: isConfigErr ? err.message : "Updating competition preferences requires server Firebase Admin credentials for proton-core-ai."
        });
      }
      console.error("[MarketAnalytics] competition-preference error:", err);
      return res.status(500).json({ error: "Failed to update competition preference" });
    }
  });

  // 5. Secure Server-Side Listing Creation with Controlled Freshness Eligibility
  const SUPPORTED_LISTING_CURRENCIES = new Set(['USD', 'EUR', 'GEL', 'GBP', 'JPY', 'CNY']);
  const VALID_LISTING_CONDITIONS = new Set(['new', 'used', 'refurbished']);
  const VALID_LISTING_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

  const validateServerListingImageUrl = (
    rawUrl: string,
    ownerUid: string
  ): { ok: boolean; status?: number; error?: string; code?: string } => {
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > 2048) {
      return { ok: false, status: 400, error: "Bad Request: Invalid image URL length", code: "listings/invalid-image-url" };
    }

    const lower = trimmed.toLowerCase();
    if (lower.startsWith('data:') || lower.startsWith('javascript:') || lower.startsWith('vbscript:')) {
      return {
        ok: false,
        status: 400,
        error: "Bad Request: Raw data URIs and unsafe image protocols are not permitted",
        code: "listings/unsafe-image-url"
      };
    }

    let rawPath = '';
    let isInternalStorageTarget = false;

    if (lower.startsWith('http://') || lower.startsWith('https://')) {
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        return { ok: false, status: 400, error: "Bad Request: Malformed image URL", code: "listings/invalid-image-url" };
      }

      const host = parsed.hostname.toLowerCase();
      const supMatch = parsed.pathname.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)?\/?([^/]+)\/(.+)$/);
      if (supMatch) {
        isInternalStorageTarget = true;
        const bucket = decodeURIComponent(supMatch[1]).toLowerCase();
        const objectPath = decodeURIComponent(supMatch[2]);
        rawPath = `${bucket}/${objectPath}`;
      } else if (parsed.pathname.startsWith('/api/storage/file/') || parsed.pathname.startsWith('/storage/file/')) {
        isInternalStorageTarget = true;
        const clean = decodeURIComponent(parsed.pathname.replace(/^\/?(?:api\/)?storage\/file\//, ''));
        rawPath = `listings/${clean}`;
      } else if (host === 'firebasestorage.googleapis.com') {
        const fbMatch = parsed.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
        if (!fbMatch) {
          return { ok: false, status: 400, error: "Bad Request: Invalid Firebase Storage image URL", code: "listings/invalid-image-url" };
        }
        isInternalStorageTarget = true;
        rawPath = decodeURIComponent(fbMatch[2]);
      } else if (host === 'storage.googleapis.com') {
        const gcsMatch = parsed.pathname.match(/^\/([^/]+)\/(.+)$/);
        if (!gcsMatch) {
          return { ok: false, status: 400, error: "Bad Request: Invalid GCS image URL", code: "listings/invalid-image-url" };
        }
        isInternalStorageTarget = true;
        rawPath = decodeURIComponent(gcsMatch[2]);
      } else {
        // External HTTPS/HTTP CDN image URL
        return { ok: true };
      }
    } else if (
      trimmed.startsWith('/api/storage/file/') ||
      trimmed.startsWith('api/storage/file/') ||
      trimmed.startsWith('/storage/file/') ||
      trimmed.startsWith('storage/file/')
    ) {
      isInternalStorageTarget = true;
      let clean = trimmed.replace(/^\/?(?:api\/)?storage\/file\//, '');
      try {
        clean = decodeURIComponent(clean);
      } catch {
        return { ok: false, status: 400, error: "Bad Request: Malformed percent-encoding in image path", code: "listings/invalid-image-path" };
      }
      rawPath = `listings/${clean}`;
    } else {
      return { ok: false, status: 400, error: "Bad Request: Image URL must use HTTP(S) or verified storage path", code: "listings/invalid-image-url" };
    }

    if (isInternalStorageTarget) {
      const cleanedPath = rawPath.split('?')[0].split('#')[0].replace(/^\/+/, '');
      const segments = cleanedPath.split('/');
      if (segments.some((s) => s === '..' || s === '.' || s === '')) {
        return { ok: false, status: 400, error: "Bad Request: Invalid storage path in image URL", code: "listings/invalid-image-path" };
      }

      const requiredPrefix = `listings/${ownerUid}/`;
      if (!cleanedPath.startsWith(requiredPrefix)) {
        if (cleanedPath.startsWith('listings/')) {
          return {
            ok: false,
            status: 403,
            error: "Forbidden: Using listing images belonging to another user is not permitted",
            code: "listings/image-ownership-mismatch"
          };
        }
        return {
          ok: false,
          status: 400,
          error: "Bad Request: Image path must point to listings storage",
          code: "listings/invalid-image-path"
        };
      }
    }

    return { ok: true };
  };

  apiRouter.post("/market/listings", analyticsReadLimiter, async (req, res) => {
    try {
      const authRes = await verifyBearerTokenFromRequest(req, options?.verifyIdToken, options?.getPublicCerts);
      if (!authRes.uid) {
        return res.status(authRes.status || 401).json({
          error: authRes.error || "Unauthorized",
          code: authRes.code || "auth/invalid-id-token"
        });
      }

      const body = req.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return res.status(400).json({ error: "Bad Request: JSON object body is required", code: "listings/invalid-body" });
      }

      // Enforce strict seller identity — reject spoofing attempts if caller sends a mismatched sellerId
      if (body.sellerId !== undefined && body.sellerId !== null && body.sellerId !== '') {
        if (typeof body.sellerId !== 'string' || body.sellerId.trim() !== authRes.uid) {
          return res.status(403).json({
            error: "Forbidden: Cannot create a listing on behalf of another seller",
            code: "listings/seller-mismatch"
          });
        }
      }

      // Validate optional custom listing ID
      let listingId = `list-${crypto.randomUUID()}`;
      if (body.id !== undefined && body.id !== null && body.id !== '') {
        if (typeof body.id !== 'string' || !VALID_LISTING_ID_REGEX.test(body.id.trim())) {
          return res.status(400).json({
            error: "Bad Request: Invalid listing id format",
            code: "listings/invalid-id"
          });
        }
        listingId = body.id.trim();
      }

      // Validate multilingual titles & primaryLanguage
      for (const field of ['title', 'titleGe', 'titleEn', 'description', 'descriptionGe', 'sellerName', 'category', 'location', 'country', 'city', 'serviceDuration', 'serviceTerms', 'currency', 'condition', 'listingType', 'primaryLanguage'] as const) {
        if (body[field] !== undefined && body[field] !== null && typeof body[field] !== 'string') {
          return res.status(400).json({
            error: `Bad Request: '${field}' must be a string`,
            code: "listings/invalid-field-type"
          });
        }
      }

      const rawTitle = typeof body.title === 'string' ? body.title.trim() : '';
      const rawTitleGe = typeof body.titleGe === 'string' ? body.titleGe.trim() : '';
      const rawTitleEn = typeof body.titleEn === 'string' ? body.titleEn.trim() : '';

      if (!rawTitle && !rawTitleGe && !rawTitleEn) {
        return res.status(400).json({
          error: "Bad Request: A valid listing title (title, titleGe, or titleEn) is required",
          code: "listings/missing-title"
        });
      }
      if (rawTitle.length > 200 || rawTitleGe.length > 200 || rawTitleEn.length > 200) {
        return res.status(400).json({
          error: "Bad Request: Title fields must not exceed 200 characters",
          code: "listings/title-too-long"
        });
      }

      let primaryLanguage: 'ka' | 'en';
      if (typeof body.primaryLanguage === 'string' && body.primaryLanguage.trim()) {
        const normalizedLang = body.primaryLanguage.trim().toLowerCase();
        if (normalizedLang !== 'ka' && normalizedLang !== 'en') {
          return res.status(400).json({
            error: "Bad Request: primaryLanguage must be 'ka' or 'en'",
            code: "listings/invalid-primary-language"
          });
        }
        primaryLanguage = normalizedLang;
      } else {
        const hasGeorgianChars = (val: string) => /[\u10A0-\u10FF]/.test(val);
        if (rawTitleGe && !rawTitleEn && (!rawTitle || hasGeorgianChars(rawTitle))) {
          primaryLanguage = 'ka';
        } else if (hasGeorgianChars(rawTitle)) {
          primaryLanguage = 'ka';
        } else {
          primaryLanguage = 'en';
        }
      }

      const titleGe = rawTitleGe || (primaryLanguage === 'ka' && !rawTitleEn ? rawTitle : '');
      const titleEn = rawTitleEn;
      const title =
        rawTitle ||
        (primaryLanguage === 'ka' ? (titleGe || titleEn) : (titleEn || titleGe));

      if (!title || title.length > 200) {
        return res.status(400).json({
          error: "Bad Request: Valid title (1-200 characters) is required",
          code: "listings/invalid-title"
        });
      }

      // Validate descriptions
      const rawDesc = typeof body.description === 'string' ? body.description.trim() : '';
      const rawDescGe = typeof body.descriptionGe === 'string' ? body.descriptionGe.trim() : '';
      if (rawDesc.length > 5000 || rawDescGe.length > 5000) {
        return res.status(400).json({
          error: "Bad Request: Description fields must not exceed 5000 characters",
          code: "listings/description-too-long"
        });
      }
      const description = rawDesc || rawDescGe;
      const descriptionGe = rawDescGe || (primaryLanguage === 'ka' && rawDesc ? rawDesc : '');

      // Validate currency, isNegotiable, category & listingType before price rules
      const rawCurrency = typeof body.currency === 'string' && body.currency.trim()
        ? body.currency.trim().toUpperCase()
        : 'USD';
      if (!SUPPORTED_LISTING_CURRENCIES.has(rawCurrency)) {
        return res.status(400).json({
          error: `Bad Request: Unsupported currency '${rawCurrency}'`,
          code: "listings/invalid-currency"
        });
      }

      if (body.isNegotiable !== undefined && body.isNegotiable !== null && typeof body.isNegotiable !== 'boolean') {
        return res.status(400).json({
          error: "Bad Request: 'isNegotiable' must be a boolean",
          code: "listings/invalid-negotiable"
        });
      }
      const isNegotiable = Boolean(body.isNegotiable);

      if (
        body.priceUnspecified !== undefined &&
        body.priceUnspecified !== null &&
        typeof body.priceUnspecified !== 'boolean'
      ) {
        return res.status(400).json({
          error: "Bad Request: 'priceUnspecified' must be a boolean",
          code: "listings/invalid-price-unspecified"
        });
      }

      // Validate category & listingType
      const category = body.category === undefined || body.category === null
        ? 'other'
        : String(body.category).trim();
      if (!category || category.length > 50) {
        return res.status(400).json({
          error: "Bad Request: Valid category (1-50 characters) is required",
          code: "listings/invalid-category"
        });
      }

      if (typeof body.listingType === 'string' && body.listingType.trim()) {
        const explicitType = normalizeExplicitListingType(body.listingType);
        if (!explicitType) {
          return res.status(400).json({
            error: "Bad Request: listingType must be 'product', 'service', or 'project'",
            code: "listings/invalid-listing-type"
          });
        }
      }
      const listingType = inferListingType(category, body.listingType);

      // Validate and normalize price (allows 0/empty ONLY for project-jobs, collaboration, or isNegotiable=true)
      const priceValidation = validateAndNormalizeListingPrice({
        rawPrice: body.price,
        category,
        isNegotiable,
      });
      if (!priceValidation.valid) {
        const errMsg =
          priceValidation.reason === 'negative'
            ? "Bad Request: Price cannot be negative"
            : priceValidation.reason === 'invalid_format'
            ? "Bad Request: Valid numeric price is required"
            : "Bad Request: Price must be greater than 0 unless Negotiable or in Jobs / Collaboration";
        return res.status(400).json({
          error: errMsg,
          code: "listings/invalid-price"
        });
      }
      const price = priceValidation.price;
      const priceUnspecified =
        price > 0
          ? false
          : typeof body.priceUnspecified === 'boolean'
          ? body.priceUnspecified
          : priceValidation.priceUnspecified;

      // Validate condition
      let condition = '';
      if (typeof body.condition === 'string' && body.condition.trim()) {
        const normalizedCond = body.condition.trim().toLowerCase();
        if (!VALID_LISTING_CONDITIONS.has(normalizedCond)) {
          return res.status(400).json({
            error: "Bad Request: condition must be 'new', 'used', or 'refurbished'",
            code: "listings/invalid-condition"
          });
        }
        condition = normalizedCond;
      }

      // Validate remote mode & location (never fabricate Zürich / Switzerland)
      if (body.isRemote !== undefined && body.isRemote !== null && typeof body.isRemote !== 'boolean') {
        return res.status(400).json({
          error: "Bad Request: 'isRemote' must be a boolean",
          code: "listings/invalid-remote"
        });
      }
      const isRemote = Boolean(body.isRemote);

      const rawCountry = typeof body.country === 'string' ? body.country.trim() : '';
      const rawCity = typeof body.city === 'string' ? body.city.trim() : '';
      const rawLocation = typeof body.location === 'string' ? body.location.trim() : '';

      if (rawCountry.length > 50 || rawCity.length > 50 || rawLocation.length > 200) {
        return res.status(400).json({
          error: "Bad Request: Location fields exceed maximum allowed length",
          code: "listings/location-too-long"
        });
      }

      let country = rawCountry;
      let city = rawCity;
      let location = rawLocation;

      if (isRemote) {
        const hasRealCity = Boolean(rawCity && rawCity.toLowerCase() !== 'online');
        if (!hasRealCity) {
          country = rawCountry && rawCountry.toUpperCase() !== 'GLOBAL' ? rawCountry : 'GLOBAL';
          city = 'Online';
          location = rawLocation || 'Online / Remote';
        } else {
          country = rawCountry || 'GLOBAL';
          city = rawCity;
          location = rawLocation || `${rawCity}, ${country}`;
        }
      } else {
        country = rawCountry;
        city = rawCity;
        if (rawLocation) {
          location = rawLocation;
        } else if (rawCity && rawCountry) {
          location = `${rawCity}, ${rawCountry}`;
        } else {
          location = rawCity || rawCountry || '';
        }
      }

      // Validate coordinates (lat / lng)
      const parseOptionalCoord = (val: unknown, name: string): { present: boolean; value: number | null; valid: boolean } => {
        if (val === undefined || val === null || val === '') {
          return { present: false, value: null, valid: true };
        }
        if (typeof val === 'boolean' || typeof val === 'object') {
          return { present: true, value: null, valid: false };
        }
        const num = Number(val);
        if (!Number.isFinite(num)) {
          return { present: true, value: null, valid: false };
        }
        if (name === 'lat' && (num < -90 || num > 90)) {
          return { present: true, value: null, valid: false };
        }
        if (name === 'lng' && (num < -180 || num > 180)) {
          return { present: true, value: null, valid: false };
        }
        return { present: true, value: num, valid: true };
      };

      const latCheck = parseOptionalCoord(body.lat, 'lat');
      const lngCheck = parseOptionalCoord(body.lng, 'lng');
      if (!latCheck.valid || !lngCheck.valid) {
        return res.status(400).json({
          error: "Bad Request: Invalid coordinates (lat must be -90..90, lng must be -180..180)",
          code: "listings/invalid-coordinates"
        });
      }
      if (latCheck.present !== lngCheck.present) {
        return res.status(400).json({
          error: "Bad Request: Both 'lat' and 'lng' must be provided together",
          code: "listings/incomplete-coordinates"
        });
      }
      const lat = latCheck.present ? latCheck.value : null;
      const lng = lngCheck.present ? lngCheck.value : null;

      // Validate & sanitize category attributes
      const sanitizedAttributes: Record<string, string | number | boolean> = {};
      if (body.attributes !== undefined && body.attributes !== null) {
        if (typeof body.attributes !== 'object' || Array.isArray(body.attributes)) {
          return res.status(400).json({
            error: "Bad Request: 'attributes' must be a plain object",
            code: "listings/invalid-attributes"
          });
        }
        const entries = Object.entries(body.attributes);
        if (entries.length > 50) {
          return res.status(400).json({
            error: "Bad Request: Too many attributes (max 50)",
            code: "listings/too-many-attributes"
          });
        }
        for (const [rawKey, rawVal] of entries) {
          const key = rawKey.trim();
          if (
            !key ||
            key.length > 80 ||
            key === '__proto__' ||
            key === 'constructor' ||
            key === 'prototype' ||
            key.startsWith('$')
          ) {
            return res.status(400).json({
              error: `Bad Request: Invalid attribute key '${rawKey}'`,
              code: "listings/invalid-attribute-key"
            });
          }
          if (rawVal === undefined || rawVal === null) continue;
          if (typeof rawVal === 'boolean') {
            sanitizedAttributes[key] = rawVal;
          } else if (typeof rawVal === 'number') {
            if (!Number.isFinite(rawVal)) {
              return res.status(400).json({
                error: `Bad Request: Attribute '${key}' must be a finite number`,
                code: "listings/invalid-attribute-value"
              });
            }
            sanitizedAttributes[key] = rawVal;
          } else if (typeof rawVal === 'string') {
            const trimmedVal = rawVal.trim();
            if (!trimmedVal) continue;
            if (trimmedVal.length > 500) {
              return res.status(400).json({
                error: `Bad Request: Attribute '${key}' exceeds max length of 500 characters`,
                code: "listings/attribute-too-long"
              });
            }
            if (/^(javascript|data|vbscript):/i.test(trimmedVal)) {
              return res.status(400).json({
                error: `Bad Request: Attribute '${key}' contains an unsafe URI scheme`,
                code: "listings/unsafe-attribute-value"
              });
            }
            sanitizedAttributes[key] = trimmedVal;
          } else {
            return res.status(400).json({
              error: `Bad Request: Attribute '${key}' must be a string, number, or boolean`,
              code: "listings/invalid-attribute-value"
            });
          }
        }
      }

      // Validate serviceDuration & serviceTerms
      const serviceDuration = typeof body.serviceDuration === 'string' ? body.serviceDuration.trim() : '';
      const serviceTerms = typeof body.serviceTerms === 'string' ? body.serviceTerms.trim() : '';
      if (serviceDuration.length > 160 || serviceTerms.length > 2000) {
        return res.status(400).json({
          error: "Bad Request: Service duration or terms exceed maximum length",
          code: "listings/service-fields-too-long"
        });
      }

      // Validate images & primary image
      if (body.images !== undefined && body.images !== null && !Array.isArray(body.images)) {
        return res.status(400).json({
          error: "Bad Request: 'images' must be an array of URLs",
          code: "listings/invalid-images"
        });
      }
      const rawImageList: string[] = [];
      if (typeof body.image === 'string' && body.image.trim()) {
        rawImageList.push(body.image.trim());
      }
      if (Array.isArray(body.images)) {
        if (body.images.length > MAX_LISTING_PHOTOS * 2) {
          return res.status(400).json({
            error: `Bad Request: Too many images (maximum ${MAX_LISTING_PHOTOS})`,
            code: "listings/too-many-images"
          });
        }
        for (const item of body.images) {
          if (typeof item !== 'string') {
            return res.status(400).json({
              error: "Bad Request: All items in 'images' must be strings",
              code: "listings/invalid-images"
            });
          }
          if (item.trim()) rawImageList.push(item.trim());
        }
      }

      const { image: primaryImage, images: normalizedImages } = resolveListingPrimaryAndGalleryImages(
        rawImageList,
        MAX_LISTING_PHOTOS
      );
      for (const imgUrl of normalizedImages) {
        const imgCheck = validateServerListingImageUrl(imgUrl, authRes.uid);
        if (!imgCheck.ok) {
          return res.status(imgCheck.status || 400).json({
            error: imgCheck.error || "Bad Request: Invalid listing image URL",
            code: imgCheck.code || "listings/invalid-image-url"
          });
        }
      }

      // Validate optional tags array
      let sanitizedTags: string[] | undefined;
      if (body.tags !== undefined && body.tags !== null) {
        if (!Array.isArray(body.tags) || body.tags.some((t: unknown) => typeof t !== 'string')) {
          return res.status(400).json({
            error: "Bad Request: 'tags' must be an array of strings",
            code: "listings/invalid-tags"
          });
        }
        const stringTags = (body.tags as string[])
          .map((t) => t.trim())
          .filter(Boolean)
          .map((t) => t.slice(0, 40));
        sanitizedTags = Array.from(new Set(stringTags)).slice(0, 20);
      }

      const sellerNameRaw = typeof body.sellerName === 'string' ? body.sellerName.trim() : '';
      const sellerName = (
        sellerNameRaw ||
        ((authRes as any).email ? String((authRes as any).email).split('@')[0] : '') ||
        'Proton Merchant'
      ).slice(0, 120);

      // Compute Freshness Registry key (Unicode-safe for Georgian + Latin titles)
      const normalizedTitle = title
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, '')
        .replace(/\s+/g, ' ')
        .trim();
      const registryKey = crypto
        .createHash('sha256')
        .update(`${authRes.uid}_${category.toLowerCase()}_${normalizedTitle || title.toLowerCase()}`)
        .digest('hex');

      const { Timestamp } = await import("firebase-admin/firestore");
      const dbAdmin = await (options?.getAdminFirestore ? options.getAdminFirestore() : getAdminFirestoreInstance());
      const registryRef = dbAdmin.collection('seller_freshness_registry').doc(registryKey);
      const listingRef = dbAdmin.collection('listings').doc(listingId);

      const txResult = await dbAdmin.runTransaction(async (transaction: any) => {
        const existingListingSnap = await transaction.get(listingRef);
        if (existingListingSnap && existingListingSnap.exists) {
          return { conflict: true as const };
        }

        const regDoc = await transaction.get(registryRef);
        const nowMs = Date.now();
        let firstPublishedAt = nowMs;

        if (regDoc.exists) {
          const regData = regDoc.data();
          if (typeof regData?.firstPublishedAt === 'number' && Number.isFinite(regData.firstPublishedAt)) {
            firstPublishedAt = regData.firstPublishedAt;
          }
        } else {
          transaction.set(registryRef, {
            sellerId: authRes.uid,
            category: category.toLowerCase(),
            normalizedTitleHash: registryKey,
            firstPublishedAt: nowMs,
            originalListingId: listingId,
            createdAt: nowMs,
          });
        }

        const createdAtTimestamp = Timestamp.fromMillis(firstPublishedAt);

        const listingData: Record<string, any> = {
          id: listingId,
          title,
          titleGe,
          titleEn,
          primaryLanguage,
          description,
          descriptionGe,
          price,
          priceUnspecified,
          currency: rawCurrency,
          sellerId: authRes.uid, // Authoritative!
          sellerName,
          image: primaryImage,
          images: normalizedImages,
          category,
          location,
          country,
          city,
          lat,
          lng,
          condition,
          isNegotiable,
          listingType,
          isRemote,
          attributes: sanitizedAttributes,
          serviceDuration,
          serviceTerms,
          status: 'active',
          isSold: false,
          createdAt: createdAtTimestamp,
          updatedAt: nowMs,
        };

        if (sanitizedTags !== undefined) {
          listingData.tags = sanitizedTags;
        }

        transaction.set(listingRef, listingData);
        return {
          conflict: false as const,
          listingData: {
            ...listingData,
            createdAt: firstPublishedAt,
            updatedAt: nowMs,
          },
        };
      });

      if (txResult.conflict) {
        return res.status(409).json({
          error: "Conflict: A listing with this ID already exists",
          code: "listings/already-exists"
        });
      }

      return res.status(201).json(txResult.listingData);
    } catch (err: any) {
      if (isAdminCredentialsError(err)) {
        const isConfigErr = err instanceof AnalyticsConfigError;
        return res.status(503).json({
          code: isConfigErr ? err.code : "analytics/admin-credentials-missing",
          error: isConfigErr ? err.message : "Listing creation requires server Firebase Admin credentials."
        });
      }
      console.error("[MarketListings] create error:", err);
      return res.status(500).json({ error: "Failed to create listing securely" });
    }
  });

  // 6. Dynamic Market Listing HTML Preview for Social Media Crawlers & Deep-Linking
  const handleMarketPreview = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const listingId = (
      (typeof req.query.listingId === 'string' && req.query.listingId.trim()) ||
      (typeof req.query.id === 'string' && req.query.id.trim()) ||
      (typeof req.params?.listingId === 'string' && req.params.listingId.trim()) ||
      ''
    );

    // If no listingId is specified on a general route, let normal SPA routing continue
    const isDirectPreviewEndpoint = req.path === '/market-preview' || req.path === '/api/market-preview';
    if (!listingId && !isDirectPreviewEndpoint) {
      return next();
    }

    try {
      const listing = listingId ? await fetchListingPreviewData(listingId) : null;
      const baseHtml = loadBaseHtml();

      const rawHost = (req.get('x-forwarded-host') || req.get('host') || '').trim();
      const host = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost) ? rawHost : '';
      const runtimeOrigin = host ? `https://${host}` : undefined;
      const canonicalOrigin = resolveCanonicalOrigin({
        configuredOrigin: process.env.PUBLIC_SITE_URL,
        runtimeOrigin,
      });
      const canonicalUrl = listingId
        ? `${canonicalOrigin}/market-hub?listingId=${encodeURIComponent(listingId)}`
        : `${canonicalOrigin}/market-hub`;

      const html = injectListingMetaToHtml({
        baseHtml,
        listing,
        canonicalUrl
      });

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
      return res.status(200).send(html);
    } catch (err) {
      console.error('[MarketPreview] Error serving dynamic listing preview:', err);
      try {
        const baseHtml = loadBaseHtml();
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.status(200).send(baseHtml);
      } catch {
        return next();
      }
    }
  };

  apiRouter.get('/market-preview', handleMarketPreview);
  apiRouter.get('/market-hub', handleMarketPreview);
  apiRouter.get('/market-hub/:listingId', handleMarketPreview);

  // 7. Dynamic Public Professional Profile (/u/:handle) HTML Preview for Crawlers & Social Sharing
  const DEFAULT_PROFILE_PREVIEW_IMAGE =
    'https://images.unsplash.com/photo-1620712943543-bcc4688e7485?auto=format&fit=crop&w=1200&h=630&q=80';

  const profilePreviewLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: "Too many profile preview requests from this IP",
        code: "profile_preview/rate-limited"
      });
    }
  });

  const escapeProfileHtml = (raw: string): string => {
    if (!raw) return '';
    return raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  const cleanProfileSingleLineText = (raw: unknown, maxLen = 170): string => {
    if (typeof raw !== 'string') return '';
    const cleaned = raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleaned) return '';
    if (cleaned.length <= maxLen) return cleaned;
    return cleaned.substring(0, maxLen - 3).trim() + '...';
  };

  const pickSafeProfileHttpsImage = (...candidates: unknown[]): string => {
    for (const candidate of candidates) {
      if (typeof candidate !== 'string') continue;
      const trimmed = candidate.trim();
      if (!trimmed || trimmed.length > 2000 || /\s/.test(trimmed)) continue;
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'https:') {
          return parsed.toString();
        }
      } catch {
        // Reject malformed URLs cleanly
      }
    }
    return DEFAULT_PROFILE_PREVIEW_IMAGE;
  };

  const upsertHeadMetaTag = (
    html: string,
    attrName: 'name' | 'property',
    attrValue: string,
    content: string
  ): string => {
    const escapedAttrValue = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tagRegex = new RegExp(
      `<meta\\b[^>]*\\b${attrName}=["']${escapedAttrValue}["'][^>]*>`,
      'i'
    );
    const replacement = `<meta ${attrName}="${attrValue}" content="${escapeProfileHtml(content)}" />`;
    if (tagRegex.test(html)) {
      return html.replace(tagRegex, replacement);
    }
    return html.replace(/<\/head>/i, `  ${replacement}\n  </head>`);
  };

  const removeHeadMetaTag = (
    html: string,
    attrName: 'name' | 'property',
    attrValue: string
  ): string => {
    const escapedAttrValue = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tagRegex = new RegExp(
      `\\s*<meta\\b[^>]*\\b${attrName}=["']${escapedAttrValue}["'][^>]*>`,
      'gi'
    );
    return html.replace(tagRegex, '');
  };

  const setOrRemoveCanonicalTag = (html: string, canonicalUrl: string | null): string => {
    const canonicalRegex = /<link\b[^>]*\brel=["']canonical["'][^>]*>/i;
    if (!canonicalUrl) {
      return html.replace(/\s*<link\b[^>]*\brel=["']canonical["'][^>]*>/gi, '');
    }
    const replacement = `<link rel="canonical" href="${escapeProfileHtml(canonicalUrl)}" />`;
    if (canonicalRegex.test(html)) {
      return html.replace(canonicalRegex, replacement);
    }
    return html.replace(/<\/head>/i, `  ${replacement}\n  </head>`);
  };

  const setHtmlTitleTag = (html: string, title: string): string => {
    const replacement = `<title>${escapeProfileHtml(title)}</title>`;
    if (/<title>[\s\S]*?<\/title>/i.test(html)) {
      return html.replace(/<title>[\s\S]*?<\/title>/i, replacement);
    }
    return html.replace(/<\/head>/i, `  ${replacement}\n  </head>`);
  };

  interface PublicProfilePreviewMeta {
    handle: string;
    displayName: string;
    headline: string;
    bio: string;
    bioKa: string;
    bioEn: string;
    avatarUrl: string;
    coverUrl: string;
  }

  const fetchPublicProfilePreview = async (
    normalizedHandle: string
  ): Promise<{ published: true; profile: PublicProfilePreviewMeta } | { published: false }> => {
    const validation = validatePublicHandle(normalizedHandle);
    if (!validation.valid) {
      return { published: false };
    }
    const cleanHandle = validation.normalized;

    // 1. Try Server Firebase Admin / Injected Firestore instance first
    let shouldFallbackToRest = !options?.getAdminFirestore;
    try {
      const dbAdmin = await resolveFirestore();
      if (dbAdmin && typeof dbAdmin.collection === 'function') {
        const usernameSnap = await dbAdmin.collection('usernames').doc(cleanHandle).get();
        if (!usernameSnap?.exists) {
          return { published: false };
        }
        const usernameData = usernameSnap.data() || {};
        const uid = typeof usernameData.uid === 'string' ? usernameData.uid.trim() : '';
        if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
          return { published: false };
        }
        const profileSnap = await dbAdmin.collection('public_profiles').doc(uid).get();
        if (!profileSnap?.exists) {
          return { published: false };
        }
        const data = profileSnap.data() || {};
        if (data.isPublished !== true) {
          return { published: false };
        }
        return {
          published: true,
          profile: {
            handle: cleanHandle,
            displayName: typeof data.displayName === 'string' ? data.displayName : '',
            headline: typeof data.headline === 'string' ? data.headline : '',
            bio: typeof data.bio === 'string' ? data.bio : '',
            bioKa: typeof data.bioKa === 'string' ? data.bioKa : '',
            bioEn: typeof data.bioEn === 'string' ? data.bioEn : '',
            avatarUrl: typeof data.avatarUrl === 'string' ? data.avatarUrl : '',
            coverUrl: typeof data.coverUrl === 'string' ? data.coverUrl : '',
          },
        };
      }
    } catch {
      // Admin SDK unavailable or injected Firestore failed
      if (options?.getAdminFirestore) {
        shouldFallbackToRest = false;
      }
    }

    if (!shouldFallbackToRest) {
      return { published: false };
    }

    // 2. Fallback to public Firestore REST API for serverless runtimes without Admin JSON
    try {
      const projectId = (
        process.env.FIREBASE_PROJECT_ID ||
        process.env.VITE_FIREBASE_PROJECT_ID ||
        firebaseAppletConfig.projectId ||
        ''
      ).trim();
      const dbId = (
        process.env.FIRESTORE_DATABASE_ID ||
        firebaseAppletConfig.firestoreDatabaseId ||
        ''
      ).trim();
      const apiKey = (
        process.env.FIREBASE_WEB_API_KEY ||
        process.env.FIREBASE_API_KEY ||
        process.env.VITE_FIREBASE_API_KEY ||
        firebaseAppletConfig.apiKey ||
        ''
      ).trim();

      if (!projectId || !dbId || !apiKey) {
        return { published: false };
      }

      const usernameUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/usernames/${encodeURIComponent(cleanHandle)}?key=${encodeURIComponent(apiKey)}`;
      const usernameRes = await fetch(usernameUrl, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      });
      if (!usernameRes.ok) {
        return { published: false };
      }

      const usernameJson: any = await usernameRes.json();
      const uid =
        typeof usernameJson?.fields?.uid?.stringValue === 'string'
          ? usernameJson.fields.uid.stringValue.trim()
          : '';
      if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
        return { published: false };
      }

      const profileUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/public_profiles/${encodeURIComponent(uid)}?key=${encodeURIComponent(apiKey)}`;
      const profileRes = await fetch(profileUrl, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      });
      if (!profileRes.ok) {
        return { published: false };
      }

      const profileJson: any = await profileRes.json();
      const fields = profileJson?.fields;
      if (!fields || fields.isPublished?.booleanValue !== true) {
        return { published: false };
      }

      const strField = (name: string): string =>
        typeof fields[name]?.stringValue === 'string' ? fields[name].stringValue : '';

      return {
        published: true,
        profile: {
          handle: cleanHandle,
          displayName: strField('displayName'),
          headline: strField('headline'),
          bio: strField('bio'),
          bioKa: strField('bioKa'),
          bioEn: strField('bioEn'),
          avatarUrl: strField('avatarUrl'),
          coverUrl: strField('coverUrl'),
        },
      };
    } catch (restErr) {
      console.warn('[ProfilePreview] REST lookup unavailable for handle:', cleanHandle, restErr);
      return { published: false };
    }
  };

  const injectNoIndexProfileHtml = (baseHtml: string): string => {
    const notFoundTitle = 'Profile not found | PROTON';
    const notFoundDesc = 'This public profile does not exist or is not published yet.';
    let html = baseHtml;
    html = setHtmlTitleTag(html, notFoundTitle);
    html = upsertHeadMetaTag(html, 'name', 'robots', 'noindex, nofollow');
    html = setOrRemoveCanonicalTag(html, null);
    html = upsertHeadMetaTag(html, 'name', 'description', notFoundDesc);
    html = upsertHeadMetaTag(html, 'property', 'og:type', 'website');
    html = removeHeadMetaTag(html, 'property', 'og:url');
    html = upsertHeadMetaTag(html, 'property', 'og:title', notFoundTitle);
    html = upsertHeadMetaTag(html, 'property', 'og:description', notFoundDesc);
    html = upsertHeadMetaTag(html, 'property', 'og:image', DEFAULT_PROFILE_PREVIEW_IMAGE);
    html = upsertHeadMetaTag(html, 'name', 'twitter:card', 'summary_large_image');
    html = removeHeadMetaTag(html, 'name', 'twitter:url');
    html = upsertHeadMetaTag(html, 'name', 'twitter:title', notFoundTitle);
    html = upsertHeadMetaTag(html, 'name', 'twitter:description', notFoundDesc);
    html = upsertHeadMetaTag(html, 'name', 'twitter:image', DEFAULT_PROFILE_PREVIEW_IMAGE);
    return html;
  };

  const injectPublishedProfileMetaToHtml = (params: {
    baseHtml: string;
    profile: PublicProfilePreviewMeta;
    canonicalUrl: string;
  }): string => {
    const { baseHtml, profile, canonicalUrl } = params;
    const cleanName = cleanProfileSingleLineText(profile.displayName, 80) || `@${profile.handle}`;
    const cleanHeadline = cleanProfileSingleLineText(profile.headline, 100);
    const localizedBio = resolveLocalizedPublicBio(
      {
        bio: profile.bio,
        bioKa: profile.bioKa,
        bioEn: profile.bioEn,
      },
      'en'
    );
    const cleanBio = cleanProfileSingleLineText(localizedBio.text, 165);

    const title = cleanHeadline
      ? `${cleanName} (@${profile.handle}) — ${cleanHeadline} | PROTON`
      : `${cleanName} (@${profile.handle}) | PROTON`;
    const description =
      cleanHeadline && cleanBio
        ? cleanProfileSingleLineText(`${cleanHeadline} — ${cleanBio}`, 170)
        : cleanHeadline || cleanBio || `Explore @${profile.handle}'s public professional profile on PROTON.`;
    const safeImage = pickSafeProfileHttpsImage(profile.coverUrl, profile.avatarUrl);

    let html = baseHtml;
    html = setHtmlTitleTag(html, title);
    html = upsertHeadMetaTag(html, 'name', 'robots', 'index, follow');
    html = setOrRemoveCanonicalTag(html, canonicalUrl);
    html = upsertHeadMetaTag(html, 'name', 'description', description);
    html = upsertHeadMetaTag(html, 'property', 'og:type', 'profile');
    html = upsertHeadMetaTag(html, 'property', 'og:url', canonicalUrl);
    html = upsertHeadMetaTag(html, 'property', 'og:title', title);
    html = upsertHeadMetaTag(html, 'property', 'og:description', description);
    html = upsertHeadMetaTag(html, 'property', 'og:image', safeImage);
    html = upsertHeadMetaTag(html, 'name', 'twitter:card', 'summary_large_image');
    html = upsertHeadMetaTag(html, 'name', 'twitter:url', canonicalUrl);
    html = upsertHeadMetaTag(html, 'name', 'twitter:title', title);
    html = upsertHeadMetaTag(html, 'name', 'twitter:description', description);
    html = upsertHeadMetaTag(html, 'name', 'twitter:image', safeImage);
    return html;
  };

  const handleProfilePreview: express.RequestHandler = async (req, res) => {
    const rawHandle =
      typeof req.params?.handle === 'string'
        ? req.params.handle
        : typeof req.query.handle === 'string'
          ? req.query.handle
          : '';
    const normalizedHandle = normalizePublicHandle(rawHandle);
    const baseHtml = loadBaseHtml();

    try {
      const lookup = await fetchPublicProfilePreview(normalizedHandle);
      if (!lookup.published) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res.status(200).send(injectNoIndexProfileHtml(baseHtml));
      }

      const rawHost = (req.get('x-forwarded-host') || req.get('host') || '').trim();
      const host = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost) ? rawHost : '';
      const runtimeOrigin = host ? `https://${host}` : undefined;
      const canonicalOrigin = resolveCanonicalOrigin({
        configuredOrigin: process.env.PUBLIC_SITE_URL,
        runtimeOrigin,
      });
      const canonicalUrl = `${canonicalOrigin}/u/${encodeURIComponent(lookup.profile.handle)}`;

      const html = injectPublishedProfileMetaToHtml({
        baseHtml,
        profile: lookup.profile,
        canonicalUrl,
      });

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
      return res.status(200).send(html);
    } catch (err) {
      console.error('[ProfilePreview] Error serving profile preview:', err);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      return res.status(200).send(injectNoIndexProfileHtml(baseHtml));
    }
  };

  apiRouter.get('/profile-preview', profilePreviewLimiter, handleProfilePreview);
  apiRouter.get('/u/:handle', profilePreviewLimiter, handleProfilePreview);

  // Public profile JSON lookup via Admin SDK so clients never read usernames/{handle} directly
  // and UIDs / unpublished handles are never exposed.
  const toTimestampMillis = (value: any): number => {
    if (!value) return 0;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value?.toMillis === 'function') return value.toMillis();
    if (typeof value?.seconds === 'number') return value.seconds * 1000;
    const parsed = Date.parse(String(value));
    return Number.isNaN(parsed) ? 0 : parsed;
  };

  apiRouter.get('/public-profile/:handle', profilePreviewLimiter, async (req, res) => {
    const rawHandle = typeof req.params?.handle === 'string' ? req.params.handle : '';
    const validation = validatePublicHandle(rawHandle);
    if (!validation.valid) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      return res.status(404).json({ error: 'Profile not found' });
    }
    const cleanHandle = validation.normalized;

    let dbAdmin: any;
    try {
      dbAdmin = await resolveFirestore();
    } catch {
      dbAdmin = null;
    }

    if (!dbAdmin || typeof dbAdmin.collection !== 'function') {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      return res.status(503).json({
        error: 'Public profile lookup is currently unavailable',
        code: 'profile/lookup-unavailable',
      });
    }

    try {
      const usernameSnap = await dbAdmin.collection('usernames').doc(cleanHandle).get();
      if (!usernameSnap?.exists) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res.status(404).json({ error: 'Profile not found' });
      }
      const usernameData = usernameSnap.data() || {};
      const uid = typeof usernameData.uid === 'string' ? usernameData.uid.trim() : '';
      if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res.status(404).json({ error: 'Profile not found' });
      }

      const profileSnap = await dbAdmin.collection('public_profiles').doc(uid).get();
      if (!profileSnap?.exists) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res.status(404).json({ error: 'Profile not found' });
      }

      const data = profileSnap.data() || {};
      if (data.isPublished !== true || data.handle !== cleanHandle) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res.status(404).json({ error: 'Profile not found' });
      }

      const showListings = data.showListings !== false;
      const showReviews = data.showReviews !== false;

      // Explicit public allowlist — never returns uid, createdAt, or updatedAt
      const publicProfile = {
        handle: cleanHandle,
        displayName: typeof data.displayName === 'string' ? data.displayName : '',
        headline: typeof data.headline === 'string' ? data.headline : '',
        professionKey: typeof data.professionKey === 'string' ? data.professionKey : 'other',
        bio: typeof data.bio === 'string' ? data.bio : '',
        ...(typeof data.bioKa === 'string' ? { bioKa: data.bioKa } : {}),
        ...(typeof data.bioEn === 'string' ? { bioEn: data.bioEn } : {}),
        location: typeof data.location === 'string' ? data.location : '',
        avatarUrl: typeof data.avatarUrl === 'string' ? data.avatarUrl : '',
        coverUrl: typeof data.coverUrl === 'string' ? data.coverUrl : '',
        skills: Array.isArray(data.skills)
          ? data.skills.filter((s: unknown) => typeof s === 'string').slice(0, 12)
          : [],
        portfolioItems: Array.isArray(data.portfolioItems)
          ? data.portfolioItems.slice(0, 12)
          : [],
        contacts:
          data.contacts && typeof data.contacts === 'object' && !Array.isArray(data.contacts)
            ? data.contacts
            : {},
        enabledContacts:
          data.enabledContacts &&
          typeof data.enabledContacts === 'object' &&
          !Array.isArray(data.enabledContacts)
            ? data.enabledContacts
            : {},
        availability: typeof data.availability === 'string' ? data.availability : 'available',
        themePreset: typeof data.themePreset === 'string' ? data.themePreset : 'minimal',
        isPublished: true,
        showListings,
        showReviews,
      };

      const listings: any[] = [];
      let listingsError = false;
      if (showListings) {
        try {
          const listingsCol = dbAdmin.collection('listings');
          if (typeof listingsCol?.where === 'function') {
            const snap = await listingsCol.where('sellerId', '==', uid).limit(24).get();
            const rawDocs = Array.isArray(snap?.docs) ? snap.docs : [];
            const mapped = rawDocs
              .map((d: any) => {
                const ld = d.data() || {};
                const createdMs = toTimestampMillis(ld.createdAt);
                return {
                  id: d.id,
                  sellerId: '',
                  title: typeof ld.title === 'string' ? ld.title : '',
                  ...(typeof ld.description === 'string' ? { description: ld.description } : {}),
                  ...(typeof ld.price === 'number' ? { price: ld.price } : {}),
                  ...(typeof ld.currency === 'string' ? { currency: ld.currency } : {}),
                  ...(typeof ld.priceUnspecified === 'boolean' ? { priceUnspecified: ld.priceUnspecified } : {}),
                  ...(typeof ld.isNegotiable === 'boolean' ? { isNegotiable: ld.isNegotiable } : {}),
                  ...(typeof ld.category === 'string' ? { category: ld.category } : {}),
                  ...(typeof ld.listingType === 'string' ? { listingType: ld.listingType } : {}),
                  ...(typeof ld.status === 'string' ? { status: ld.status } : {}),
                  ...(Array.isArray(ld.images) ? { images: ld.images } : {}),
                  ...(typeof ld.image === 'string' ? { image: ld.image } : {}),
                  ...(typeof ld.imageUrl === 'string' ? { imageUrl: ld.imageUrl } : {}),
                  ...(typeof ld.location === 'string' ? { location: ld.location } : {}),
                  ...(createdMs > 0 ? { createdAt: createdMs } : {}),
                };
              })
              .filter((item: any) => !item.status || item.status === 'active')
              .sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));
            listings.push(...mapped.slice(0, 24));
          }
        } catch (err) {
          console.error('[PublicProfileLookup] Failed to fetch listings:', err);
          listingsError = true;
        }
      }

      const reviews: any[] = [];
      let reviewStats = { count: 0, average: 0, isTruncated: false };
      let reviewsError = false;
      if (showReviews) {
        try {
          const reviewsCol = dbAdmin.collection('seller_reviews');
          if (typeof reviewsCol?.where === 'function') {
            const safeAggregateLimit = 300;
            const snap = await reviewsCol.where('sellerId', '==', uid).limit(safeAggregateLimit).get();
            const rawDocs = Array.isArray(snap?.docs) ? snap.docs : [];
            const mapped = rawDocs
              .map((d: any) => {
                const rd = d.data() || {};
                const createdMs = toTimestampMillis(rd.createdAt);
                return {
                  id: d.id,
                  sellerId: '',
                  ...(typeof rd.buyerName === 'string' ? { buyerName: rd.buyerName } : {}),
                  ...(typeof rd.buyerAvatar === 'string' ? { buyerAvatar: rd.buyerAvatar } : {}),
                  ...(typeof rd.listingId === 'string' ? { listingId: rd.listingId } : {}),
                  ...(typeof rd.listingTitle === 'string' ? { listingTitle: rd.listingTitle } : {}),
                  rating: typeof rd.rating === 'number' ? rd.rating : 0,
                  ...(typeof rd.text === 'string' ? { text: rd.text } : {}),
                  ...(typeof rd.comment === 'string' ? { comment: rd.comment } : {}),
                  ...(createdMs > 0 ? { createdAt: createdMs } : {}),
                };
              })
              .sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));

            let sum = 0;
            let validCount = 0;
            for (const r of mapped) {
              if (typeof r.rating === 'number' && Number.isFinite(r.rating) && r.rating >= 1 && r.rating <= 5) {
                sum += r.rating;
                validCount += 1;
              }
            }
            reviewStats = {
              count: validCount,
              average: validCount > 0 ? Math.round((sum / validCount) * 10) / 10 : 0,
              isTruncated: rawDocs.length >= safeAggregateLimit,
            };
            reviews.push(...mapped.slice(0, 24));
          }
        } catch (err) {
          console.error('[PublicProfileLookup] Failed to fetch reviews:', err);
          reviewsError = true;
        }
      }

      res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=120');
      return res.status(200).json({
        profile: publicProfile,
        listings,
        listingsError,
        reviews,
        reviewStats,
        reviewsError,
      });
    } catch (err) {
      console.error('[PublicProfileLookup] Error resolving handle:', cleanHandle, err);
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      return res.status(503).json({
        error: 'Public profile lookup is currently unavailable',
        code: 'profile/lookup-unavailable',
      });
    }
  });

  // Mount apiRouter both with and without "/api" prefix for seamless routing
  // whether called as /api/xxx or rewritten directly to /xxx
  app.use("/api", apiRouter);
  app.use(apiRouter);

  // Explicit JSON 404 catch-all for /api routes to prevent falling through to SPA index.html
  app.use("/api", (req, res) => {
    res.status(404).json({
      error: "Not Found",
      message: `API endpoint not found: ${req.method} /api${req.path}`,
      path: `/api${req.path}`
    });
  });

  // Global Express error handler preventing unhandled process crashes and internal error leakage
  app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) {
      return;
    }

    if (err?.type === 'entity.too.large' || err?.status === 413) {
      return res.status(413).json({
        error: "Request payload exceeds maximum allowed size.",
        code: "gemini/payload-too-large",
      });
    }

    if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && (err as any)?.status === 400)) {
      return res.status(400).json({
        error: "Malformed JSON request body.",
        code: "gemini/invalid-body",
      });
    }

    const safeStatus = typeof err?.status === "number" && err.status >= 400 && err.status < 500 ? err.status : 500;
    const rawMsg = typeof err?.message === "string" ? err.message : "Unexpected server error";
    const safeLogMsg = rawMsg
      .replace(/AIza[0-9A-Za-z\-_]{15,}/g, "[REDACTED_API_KEY]")
      .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
      .substring(0, 200);
    console.error(`[ServerError ${req.method} ${req.path}]:`, safeLogMsg);

    return res.status(safeStatus).json({
      error: safeStatus < 500 ? "Bad Request" : "Server Error",
      message: safeStatus < 500 ? "Invalid request." : "An unexpected error occurred",
    });
  });

  return app;
}

const app = createApiApp();
export default app;
