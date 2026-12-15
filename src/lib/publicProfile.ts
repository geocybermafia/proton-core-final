import type {
  PortfolioItem,
  ProfessionKey,
  PublicProfile,
  PublicProfileAvailability,
  PublicProfileContactKey,
  PublicProfileContacts,
  PublicProfileEnabledContacts,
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
  'magnifier',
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

  const result: PublicProfileWriteInput = {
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

  if (typeof input.bioKa === 'string') {
    result.bioKa = input.bioKa.trim().slice(0, 1500);
  }
  if (typeof input.bioEn === 'string') {
    result.bioEn = input.bioEn.trim().slice(0, 1500);
  }
  if (input.enabledContacts && typeof input.enabledContacts === 'object') {
    const cleanEnabled: PublicProfileEnabledContacts = {};
    for (const key of PUBLIC_PROFILE_CONTACT_KEYS) {
      if (typeof input.enabledContacts[key] === 'boolean') {
        cleanEnabled[key] = input.enabledContacts[key];
      }
    }
    result.enabledContacts = cleanEnabled;
  }

  return result;
}

export const PUBLIC_PROFILE_CONTACT_KEYS: readonly PublicProfileContactKey[] = [
  'website',
  'email',
  'phone',
  'whatsapp',
  'telegram',
  'instagram',
  'linkedin',
  'facebook',
  'behance',
  'github',
] as const;

export const PROFESSION_LABELS: Record<ProfessionKey, { ka: string; en: string }> = {
  designer: { ka: 'დიზაინერი', en: 'Designer' },
  developer: { ka: 'დეველოპერი', en: 'Developer' },
  marketer: { ka: 'მარკეტერი', en: 'Marketer' },
  photographer: { ka: 'ფოტოგრაფი', en: 'Photographer' },
  videographer: { ka: 'ვიდეოგრაფი', en: 'Videographer' },
  copywriter: { ka: 'კოპირაიტერი', en: 'Copywriter' },
  consultant: { ka: 'კონსულტანტი', en: 'Consultant' },
  tutor: { ka: 'მენტორი / რეპეტიტორი', en: 'Tutor & Mentor' },
  craftsman: { ka: 'ოსტატი / ხელოვანი', en: 'Craftsman' },
  business: { ka: 'ბიზნესი / სტუდია', en: 'Business / Studio' },
  other: { ka: 'სპეციალისტი', en: 'Specialist' },
};

export const AVAILABILITY_LABELS: Record<PublicProfileAvailability, { ka: string; en: string }> = {
  available: { ka: 'ხელმისაწვდომია', en: 'Available for work' },
  busy: { ka: 'დაკავებულია', en: 'Limited availability' },
  unavailable: { ka: 'მიუწვდომელია', en: 'Unavailable' },
};

export interface LocalizedBioResult {
  text: string;
  activeLanguage: 'ka' | 'en';
  hasKa: boolean;
  hasEn: boolean;
  hasBilingualPair: boolean;
}

/**
 * Resolves the display bio for Georgian or English with graceful fallback to legacy `bio`.
 */
export function resolveLocalizedPublicBio(
  profile: Pick<PublicProfile, 'bio' | 'bioKa' | 'bioEn'>,
  preferredLanguage: 'ka' | 'en'
): LocalizedBioResult {
  const bioKa = typeof profile.bioKa === 'string' ? profile.bioKa.trim() : '';
  const bioEn = typeof profile.bioEn === 'string' ? profile.bioEn.trim() : '';
  const fallbackBio = typeof profile.bio === 'string' ? profile.bio.trim() : '';

  const hasKa = Boolean(bioKa);
  const hasEn = Boolean(bioEn);
  const hasBilingualPair = hasKa && hasEn && bioKa !== bioEn;

  if (preferredLanguage === 'ka') {
    if (bioKa) return { text: bioKa, activeLanguage: 'ka', hasKa, hasEn, hasBilingualPair };
    if (fallbackBio) return { text: fallbackBio, activeLanguage: 'ka', hasKa, hasEn, hasBilingualPair };
    if (bioEn) return { text: bioEn, activeLanguage: 'en', hasKa, hasEn, hasBilingualPair };
    return { text: '', activeLanguage: 'ka', hasKa, hasEn, hasBilingualPair };
  }

  if (bioEn) return { text: bioEn, activeLanguage: 'en', hasKa, hasEn, hasBilingualPair };
  if (fallbackBio) return { text: fallbackBio, activeLanguage: 'en', hasKa, hasEn, hasBilingualPair };
  if (bioKa) return { text: bioKa, activeLanguage: 'ka', hasKa, hasEn, hasBilingualPair };
  return { text: '', activeLanguage: 'en', hasKa, hasEn, hasBilingualPair };
}

export interface SafePublicContactLink {
  key: PublicProfileContactKey;
  href: string;
  labelKa: string;
  labelEn: string;
  isExternal: boolean;
}

const CONTACT_CHANNEL_LABELS: Record<PublicProfileContactKey, { ka: string; en: string }> = {
  website: { ka: 'ვებსაიტი', en: 'Website' },
  email: { ka: 'ელფოსტა', en: 'Email' },
  phone: { ka: 'დარეკვა', en: 'Call' },
  whatsapp: { ka: 'WhatsApp', en: 'WhatsApp' },
  telegram: { ka: 'Telegram', en: 'Telegram' },
  instagram: { ka: 'Instagram', en: 'Instagram' },
  linkedin: { ka: 'LinkedIn', en: 'LinkedIn' },
  facebook: { ka: 'Facebook', en: 'Facebook' },
  behance: { ka: 'Behance', en: 'Behance' },
  github: { ka: 'GitHub', en: 'GitHub' },
};

const SAFE_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const SAFE_TELEGRAM_USERNAME_REGEX = /^[a-zA-Z0-9_]{5,32}$/;

/**
 * Returns ONLY user-enabled, non-empty, strictly validated contact links.
 * Any channel with `enabledContacts[key] === false` is NEVER returned.
 */
export function getEnabledPublicContactLinks(
  contacts?: PublicProfileContacts | null,
  enabledContacts?: PublicProfileEnabledContacts | null
): SafePublicContactLink[] {
  if (!contacts || typeof contacts !== 'object') return [];
  const links: SafePublicContactLink[] = [];

  for (const key of PUBLIC_PROFILE_CONTACT_KEYS) {
    if (enabledContacts && enabledContacts[key] === false) {
      continue;
    }

    const raw = contacts[key];
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const labels = CONTACT_CHANNEL_LABELS[key];

    if (
      key === 'website' ||
      key === 'instagram' ||
      key === 'linkedin' ||
      key === 'facebook' ||
      key === 'behance' ||
      key === 'github'
    ) {
      const safeUrl = sanitizePublicExternalUrl(trimmed, 300);
      if (!safeUrl) continue;
      links.push({
        key,
        href: safeUrl,
        labelKa: labels.ka,
        labelEn: labels.en,
        isExternal: true,
      });
      continue;
    }

    if (key === 'email') {
      if (trimmed.length > 120 || !SAFE_EMAIL_REGEX.test(trimmed)) continue;
      links.push({
        key,
        href: `mailto:${trimmed}`,
        labelKa: labels.ka,
        labelEn: labels.en,
        isExternal: false,
      });
      continue;
    }

    if (key === 'phone') {
      if (trimmed.length > 40) continue;
      const hasPlus = trimmed.startsWith('+');
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 16) continue;
      links.push({
        key,
        href: `tel:${hasPlus ? '+' : ''}${digits}`,
        labelKa: labels.ka,
        labelEn: labels.en,
        isExternal: false,
      });
      continue;
    }

    if (key === 'whatsapp') {
      if (trimmed.length > 40) continue;
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        const safeUrl = sanitizePublicExternalUrl(trimmed, 40);
        if (!safeUrl) continue;
        try {
          const parsed = new URL(safeUrl);
          if (parsed.hostname !== 'wa.me' && !parsed.hostname.endsWith('.whatsapp.com') && parsed.hostname !== 'whatsapp.com') {
            continue;
          }
          links.push({
            key,
            href: safeUrl,
            labelKa: labels.ka,
            labelEn: labels.en,
            isExternal: true,
          });
        } catch {
          continue;
        }
      } else {
        const digits = trimmed.replace(/\D/g, '');
        if (digits.length < 7 || digits.length > 15) continue;
        links.push({
          key,
          href: `https://wa.me/${digits}`,
          labelKa: labels.ka,
          labelEn: labels.en,
          isExternal: true,
        });
      }
      continue;
    }

    if (key === 'telegram') {
      if (trimmed.length > 100) continue;
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        const safeUrl = sanitizePublicExternalUrl(trimmed, 100);
        if (!safeUrl) continue;
        try {
          const parsed = new URL(safeUrl);
          if (parsed.hostname !== 't.me' && parsed.hostname !== 'telegram.me') {
            continue;
          }
          links.push({
            key,
            href: safeUrl,
            labelKa: labels.ka,
            labelEn: labels.en,
            isExternal: true,
          });
        } catch {
          continue;
        }
      } else {
        const username = trimmed.replace(/^@+/, '');
        if (!SAFE_TELEGRAM_USERNAME_REGEX.test(username)) continue;
        links.push({
          key,
          href: `https://t.me/${username}`,
          labelKa: labels.ka,
          labelEn: labels.en,
          isExternal: true,
        });
      }
    }
  }

  return links;
}

