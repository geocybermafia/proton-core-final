export const FIRST_TOUCH_STORAGE_KEY = 'proton_attribution_first_touch';
export const LAST_TOUCH_STORAGE_KEY = 'proton_attribution_last_touch';
export const FIRST_TOUCH_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const UTM_MAX_LENGTH = 128;
const CLICK_ID_MAX_LENGTH = 256;
const PATH_MAX_LENGTH = 256;
const REFERRER_MAX_LENGTH = 256;

const CLICK_ID_KEYS = [
  'gclid',
  'fbclid',
  'ttclid',
  'msclkid',
  'wbraid',
  'gbraid',
] as const;

export type ClickIdKey = (typeof CLICK_ID_KEYS)[number];

export type AttributionClickIds = Partial<Record<ClickIdKey, string>>;

export interface AttributionData {
  source: string | null;
  medium: string | null;
  campaign: string | null;
  content: string | null;
  term: string | null;
  clickIds: AttributionClickIds;
  referrer: string | null;
  landingPath: string;
  timestamp: number;
}

export interface FirstTouchAttribution extends AttributionData {
  expiresAt: number;
}

export type LastTouchAttribution = AttributionData;

export interface AttributionSnapshot {
  firstTouch: FirstTouchAttribution | null;
  lastTouch: LastTouchAttribution | null;
}

export interface AttributionStorageOptions {
  localStorage?: Storage | null;
  sessionStorage?: Storage | null;
  now?: number;
}

export interface CaptureAttributionOptions extends AttributionStorageOptions {
  url?: string;
  search?: string;
  pathname?: string;
  referrer?: string;
}

const EMAIL_LIKE_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_CLICK_ID_REGEX = /^[A-Za-z0-9._~:/+=-]+$/;
const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/g;

// Isolated in-memory fallbacks used only when browser storage is unavailable or throws.
let memoryFirstTouchFallback: string | null = null;
let memoryLastTouchFallback: string | null = null;

export function resetAttributionMemoryFallback(): void {
  memoryFirstTouchFallback = null;
  memoryLastTouchFallback = null;
}

function getNow(now?: number): number {
  return typeof now === 'number' && Number.isFinite(now) && now >= 0 ? now : Date.now();
}

function resolveStorage(
  explicitStorage: Storage | null | undefined,
  browserStorageName: 'localStorage' | 'sessionStorage'
): Storage | null {
  if (explicitStorage !== undefined) {
    return explicitStorage;
  }
  try {
    if (typeof window === 'undefined') return null;
    return window[browserStorageName] ?? null;
  } catch {
    return null;
  }
}

function readRawFromStorage(
  storage: Storage | null,
  key: string,
  fallbackKind: 'first' | 'last'
): string | null {
  if (storage) {
    try {
      return storage.getItem(key);
    } catch {
      return fallbackKind === 'first' ? memoryFirstTouchFallback : memoryLastTouchFallback;
    }
  }
  return fallbackKind === 'first' ? memoryFirstTouchFallback : memoryLastTouchFallback;
}

function writeRawToStorage(
  storage: Storage | null,
  key: string,
  value: string,
  fallbackKind: 'first' | 'last'
): void {
  if (storage) {
    try {
      storage.setItem(key, value);
      return;
    } catch {
      // Fall through to in-memory fallback without breaking app execution
    }
  }
  if (fallbackKind === 'first') {
    memoryFirstTouchFallback = value;
  } else {
    memoryLastTouchFallback = value;
  }
}

function removeRawFromStorage(
  storage: Storage | null,
  key: string,
  fallbackKind: 'first' | 'last'
): void {
  if (storage) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage errors during cleanup
    }
  }
  if (fallbackKind === 'first') {
    memoryFirstTouchFallback = null;
  } else {
    memoryLastTouchFallback = null;
  }
}

function normalizeUtmValue(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(CONTROL_CHARS_REGEX, '').trim().toLowerCase();
  if (!cleaned) return null;
  if (EMAIL_LIKE_REGEX.test(cleaned) || cleaned.startsWith('mailto:') || cleaned.startsWith('tel:')) {
    return null;
  }
  return cleaned.slice(0, UTM_MAX_LENGTH);
}

function normalizeClickIdValue(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(CONTROL_CHARS_REGEX, '').trim();
  if (!cleaned) return null;
  if (cleaned.length > CLICK_ID_MAX_LENGTH) {
    const sliced = cleaned.slice(0, CLICK_ID_MAX_LENGTH);
    return SAFE_CLICK_ID_REGEX.test(sliced) ? sliced : null;
  }
  return SAFE_CLICK_ID_REGEX.test(cleaned) ? cleaned : null;
}

