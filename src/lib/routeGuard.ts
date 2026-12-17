export const PENDING_AUTH_REDIRECT_KEY = 'proton_pending_auth_route';
export const LAST_ROUTE_STORAGE_KEY = 'proton_last_route';

const PUBLIC_EXACT_PATHS = new Set<string>(['/']);
const PUBLIC_PREFIX_PATHS = ['/market-hub', '/market', '/clips', '/reels', '/u'] as const;

export type RouteAccessStatus = 'loading' | 'allow' | 'redirect_auth';

export interface RouteAccessDecision {
  status: RouteAccessStatus;
  isPublic: boolean;
  redirectTo?: '/';
  intendedUrl?: string | null;
}

/**
 * Extracts and normalizes only the pathname portion from a raw path/URL fragment.
 * Rejects protocol-relative ('//...') or backslash ('/\...') patterns by returning empty string.
 */
function extractSafePathname(rawPath: string | null | undefined): string {
  if (typeof rawPath !== 'string') return '';
  const trimmed = rawPath.trim();
  if (!trimmed || !trimmed.startsWith('/')) return '';
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return '';

  const qIdx = trimmed.indexOf('?');
  const hIdx = trimmed.indexOf('#');
  let cutIdx = trimmed.length;
  if (qIdx !== -1) cutIdx = Math.min(cutIdx, qIdx);
  if (hIdx !== -1) cutIdx = Math.min(cutIdx, hIdx);

  const pathOnly = trimmed.slice(0, cutIdx);
  if (pathOnly.length > 1 && pathOnly.endsWith('/')) {
    return pathOnly.slice(0, -1);
  }
  return pathOnly || '/';
}

/**
 * Strict allowlist for public routes accessible to unauthenticated guests (!user).
 * Fail-closed: every other path (including private workspace routes and unknown paths)
 * is considered protected.
 */
export function isPublicRoutePathname(rawPathname: string): boolean {
  const pathname = extractSafePathname(rawPathname);
  if (!pathname) return false;
  if (PUBLIC_EXACT_PATHS.has(pathname)) return true;

  for (const prefix of PUBLIC_PREFIX_PATHS) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

export function isProtectedRoutePathname(rawPathname: string): boolean {
  return !isPublicRoutePathname(rawPathname);
}

/**
 * Sanitizes internal redirect targets to prevent open redirects or malformed paths.
 */
export function sanitizeInternalRedirectPath(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return null;
  }
  if (/[\r\n\0]/.test(trimmed)) return null;
  if (/^\/[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return null;

  const pathname = extractSafePathname(trimmed);
  if (!pathname) return null;
  return trimmed;
}

/**
 * Core route authorization decision used before rendering workspace UI.
 * Never redirects while Firebase Auth initialization is still pending.
 */
export function evaluateRouteAccess(params: {
  pathname: string;
  search?: string;
  hash?: string;
  authInitialized: boolean;
  isAuthenticated: boolean;
}): RouteAccessDecision {
  const isPublic = isPublicRoutePathname(params.pathname);

  if (!params.authInitialized) {
    return {
      status: 'loading',
      isPublic,
    };
  }

  if (isPublic || params.isAuthenticated) {
    return {
      status: 'allow',
      isPublic,
    };
  }

  const candidateUrl = `${params.pathname}${params.search || ''}${params.hash || ''}`;
  return {
    status: 'redirect_auth',
    isPublic: false,
    redirectTo: '/',
    intendedUrl: sanitizeInternalRedirectPath(candidateUrl),
  };
}

export function resolveHomeNavigationTarget(isAuthenticated: boolean): '/' | '/dashboard' {
  return isAuthenticated ? '/dashboard' : '/';
}

export function shouldPersistLastRoute(pathname: string, isAuthenticated: boolean): boolean {
  if (!isAuthenticated) return false;
  const safePath = extractSafePathname(pathname);
  return Boolean(safePath) && safePath !== '/';
}

export function resolvePostAuthTarget(params: {
  pendingAuthRedirect?: string | null;
  lastRoute?: string | null;
}): string {
  const pending = sanitizeInternalRedirectPath(params.pendingAuthRedirect);
  if (pending && extractSafePathname(pending) !== '/') {
    return pending;
  }

  const last = sanitizeInternalRedirectPath(params.lastRoute);
  if (last && extractSafePathname(last) !== '/') {
    return last;
  }

  return '/dashboard';
}

function getSessionStorageSafe(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function savePendingAuthRedirect(rawUrl: string | null | undefined, storage?: Storage | null): string | null {
  const safe = sanitizeInternalRedirectPath(rawUrl);
  if (!safe) return null;
  const pathname = extractSafePathname(safe);
  if (!isProtectedRoutePathname(pathname)) return null;

  const targetStorage = storage ?? getSessionStorageSafe();
  if (targetStorage) {
    try {
      targetStorage.setItem(PENDING_AUTH_REDIRECT_KEY, safe);
    } catch {
      // Ignore storage access errors in restricted browsers
    }
  }
  return safe;
}

export function peekPendingAuthRedirect(storage?: Storage | null): string | null {
  const targetStorage = storage ?? getSessionStorageSafe();
  if (!targetStorage) return null;
  try {
    const raw = targetStorage.getItem(PENDING_AUTH_REDIRECT_KEY);
    return sanitizeInternalRedirectPath(raw);
  } catch {
    return null;
  }
}

export function consumePendingAuthRedirect(storage?: Storage | null): string | null {
  const targetStorage = storage ?? getSessionStorageSafe();
  if (!targetStorage) return null;
  try {
    const raw = targetStorage.getItem(PENDING_AUTH_REDIRECT_KEY);
    targetStorage.removeItem(PENDING_AUTH_REDIRECT_KEY);
    const safe = sanitizeInternalRedirectPath(raw);
    if (!safe) return null;
    return extractSafePathname(safe) !== '/' ? safe : null;
  } catch {
    return null;
  }
}

export function clearPendingAuthRedirect(storage?: Storage | null): void {
  const targetStorage = storage ?? getSessionStorageSafe();
  if (!targetStorage) return;
  try {
    targetStorage.removeItem(PENDING_AUTH_REDIRECT_KEY);
  } catch {
    // Ignore storage access errors
  }
}