export interface PublicProfileCompleteness {
  isComplete: boolean;
  missingFields: ('headline' | 'bio' | 'contacts' | 'skills' | 'portfolio')[];
}

export function evaluatePublicProfileCompleteness(
  profile: PublicProfile
): PublicProfileCompleteness {
  const missingFields: PublicProfileCompleteness['missingFields'] = [];
  if (!profile.headline?.trim()) missingFields.push('headline');
  if (!profile.bio?.trim() && !profile.bioKa?.trim() && !profile.bioEn?.trim()) {
    missingFields.push('bio');
  }
  if (getEnabledPublicContactLinks(profile.contacts, profile.enabledContacts).length === 0) {
    missingFields.push('contacts');
  }
  if (!Array.isArray(profile.skills) || profile.skills.length === 0) {
    missingFields.push('skills');
  }
  if (!Array.isArray(profile.portfolioItems) || profile.portfolioItems.length === 0) {
    missingFields.push('portfolio');
  }

  return {
    isComplete: missingFields.length === 0,
    missingFields,
  };
}

export const THEME_PRESET_LABELS: Record<
  PublicProfileThemePreset,
  { ka: string; en: string; descKa: string; descEn: string }
> = {
  minimal: {
    ka: 'მინიმალური',
    en: 'Minimal',
    descKa: 'სუფთა PROTON აქცენტი',
    descEn: 'Clean PROTON accent',
  },
  editorial: {
    ka: 'რედაქციული',
    en: 'Editorial',
    descKa: 'რბილი მეორადი ტონი',
    descEn: 'Soft secondary tone',
  },
  'dark-studio': {
    ka: 'მუქი სტუდია',
    en: 'Dark Studio',
    descKa: 'ნეიტრალური გრაფიტი',
    descEn: 'Neutral graphite',
  },
  emerald: {
    ka: 'ზურმუხტი',
    en: 'Emerald',
    descKa: 'მწვანე პროფესიული ტონი',
    descEn: 'Fresh emerald tone',
  },
};

