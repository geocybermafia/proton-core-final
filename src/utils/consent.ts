export type ConsentCategory = 'necessary' | 'analytics' | 'advertising';

export type ConsentGrantState = 'granted' | 'denied';

export interface ConsentPreferences {
  analytics: boolean;
  advertising: boolean;
  updatedAt: number;
  version: number;
}

export interface GoogleConsentState {
  analytics_storage: ConsentGrantState;
  ad_storage: ConsentGrantState;
  ad_user_data: ConsentGrantState;
  ad_personalization: ConsentGrantState;
}

export const CONSENT_STORAGE_KEY = 'proton_cookie_consent_v1';
export const CONSENT_VERSION = 1;

export const DEFAULT_GOOGLE_CONSENT_STATE: GoogleConsentState = {
  analytics_storage: 'denied',
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
};

let memoryConsentFallback: string | null = null;
const consentListeners = new Set<(prefs: ConsentPreferences | null) => void>();

function getLocalStorageSafely(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Restricted storage environment
  }
  return null;
}

function readRawConsent(): string | null {
  const ls = getLocalStorageSafely();
  if (ls) {
    try {
      const value = ls.getItem(CONSENT_STORAGE_KEY);
      if (value !== null) {
        return value;
      }
    } catch {
      // Fallback to memory
    }
  }
  return memoryConsentFallback;
}

function writeRawConsent(raw: string): void {
  memoryConsentFallback = raw;
  const ls = getLocalStorageSafely();
  if (ls) {
    try {
      ls.setItem(CONSENT_STORAGE_KEY, raw);
    } catch {
      // Ignore quota / security errors cleanly
    }
  }
}

function clearRawConsent(): void {
  memoryConsentFallback = null;
  const ls = getLocalStorageSafely();
  if (ls) {
    try {
      ls.removeItem(CONSENT_STORAGE_KEY);
    } catch {
      // Ignore errors cleanly
    }
  }
}

function parseConsentPreferences(raw: string | null): ConsentPreferences | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    if (
      typeof parsed.analytics !== 'boolean' ||
      typeof parsed.advertising !== 'boolean'
    ) {
      return null;
    }
    return {
      analytics: parsed.analytics,
      advertising: parsed.advertising,
      updatedAt: typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
        ? parsed.updatedAt
        : Date.now(),
      version: typeof parsed.version === 'number' ? parsed.version : CONSENT_VERSION,
    };
  } catch {
    clearRawConsent();
    return null;
  }
}

function notifyConsentListeners(prefs: ConsentPreferences | null): void {
  for (const listener of consentListeners) {
    try {
      listener(prefs);
    } catch {
      // Never allow listener failures to break consent updates
    }
  }
}

export function getStoredConsentPreferences(): ConsentPreferences | null {
  return parseConsentPreferences(readRawConsent());
}

export function hasConsentDecision(): boolean {
  return getStoredConsentPreferences() !== null;
}

export function resolveGoogleConsentState(
  prefs?: ConsentPreferences | null
): GoogleConsentState {
  if (!prefs) {
    return { ...DEFAULT_GOOGLE_CONSENT_STATE };
  }
  return {
    analytics_storage: prefs.analytics ? 'granted' : 'denied',
    ad_storage: prefs.advertising ? 'granted' : 'denied',
    ad_user_data: prefs.advertising ? 'granted' : 'denied',
    ad_personalization: prefs.advertising ? 'granted' : 'denied',
  };
}

export function hasAnalyticsConsent(): boolean {
  const prefs = getStoredConsentPreferences();
  return Boolean(prefs?.analytics);
}

export function hasAdvertisingConsent(): boolean {
  const prefs = getStoredConsentPreferences();
  return Boolean(prefs?.advertising);
}

export function saveConsentPreferences(
  input: { analytics: boolean; advertising: boolean },
  nowMs: number = Date.now()
): ConsentPreferences {
  const prefs: ConsentPreferences = {
    analytics: Boolean(input.analytics),
    advertising: Boolean(input.advertising),
    updatedAt: nowMs,
    version: CONSENT_VERSION,
  };
  writeRawConsent(JSON.stringify(prefs));
  notifyConsentListeners(prefs);
  return prefs;
}

export function acceptAllConsent(nowMs: number = Date.now()): ConsentPreferences {
  return saveConsentPreferences({ analytics: true, advertising: true }, nowMs);
}

export function acceptAnalyticsOnlyConsent(nowMs: number = Date.now()): ConsentPreferences {
  return saveConsentPreferences({ analytics: true, advertising: false }, nowMs);
}

export function rejectOptionalConsent(nowMs: number = Date.now()): ConsentPreferences {
  return saveConsentPreferences({ analytics: false, advertising: false }, nowMs);
}

export function subscribeToConsentChange(
  listener: (prefs: ConsentPreferences | null) => void
): () => void {
  consentListeners.add(listener);
  return () => {
    consentListeners.delete(listener);
  };
}

export function resetConsentMemoryForTests(): void {
  clearRawConsent();
  notifyConsentListeners(null);
}
