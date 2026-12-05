import type {
  PortfolioItem,
  ProfessionKey,
  PublicProfile,
  PublicProfileAvailability,
  PublicProfileContacts,
  PublicProfileThemePreset,
} from '../types';

/**
 * Strictly 3–30 chars: lowercase ASCII letters, digits, underscore, hyphen.
 * Dots (`.`) are intentionally forbidden because vercel.json & server.ts treat
 * dotted paths as static file extensions and return 404.
 */
export const PUBLIC_PROFILE_HANDLE_MIN_LENGTH = 3;
export const PUBLIC_PROFILE_HANDLE_MAX_LENGTH = 30;
export const PUBLIC_PROFILE_HANDLE_REGEX = /^[a-z0-9_-]{3,30}$/;

export const MAX_PUBLIC_SKILLS = 12;
export const MAX_PORTFOLIO_ITEMS = 12;

export const PROFESSION_KEYS: readonly ProfessionKey[] = [
  'designer',
  'developer',
  'marketer',
  'photographer',
  'videographer',
  'copywriter',
  'consultant',
  'tutor',
  'craftsman',
  'business',
  'other',
] as const;

export const PUBLIC_PROFILE_THEMES: readonly PublicProfileThemePreset[] = [
  'minimal',
  'editorial',
  'dark-studio',
  'emerald',
] as const;

export const PUBLIC_PROFILE_AVAILABILITIES: readonly PublicProfileAvailability[] = [
  'available',
  'busy',
  'unavailable',
] as const;

/**
 * Kept strictly in sync with `isReservedPublicHandle()` in `firestore.rules`.
 */
export const RESERVED_PUBLIC_HANDLES_LIST = [
  'admin',
  'administrator',
  'api',
  'app',
  'auth',
  'about',
  'account',
  'accounts',
  'billing',
  'blueprints',
  'business',
  'business-hub',
  'clips',
  'commercial',
  'compute',
  'contact',
  'copywriting',
  'creative-studio',
  'dashboard',
  'docs',
  'documentation',
  'explore',
  'finance',
  'help',
  'home',
  'image',
  'images',
  'index',
  'landing',
  'legal',
  'login',
  'logout',
  'market',
  'market-hub',
  'me',
  'messages',
  'mod',
  'moderator',
  'null',
  'official',
  'organizer',
  'personas',
  'pricing',
  'privacy',
  'profile',
  'profiles',
  'proton',
  'reels',
  'register',
  'root',
  'search',
  'security',
  'settings',
  'signin',
  'signup',
  'sitemap',
  'static',
  'status',
  'studio',
  'support',
  'system',
  'terms',
  'translator',
  'undefined',
  'user',
  'users',
  'u',
  'verify',
  'workflows',
  'workspace',
  'www',
] as const;

export const RESERVED_PUBLIC_HANDLES = new Set<string>(RESERVED_PUBLIC_HANDLES_LIST);

export type PublicHandleValidationError =
  | 'empty'
  | 'too_short'
  | 'too_long'
  | 'dot_not_allowed'
  | 'invalid_chars'
  | 'reserved';

export interface PublicHandleValidationResult {
  valid: boolean;
  normalized: string;
  error?: PublicHandleValidationError;
}

export function normalizePublicHandle(raw: string): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function isReservedPublicHandle(raw: string): boolean {
  const normalized = normalizePublicHandle(raw);
  return RESERVED_PUBLIC_HANDLES.has(normalized);
}

export function validatePublicHandle(raw: string): PublicHandleValidationResult {
  const normalized = normalizePublicHandle(raw);

  if (!normalized) {
    return { valid: false, normalized, error: 'empty' };
  }
  if (normalized.includes('.')) {
    return { valid: false, normalized, error: 'dot_not_allowed' };
  }
  if (normalized.length < PUBLIC_PROFILE_HANDLE_MIN_LENGTH) {
    return { valid: false, normalized, error: 'too_short' };
  }
  if (normalized.length > PUBLIC_PROFILE_HANDLE_MAX_LENGTH) {
    return { valid: false, normalized, error: 'too_long' };
  }
  if (!PUBLIC_PROFILE_HANDLE_REGEX.test(normalized)) {
    return { valid: false, normalized, error: 'invalid_chars' };
  }
  if (RESERVED_PUBLIC_HANDLES.has(normalized)) {
    return { valid: false, normalized, error: 'reserved' };
  }

  return { valid: true, normalized };
}

/**
 * Extracts a single-segment `/u/{handle}` from a URL pathname.
 * Returns `null` if the pathname is not a `/u/...` route or has extra segments.
 * Does NOT auto-strip invalid characters so callers can distinguish invalid vs non-profile routes.
 */
export function extractPublicHandleFromPathname(pathname: string): string | null {
  if (typeof pathname !== 'string') return null;
  const collapsed = pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  if (!collapsed.startsWith('/u/')) return null;

  const rest = collapsed.slice('/u/'.length);
  if (!rest || rest.includes('/')) return null;

  try {
    return decodeURIComponent(rest).trim().toLowerCase();
  } catch {
    return null;
  }
}