export interface PublicContactChannelMeta {
  key: PublicProfileContactKey;
  labelKa: string;
  labelEn: string;
  placeholderKa: string;
  placeholderEn: string;
  kind: 'url' | 'email' | 'phone' | 'whatsapp' | 'telegram';
  maxLength: number;
}

export const PUBLIC_CONTACT_CHANNEL_META: readonly PublicContactChannelMeta[] = [
  {
    key: 'website',
    labelKa: 'ვებსაიტი',
    labelEn: 'Website',
    placeholderKa: 'https://example.com',
    placeholderEn: 'https://example.com',
    kind: 'url',
    maxLength: 300,
  },
  {
    key: 'email',
    labelKa: 'საჯარო ელფოსტა',
    labelEn: 'Public Email',
    placeholderKa: 'hello@example.com',
    placeholderEn: 'hello@example.com',
    kind: 'email',
    maxLength: 120,
  },
  {
    key: 'phone',
    labelKa: 'ტელეფონი',
    labelEn: 'Phone',
    placeholderKa: '+995 555 00 00 00',
    placeholderEn: '+995 555 00 00 00',
    kind: 'phone',
    maxLength: 40,
  },
  {
    key: 'whatsapp',
    labelKa: 'WhatsApp',
    labelEn: 'WhatsApp',
    placeholderKa: '+995555000000 ან https://wa.me/...',
    placeholderEn: '+995555000000 or https://wa.me/...',
    kind: 'whatsapp',
    maxLength: 40,
  },
  {
    key: 'telegram',
    labelKa: 'Telegram',
    labelEn: 'Telegram',
    placeholderKa: '@username ან https://t.me/username',
    placeholderEn: '@username or https://t.me/username',
    kind: 'telegram',
    maxLength: 100,
  },
  {
    key: 'instagram',
    labelKa: 'Instagram',
    labelEn: 'Instagram',
    placeholderKa: 'https://instagram.com/username',
    placeholderEn: 'https://instagram.com/username',
    kind: 'url',
    maxLength: 300,
  },
  {
    key: 'linkedin',
    labelKa: 'LinkedIn',
    labelEn: 'LinkedIn',
    placeholderKa: 'https://linkedin.com/in/username',
    placeholderEn: 'https://linkedin.com/in/username',
    kind: 'url',
    maxLength: 300,
  },
  {
    key: 'facebook',
    labelKa: 'Facebook',
    labelEn: 'Facebook',
    placeholderKa: 'https://facebook.com/username',
    placeholderEn: 'https://facebook.com/username',
    kind: 'url',
    maxLength: 300,
  },
  {
    key: 'behance',
    labelKa: 'Behance',
    labelEn: 'Behance',
    placeholderKa: 'https://behance.net/username',
    placeholderEn: 'https://behance.net/username',
    kind: 'url',
    maxLength: 300,
  },
  {
    key: 'github',
    labelKa: 'GitHub',
    labelEn: 'GitHub',
    placeholderKa: 'https://github.com/username',
    placeholderEn: 'https://github.com/username',
    kind: 'url',
    maxLength: 300,
  },
] as const;