function normalizeLandingPath(rawPath: string | null | undefined): string {
  if (typeof rawPath !== 'string') return '/';
  const cleaned = rawPath.replace(CONTROL_CHARS_REGEX, '').trim();
  if (!cleaned) return '/';
  const withoutQueryOrHash = cleaned.split(/[?#]/)[0] || '/';
  const normalized = withoutQueryOrHash.startsWith('/')
    ? withoutQueryOrHash
    : `/${withoutQueryOrHash}`;
  return normalized.slice(0, PATH_MAX_LENGTH) || '/';
}

function normalizeReferrer(
  rawReferrer: string | null | undefined,
  currentOrigin: string | null
): string | null {
  if (typeof rawReferrer !== 'string') return null;
  const cleaned = rawReferrer.replace(CONTROL_CHARS_REGEX, '').trim();
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (currentOrigin && parsed.origin === currentOrigin) {
      return null;
    }
    const sanitized = `${parsed.origin}${parsed.pathname || '/'}`;
    return sanitized.slice(0, REFERRER_MAX_LENGTH);
  } catch {
    return null;
  }
}

function normalizeClickIdsObject(raw: unknown): AttributionClickIds {
  const result: AttributionClickIds = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }
  const record = raw as Record<string, unknown>;
  for (const key of CLICK_ID_KEYS) {
    const val = record[key];
    if (typeof val === 'string') {
      const normalized = normalizeClickIdValue(val);
      if (normalized) {
        result[key] = normalized;
      }
    }
  }
  return result;
}

function sanitizeStoredAttribution(raw: unknown): AttributionData | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.timestamp !== 'number' || !Number.isFinite(obj.timestamp) || obj.timestamp < 0) {
    return null;
  }

  return {
    source: typeof obj.source === 'string' ? normalizeUtmValue(obj.source) : null,
    medium: typeof obj.medium === 'string' ? normalizeUtmValue(obj.medium) : null,
    campaign: typeof obj.campaign === 'string' ? normalizeUtmValue(obj.campaign) : null,
    content: typeof obj.content === 'string' ? normalizeUtmValue(obj.content) : null,
    term: typeof obj.term === 'string' ? normalizeUtmValue(obj.term) : null,
    clickIds: normalizeClickIdsObject(obj.clickIds),
    referrer: typeof obj.referrer === 'string' ? normalizeReferrer(obj.referrer, null) : null,
    landingPath: typeof obj.landingPath === 'string' ? normalizeLandingPath(obj.landingPath) : '/',
    timestamp: obj.timestamp,
  };
}

function resolveInputParts(options?: CaptureAttributionOptions): {
  search: string;
  pathname: string;
  referrer: string;
  origin: string | null;
} {
  let origin: string | null = null;
  let defaultPathname = '/';
  let defaultSearch = '';
  let defaultReferrer = '';

  try {
    if (typeof window !== 'undefined' && window.location) {
      origin = window.location.origin || null;
      defaultPathname = window.location.pathname || '/';
      defaultSearch = window.location.search || '';
    }
  } catch {
    // Ignore window.location access issues
  }

  try {
    if (typeof document !== 'undefined') {
      defaultReferrer = document.referrer || '';
    }
  } catch {
    // Ignore document.referrer access issues
  }

  if (options?.url) {
    try {
      const parsed = new URL(options.url, origin || 'https://proton.local');
      if (!origin && options.url.startsWith('http')) {
        origin = parsed.origin;
      }
      defaultPathname = parsed.pathname || '/';
      defaultSearch = parsed.search || '';
    } catch {
      const [pathPart, queryPart] = options.url.split('?');
      defaultPathname = pathPart || '/';
      defaultSearch = queryPart ? `?${queryPart.split('#')[0]}` : '';
    }
  }

  return {
    search: options?.search !== undefined ? options.search : defaultSearch,
    pathname: options?.pathname !== undefined ? options.pathname : defaultPathname,
    referrer: options?.referrer !== undefined ? options.referrer : defaultReferrer,
    origin,
  };
}