export function isPublicProfilePathname(pathname: string): boolean {
  if (typeof pathname !== 'string') return false;
  const collapsed = pathname.replace(/\/{2,}/g, '/');
  return collapsed === '/u' || collapsed.startsWith('/u/');
}

export function sanitizePublicExternalUrl(raw?: string | null, maxLength = 300): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLength) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return parsed.toString().slice(0, maxLength);
  } catch {
    return '';
  }
}

export type PublicProfileWriteInput = Omit<PublicProfile, 'uid' | 'createdAt' | 'updatedAt'>;

const CONTACT_URL_KEYS: readonly (keyof PublicProfileContacts)[] = [
  'website',
  'instagram',
  'linkedin',
  'facebook',
  'behance',
  'github',
];

export function sanitizePublicProfileContacts(
  raw?: PublicProfileContacts | null
): PublicProfileContacts {
  const result: PublicProfileContacts = {};
  if (!raw || typeof raw !== 'object') return result;

  for (const key of CONTACT_URL_KEYS) {
    const cleaned = sanitizePublicExternalUrl(raw[key], 300);
    if (cleaned) {
      result[key] = cleaned;
    }
  }

  if (typeof raw.email === 'string') {
    const email = raw.email.trim().slice(0, 120);
    if (email) result.email = email;
  }
  if (typeof raw.phone === 'string') {
    const phone = raw.phone.trim().slice(0, 40);
    if (phone) result.phone = phone;
  }
  if (typeof raw.whatsapp === 'string') {
    const whatsapp = raw.whatsapp.trim().slice(0, 40);
    if (whatsapp) result.whatsapp = whatsapp;
  }
  if (typeof raw.telegram === 'string') {
    const telegram = raw.telegram.trim().slice(0, 100);
    if (telegram) result.telegram = telegram;
  }

  return result;
}

export function sanitizePortfolioItems(raw?: PortfolioItem[] | null): PortfolioItem[] {
  if (!Array.isArray(raw)) return [];
  const items: PortfolioItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const title = typeof entry.title === 'string' ? entry.title.trim().slice(0, 120) : '';
    if (!title) continue;
    const id =
      typeof entry.id === 'string' && entry.id.trim()
        ? entry.id.trim().slice(0, 64)
        : `item_${items.length + 1}`;
    const item: PortfolioItem = { id, title };
    if (typeof entry.description === 'string' && entry.description.trim()) {
      item.description = entry.description.trim().slice(0, 500);
    }
    const imageUrl = sanitizePublicExternalUrl(entry.imageUrl, 2000);
    if (imageUrl) item.imageUrl = imageUrl;
    const externalUrl = sanitizePublicExternalUrl(entry.externalUrl, 500);
    if (externalUrl) item.externalUrl = externalUrl;
    if (typeof entry.category === 'string' && entry.category.trim()) {
      item.category = entry.category.trim().slice(0, 60);
    }
    items.push(item);
    if (items.length >= MAX_PORTFOLIO_ITEMS) break;
  }
  return items;
}

export function sanitizePublicProfileInput(
  input: PublicProfileWriteInput
): PublicProfileWriteInput {
  const validation = validatePublicHandle(input.handle);
  if (!validation.valid) {
    throw new Error(`Invalid public handle: ${validation.error}`);
  }

  const displayName = (typeof input.displayName === 'string' ? input.displayName : '')
    .trim()
    .slice(0, 100);
  if (!displayName) {
    throw new Error('Display name is required');
  }

  const professionKey: ProfessionKey = PROFESSION_KEYS.includes(input.professionKey)
    ? input.professionKey
    : 'other';
  const availability: PublicProfileAvailability = PUBLIC_PROFILE_AVAILABILITIES.includes(
    input.availability
  )
    ? input.availability
    : 'available';
  const themePreset: PublicProfileThemePreset = PUBLIC_PROFILE_THEMES.includes(input.themePreset)
    ? input.themePreset
    : 'minimal';

  const skills: string[] = [];
  if (Array.isArray(input.skills)) {
    const seen = new Set<string>();
    for (const s of input.skills) {
      if (typeof s !== 'string') continue;
      const clean = s.trim().slice(0, 40);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      skills.push(clean);
      if (skills.length >= MAX_PUBLIC_SKILLS) break;
    }
  }

  return {
    handle: validation.normalized,
    displayName,
    headline: (typeof input.headline === 'string' ? input.headline : '').trim().slice(0, 140),
    professionKey,
    bio: (typeof input.bio === 'string' ? input.bio : '').trim().slice(0, 1500),
    location: (typeof input.location === 'string' ? input.location : '').trim().slice(0, 100),
    avatarUrl: sanitizePublicExternalUrl(input.avatarUrl, 2000),
    coverUrl: sanitizePublicExternalUrl(input.coverUrl, 2000),
    skills,
    portfolioItems: sanitizePortfolioItems(input.portfolioItems),
    contacts: sanitizePublicProfileContacts(input.contacts),
    availability,
    themePreset,
    isPublished: Boolean(input.isPublished),
    showListings: input.showListings !== false,
    showReviews: input.showReviews !== false,
  };
}