export function getHandleValidationMessage(
  reason: PublicHandleValidationError | 'taken' | 'owned_by_self' | undefined,
  lang: 'ka' | 'en'
): string {
  const isKa = lang === 'ka';
  switch (reason) {
    case 'empty':
      return isKa ? 'მიუთითეთ საჯარო username.' : 'Enter a public username.';
    case 'too_short':
      return isKa
        ? 'username უნდა შეიცავდეს მინიმუმ 3 სიმბოლოს.'
        : 'Username must be at least 3 characters.';
    case 'too_long':
      return isKa
        ? 'username არ უნდა აღემატებოდეს 30 სიმბოლოს.'
        : 'Username must be 30 characters or fewer.';
    case 'dot_not_allowed':
      return isKa
        ? 'წერტილი (.) აკრძალულია. გამოიყენეთ a-z, 0-9, _ ან -.'
        : 'Dots (.) are not allowed. Use a-z, 0-9, _ or -.';
    case 'invalid_chars':
      return isKa
        ? 'დაშვებულია მხოლოდ ლათინური ასოები (a-z), ციფრები (0-9), _ და -.'
        : 'Only lowercase letters (a-z), numbers (0-9), _ and - are allowed.';
    case 'reserved':
      return isKa
        ? 'ეს სახელი რეზერვირებულია სისტემის მიერ.'
        : 'This username is reserved by the system.';
    case 'taken':
      return isKa ? 'ეს username უკვე დაკავებულია.' : 'This username is already taken.';
    case 'owned_by_self':
      return isKa ? 'ეს თქვენი მიმდინარე username-ია.' : 'This is your current username.';
    default:
      return '';
  }
}

/**
 * Creates a clean empty draft profile.
 * Intentionally NEVER copies private email/phone from `users/{uid}`.
 */
export function createEmptyPublicProfileDraft(defaultDisplayName = ''): PublicProfileWriteInput {
  const enabledContacts: PublicProfileEnabledContacts = {};
  for (const key of PUBLIC_PROFILE_CONTACT_KEYS) {
    enabledContacts[key] = false;
  }

  return {
    handle: '',
    displayName: defaultDisplayName.trim().slice(0, 100),
    headline: '',
    professionKey: 'other',
    bio: '',
    bioKa: '',
    bioEn: '',
    location: '',
    avatarUrl: '',
    coverUrl: '',
    skills: [],
    portfolioItems: [],
    contacts: {},
    enabledContacts,
    availability: 'available',
    themePreset: 'minimal',
    isPublished: false,
    showListings: true,
    showReviews: true,
  };
}

/**
 * Hydrates an existing saved `PublicProfile` into editor form state without losing KA/EN text.
 */