function extractCurrentAttribution(options?: CaptureAttributionOptions): {
  data: AttributionData;
  hasCampaignParams: boolean;
} {
  const { search, pathname, referrer, origin } = resolveInputParts(options);
  const now = getNow(options?.now);
  const params = new URLSearchParams(search.startsWith('?') ? search : search ? `?${search}` : '');

  const source = normalizeUtmValue(params.get('utm_source'));
  const medium = normalizeUtmValue(params.get('utm_medium'));
  const campaign = normalizeUtmValue(params.get('utm_campaign'));
  const content = normalizeUtmValue(params.get('utm_content'));
  const term = normalizeUtmValue(params.get('utm_term'));

  const clickIds: AttributionClickIds = {};
  for (const key of CLICK_ID_KEYS) {
    const value = normalizeClickIdValue(params.get(key));
    if (value) {
      clickIds[key] = value;
    }
  }

  const hasCampaignParams = Boolean(
    source ||
      medium ||
      campaign ||
      content ||
      term ||
      Object.keys(clickIds).length > 0
  );

  return {
    data: {
      source,
      medium,
      campaign,
      content,
      term,
      clickIds,
      referrer: normalizeReferrer(referrer, origin),
      landingPath: normalizeLandingPath(pathname),
      timestamp: now,
    },
    hasCampaignParams,
  };
}

export function getFirstTouchAttribution(
  options?: AttributionStorageOptions
): FirstTouchAttribution | null {
  const storage = resolveStorage(options?.localStorage, 'localStorage');
  const raw = readRawFromStorage(storage, FIRST_TOUCH_STORAGE_KEY, 'first');
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    removeRawFromStorage(storage, FIRST_TOUCH_STORAGE_KEY, 'first');
    return null;
  }

  const base = sanitizeStoredAttribution(parsed);
  if (!base) {
    removeRawFromStorage(storage, FIRST_TOUCH_STORAGE_KEY, 'first');
    return null;
  }

  const rawObj = parsed as Record<string, unknown>;
  const expiresAt =
    typeof rawObj.expiresAt === 'number' && Number.isFinite(rawObj.expiresAt)
      ? rawObj.expiresAt
      : base.timestamp + FIRST_TOUCH_TTL_MS;

  const now = getNow(options?.now);
  if (now >= expiresAt || now - base.timestamp >= FIRST_TOUCH_TTL_MS) {
    removeRawFromStorage(storage, FIRST_TOUCH_STORAGE_KEY, 'first');
    return null;
  }

  return {
    ...base,
    expiresAt,
  };
}

export function getLastTouchAttribution(
  options?: AttributionStorageOptions
): LastTouchAttribution | null {
  const storage = resolveStorage(options?.sessionStorage, 'sessionStorage');
  const raw = readRawFromStorage(storage, LAST_TOUCH_STORAGE_KEY, 'last');
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    removeRawFromStorage(storage, LAST_TOUCH_STORAGE_KEY, 'last');
    return null;
  }

  const base = sanitizeStoredAttribution(parsed);
  if (!base) {
    removeRawFromStorage(storage, LAST_TOUCH_STORAGE_KEY, 'last');
    return null;
  }

  return base;
}

export function getAttributionSnapshot(
  options?: AttributionStorageOptions
): AttributionSnapshot {
  return {
    firstTouch: getFirstTouchAttribution(options),
    lastTouch: getLastTouchAttribution(options),
  };
}

export function captureAttribution(
  options?: CaptureAttributionOptions
): AttributionSnapshot {
  const localStore = resolveStorage(options?.localStorage, 'localStorage');
  const sessionStore = resolveStorage(options?.sessionStorage, 'sessionStorage');
  const now = getNow(options?.now);

  let firstTouch = getFirstTouchAttribution({
    localStorage: localStore,
    now,
  });
  let lastTouch = getLastTouchAttribution({
    sessionStorage: sessionStore,
    now,
  });

  const { data, hasCampaignParams } = extractCurrentAttribution({
    ...options,
    now,
  });

  if (!firstTouch) {
    const newFirstTouch: FirstTouchAttribution = {
      ...data,
      expiresAt: data.timestamp + FIRST_TOUCH_TTL_MS,
    };
    writeRawToStorage(
      localStore,
      FIRST_TOUCH_STORAGE_KEY,
      JSON.stringify(newFirstTouch),
      'first'
    );
    firstTouch = newFirstTouch;
  }

  if (!lastTouch || hasCampaignParams) {
    const newLastTouch: LastTouchAttribution = { ...data };
    writeRawToStorage(
      sessionStore,
      LAST_TOUCH_STORAGE_KEY,
      JSON.stringify(newLastTouch),
      'last'
    );
    lastTouch = newLastTouch;
  }

  return {
    firstTouch,
    lastTouch,
  };
}