export function profileToPublicProfileDraft(profile: PublicProfile): PublicProfileWriteInput {
  const enabledContacts: PublicProfileEnabledContacts = {};
  for (const key of PUBLIC_PROFILE_CONTACT_KEYS) {
    if (profile.enabledContacts && typeof profile.enabledContacts[key] === 'boolean') {
      enabledContacts[key] = profile.enabledContacts[key];
    } else {
      const hasValue = typeof profile.contacts?.[key] === 'string' && Boolean(profile.contacts[key]?.trim());
      enabledContacts[key] = hasValue;
    }
  }

  const rawBioKa = typeof profile.bioKa === 'string' ? profile.bioKa : '';
  const rawBioEn = typeof profile.bioEn === 'string' ? profile.bioEn : '';
  const rawBio = typeof profile.bio === 'string' ? profile.bio : '';

  return {
    handle: profile.handle || '',
    displayName: profile.displayName || '',
    headline: profile.headline || '',
    professionKey: PROFESSION_KEYS.includes(profile.professionKey) ? profile.professionKey : 'other',
    bio: rawBio,
    bioKa: rawBioKa || (!rawBioEn ? rawBio : ''),
    bioEn: rawBioEn,
    location: profile.location || '',
    avatarUrl: profile.avatarUrl || '',
    coverUrl: profile.coverUrl || '',
    skills: Array.isArray(profile.skills) ? [...profile.skills] : [],
    portfolioItems: Array.isArray(profile.portfolioItems)
      ? profile.portfolioItems.map((item) => ({ ...item }))
      : [],
    contacts: profile.contacts ? { ...profile.contacts } : {},
    enabledContacts,
    availability: PUBLIC_PROFILE_AVAILABILITIES.includes(profile.availability)
      ? profile.availability
      : 'available',
    themePreset: PUBLIC_PROFILE_THEMES.includes(profile.themePreset)
      ? profile.themePreset
      : 'minimal',
    isPublished: Boolean(profile.isPublished),
    showListings: profile.showListings !== false,
    showReviews: profile.showReviews !== false,
  };
}

/**
 * Validates a single contact value using the exact same rules as `getEnabledPublicContactLinks`.
 */
export function validatePublicProfileContactValue(
  key: PublicProfileContactKey,
  rawValue: string
): boolean {
  const trimmed = typeof rawValue === 'string' ? rawValue.trim() : '';
  if (!trimmed) return false;
  const links = getEnabledPublicContactLinks({ [key]: trimmed }, { [key]: true });
  return links.length === 1;
}

export interface PublicProfileDraftErrors {
  handle?: PublicHandleValidationError;
  displayName?: 'required' | 'too_long';
  headline?: 'too_long';
  bioKa?: 'too_long';
  bioEn?: 'too_long';
  location?: 'too_long';
  avatarUrl?: 'invalid_url';
  coverUrl?: 'invalid_url';
  skills?: 'too_many';
  portfolioItems?: 'too_many' | 'invalid_items';
  portfolioItemErrors?: Record<
    string,
    { title?: 'required'; imageUrl?: 'invalid_url'; externalUrl?: 'invalid_url' }
  >;
  contacts?: Partial<Record<PublicProfileContactKey, 'required_when_enabled' | 'invalid_format'>>;
}

export function validatePublicProfileDraft(draft: PublicProfileWriteInput): {
  valid: boolean;
  errors: PublicProfileDraftErrors;
} {
  const errors: PublicProfileDraftErrors = {};

  const handleCheck = validatePublicHandle(draft.handle);
  if (!handleCheck.valid) {
    errors.handle = handleCheck.error;
  }

  const displayName = (draft.displayName || '').trim();
  if (!displayName) {
    errors.displayName = 'required';
  } else if (displayName.length > 100) {
    errors.displayName = 'too_long';
  }

  if ((draft.headline || '').trim().length > 140) {
    errors.headline = 'too_long';
  }
  if ((draft.bioKa || '').trim().length > 1500) {
    errors.bioKa = 'too_long';
  }
  if ((draft.bioEn || '').trim().length > 1500) {
    errors.bioEn = 'too_long';
  }
  if ((draft.location || '').trim().length > 100) {
    errors.location = 'too_long';
  }

  if (draft.avatarUrl && draft.avatarUrl.trim() && !sanitizePublicExternalUrl(draft.avatarUrl, 2000)) {
    errors.avatarUrl = 'invalid_url';
  }
  if (draft.coverUrl && draft.coverUrl.trim() && !sanitizePublicExternalUrl(draft.coverUrl, 2000)) {
    errors.coverUrl = 'invalid_url';
  }

  if (Array.isArray(draft.skills) && draft.skills.length > MAX_PUBLIC_SKILLS) {
    errors.skills = 'too_many';
  }

  if (Array.isArray(draft.portfolioItems)) {
    if (draft.portfolioItems.length > MAX_PORTFOLIO_ITEMS) {
      errors.portfolioItems = 'too_many';
    }
    const itemErrors: NonNullable<PublicProfileDraftErrors['portfolioItemErrors']> = {};
    for (const item of draft.portfolioItems) {
      const entryErr: { title?: 'required'; imageUrl?: 'invalid_url'; externalUrl?: 'invalid_url' } = {};
      if (!item.title || !item.title.trim()) {
        entryErr.title = 'required';
      }
      if (item.imageUrl && item.imageUrl.trim() && !sanitizePublicExternalUrl(item.imageUrl, 2000)) {
        entryErr.imageUrl = 'invalid_url';
      }
      if (item.externalUrl && item.externalUrl.trim() && !sanitizePublicExternalUrl(item.externalUrl, 500)) {
        entryErr.externalUrl = 'invalid_url';
      }
      if (Object.keys(entryErr).length > 0) {
        itemErrors[item.id] = entryErr;
      }
    }
    if (Object.keys(itemErrors).length > 0) {
      errors.portfolioItems = errors.portfolioItems || 'invalid_items';
      errors.portfolioItemErrors = itemErrors;
    }
  }

  const contactErrors: NonNullable<PublicProfileDraftErrors['contacts']> = {};
  for (const key of PUBLIC_PROFILE_CONTACT_KEYS) {
    const isEnabled = Boolean(draft.enabledContacts?.[key]);
    const rawVal = typeof draft.contacts?.[key] === 'string' ? draft.contacts[key]!.trim() : '';
    if (isEnabled && !rawVal) {
      contactErrors[key] = 'required_when_enabled';
    } else if (rawVal && !validatePublicProfileContactValue(key, rawVal)) {
      contactErrors[key] = 'invalid_format';
    }
  }
  if (Object.keys(contactErrors).length > 0) {
    errors.contacts = contactErrors;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Builds a sanitized Firestore write payload strictly limited to allowlisted `public_profiles` fields.
 * Preserves `bioKa` and `bioEn` independently while keeping legacy fallback `bio` populated.
 */
export function buildPublicProfileWritePayload(
  draft: PublicProfileWriteInput,
  overrides?: { isPublished?: boolean }
): PublicProfileWriteInput {
  const bioKa = (draft.bioKa || '').trim().slice(0, 1500);
  const bioEn = (draft.bioEn || '').trim().slice(0, 1500);
  const fallbackBio = bioKa || bioEn || (draft.bio || '').trim().slice(0, 1500);

  return sanitizePublicProfileInput({
    ...draft,
    bio: fallbackBio,
    bioKa,
    bioEn,
    isPublished: overrides?.isPublished !== undefined ? overrides.isPublished : Boolean(draft.isPublished),
  });
}

export function addSkillToList(
  skills: string[],
  rawSkill: string
): { ok: true; skills: string[] } | { ok: false; reason: 'empty' | 'duplicate' | 'limit' } {
  const clean = rawSkill.trim().slice(0, 40);
  if (!clean) return { ok: false, reason: 'empty' };
  if (skills.length >= MAX_PUBLIC_SKILLS) return { ok: false, reason: 'limit' };
  const lower = clean.toLowerCase();
  if (skills.some((s) => s.trim().toLowerCase() === lower)) {
    return { ok: false, reason: 'duplicate' };
  }
  return { ok: true, skills: [...skills, clean] };
}

export function updateSkillInList(
  skills: string[],
  index: number,
  rawSkill: string
): { ok: true; skills: string[] } | { ok: false; reason: 'empty' | 'duplicate' | 'out_of_bounds' } {
  if (index < 0 || index >= skills.length) {
    return { ok: false, reason: 'out_of_bounds' };
  }
  const clean = rawSkill.trim().slice(0, 40);
  if (!clean) return { ok: false, reason: 'empty' };
  const lower = clean.toLowerCase();
  if (skills.some((s, i) => i !== index && s.trim().toLowerCase() === lower)) {
    return { ok: false, reason: 'duplicate' };
  }
  const next = [...skills];
  next[index] = clean;
  return { ok: true, skills: next };
}

export function reorderPortfolioItems(
  items: PortfolioItem[],
  fromIndex: number,
  toIndex: number
): PortfolioItem[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}


