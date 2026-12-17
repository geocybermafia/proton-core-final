import { getAttributionSnapshot } from './attribution';
import {
  ConsentPreferences,
  DEFAULT_GOOGLE_CONSENT_STATE,
  GoogleConsentState,
  acceptAllConsent,
  acceptAnalyticsOnlyConsent,
  getStoredConsentPreferences,
  hasAnalyticsConsent,
  rejectOptionalConsent,
  resolveGoogleConsentState,
  saveConsentPreferences,
} from './consent';

declare global {
  interface Window {
    dataLayer: any[];
    gtag: (...args: any[]) => void;
  }
}

export type AuthAnalyticsMethod = 'email' | 'google';
export type CtaEventName =
  | 'cta_click'
  | 'explore_market_hub'
  | 'explore_clips'
  | 'sign_up_cta'
  | 'sign_in_cta';

const SAFE_QUERY_PARAMS = new Set(['listingId', 'category', 'tab', 'clip']);
const EMAIL_VALUE_REGEX = /[^\s@]+@[^\s@]+\.[^\s@]+/i;
const SENSITIVE_KEY_REGEX =
  /^(email|user_?email|uid|user_?id|phone|phone_?number|tel|full_?name|first_?name|last_?name|display_?name|user_?name|billing_?address|shipping_?address|address|token|access_?token|id_?token|password|secret|gclid|fbclid|msclkid)$/i;
const FIRST_LOGIN_STORAGE_KEY = 'proton_first_login_v1';

let consentInitialized = false;
let gaConfigured = false;
let lastTrackedPageKey: string | null = null;
let pendingPageView: { pathname: string; search?: string; title?: string } | null = null;
let firstLoginMemoryFallback: Set<string> = new Set();
let lastRegistrationStartedAtMs = 0;

function isBrowserWindow(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function isPreviewIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

function resolveMeasurementId(): string | null {
  try {
    const id = import.meta.env?.VITE_GA_MEASUREMENT_ID;
    if (typeof id === 'string' && id.trim().startsWith('G-')) {
      return id.trim();
    }
  } catch {
    // Non-Vite test environment
  }
  return null;
}

function ensureGtagStub(): boolean {
  if (typeof window === 'undefined') return false;
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function gtag(..._args: any[]) {
      // Standard gtag pushes the Arguments object or array to dataLayer
      window.dataLayer.push(arguments);
    };
  }
  return true;
}

function loadGtagScriptAndConfigure(): void {
  if (!isBrowserWindow() || isPreviewIframe()) return;
  if (gaConfigured) return;

  const measurementId = resolveMeasurementId();
  if (!measurementId) return;

  ensureGtagStub();

  if (!document.getElementById('ga-gtag-script')) {
    const script = document.createElement('script');
    script.id = 'ga-gtag-script';
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    document.head.appendChild(script);
  }

  window.gtag('js', new Date());
  window.gtag('config', measurementId, {
    send_page_view: false,
    anonymize_ip: true,
  });
  gaConfigured = true;
}

export function ensureConsentModeInitialized(): GoogleConsentState {
  const stored = getStoredConsentPreferences();
  const effectiveState = resolveGoogleConsentState(stored);

  if (typeof window === 'undefined') {
    return effectiveState;
  }

  if (!ensureGtagStub()) {
    return effectiveState;
  }

  if (!consentInitialized) {
    // Mandatory Consent Mode v2 default BEFORE GA4 initialization or any analytics event
    window.gtag('consent', 'default', {
      ...DEFAULT_GOOGLE_CONSENT_STATE,
      wait_for_update: 500,
    });
    consentInitialized = true;

    if (stored) {
      window.gtag('consent', 'update', effectiveState);
    }
  }

  if (effectiveState.analytics_storage === 'granted') {
    loadGtagScriptAndConfigure();
  }

  return effectiveState;
}

export function initGA(): void {
  try {
    ensureConsentModeInitialized();
  } catch (err) {
    console.warn('[Analytics] Initialization failed safely:', err);
  }
}

function flushPendingPageViewIfConsented(): void {
  if (!pendingPageView || !hasAnalyticsConsent()) return;
  const toFlush = pendingPageView;
  pendingPageView = null;
  trackPageView(toFlush);
}

export function applyConsentDecision(prefs: ConsentPreferences): GoogleConsentState {
  const nextState = resolveGoogleConsentState(prefs);
  try {
    ensureConsentModeInitialized();
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('consent', 'update', nextState);
    }
    if (nextState.analytics_storage === 'granted') {
      loadGtagScriptAndConfigure();
      flushPendingPageViewIfConsented();
    }
  } catch (err) {
    console.warn('[Analytics] Consent update failed safely:', err);
  }
  return nextState;
}

export function grantAllCookiesConsent(): ConsentPreferences {
  const prefs = acceptAllConsent();
  applyConsentDecision(prefs);
  return prefs;
}

export function grantAnalyticsCookiesConsent(): ConsentPreferences {
  const prefs = acceptAnalyticsOnlyConsent();
  applyConsentDecision(prefs);
  return prefs;
}

export function denyOptionalCookiesConsent(): ConsentPreferences {
  const prefs = rejectOptionalConsent();
  applyConsentDecision(prefs);
  return prefs;
}

export function updateCustomCookiesConsent(input: {
  analytics: boolean;
  advertising: boolean;
}): ConsentPreferences {
  const prefs = saveConsentPreferences(input);
  applyConsentDecision(prefs);
  return prefs;
}

export function sanitizePageLocation(
  pathname: string,
  search: string = '',
  origin?: string
): { page_path: string; page_location: string } {
  const normalizedPath = pathname && pathname.startsWith('/') ? pathname : `/${pathname || ''}`;
  const keptParams = new URLSearchParams();

  if (search) {
    const rawQuery = search.startsWith('?') ? search.slice(1) : search;
    const incoming = new URLSearchParams(rawQuery);
    incoming.forEach((value, key) => {
      if (!SAFE_QUERY_PARAMS.has(key)) return;
      const trimmed = value.trim();
      if (!trimmed || trimmed.length > 120) return;
      if (EMAIL_VALUE_REGEX.test(trimmed)) return;
      keptParams.set(key, trimmed);
    });
  }

  const queryString = keptParams.toString();
  const page_path = queryString ? `${normalizedPath}?${queryString}` : normalizedPath;

  const resolvedOrigin =
    origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://proton.digital');

  return {
    page_path,
    page_location: `${resolvedOrigin.replace(/\/+$/, '')}${page_path}`,
  };
}

export function getSafeAttributionContext(): Record<string, string> {
  try {
    const snapshot = getAttributionSnapshot();
    const attr = snapshot.lastTouch || snapshot.firstTouch;
    if (!attr) return {};

    const context: Record<string, string> = {};
    if (attr.source && !EMAIL_VALUE_REGEX.test(attr.source)) {
      context.utm_source = attr.source;
    }
    if (attr.medium && !EMAIL_VALUE_REGEX.test(attr.medium)) {
      context.utm_medium = attr.medium;
    }
    if (attr.campaign && !EMAIL_VALUE_REGEX.test(attr.campaign)) {
      context.utm_campaign = attr.campaign;
    }
    return context;
  } catch {
    return {};
  }
}

export function sanitizeAnalyticsParams(
  params?: Record<string, unknown>
): Record<string, string | number | boolean> {
  if (!params || typeof params !== 'object') return {};

  const cleaned: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (!key || SENSITIVE_KEY_REGEX.test(key)) continue;
    if (value === null || value === undefined) continue;

    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed || EMAIL_VALUE_REGEX.test(trimmed)) continue;
      cleaned[key] = trimmed.slice(0, 180);
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      cleaned[key] = value;
    } else if (typeof value === 'boolean') {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export const trackEvent = (
  eventName: string,
  params?: Record<string, unknown>
): boolean => {
  try {
    if (typeof window === 'undefined') return false;
    ensureConsentModeInitialized();

    // Critical privacy guard: do NOT send normal analytics events without analytics consent
    if (!hasAnalyticsConsent()) {
      return false;
    }

    if (typeof window.gtag !== 'function') {
      return false;
    }

    const safePayload = {
      ...getSafeAttributionContext(),
      ...sanitizeAnalyticsParams(params),
    };
    window.gtag('event', eventName, safePayload);
    return true;
  } catch (err) {
    console.warn('[Analytics] Track event failed safely:', err);
    return false;
  }
};

export function trackPageView(input: {
  pathname: string;
  search?: string;
  title?: string;
}): boolean {
  try {
    if (typeof window === 'undefined') return false;
    ensureConsentModeInitialized();

    if (!hasAnalyticsConsent()) {
      // Hold latest unconsented route so granting consent on this page fires once cleanly
      pendingPageView = { ...input };
      return false;
    }

    const { page_path, page_location } = sanitizePageLocation(input.pathname, input.search || '');
    if (lastTrackedPageKey === page_path) {
      return false;
    }

    lastTrackedPageKey = page_path;
    const rawTitle =
      input.title ??
      (typeof document !== 'undefined' && document.title ? document.title : 'PROTON Digital Hub');
    const safeTitle = EMAIL_VALUE_REGEX.test(rawTitle) ? 'PROTON Digital Hub' : rawTitle;

    return trackEvent('page_view', {
      page_title: safeTitle,
      page_location,
      page_path,
    });
  } catch (err) {
    console.warn('[Analytics] Track pageview failed safely:', err);
    return false;
  }
}

export function resolveCtaEventName(
  target?: 'market' | 'clips' | 'signup' | 'login' | 'other'
): CtaEventName {
  switch (target) {
    case 'market':
      return 'explore_market_hub';
    case 'clips':
      return 'explore_clips';
    case 'signup':
      return 'sign_up_cta';
    case 'login':
      return 'sign_in_cta';
    default:
      return 'cta_click';
  }
}

export function trackCtaClick(input: {
  eventName?: CtaEventName;
  target?: 'market' | 'clips' | 'signup' | 'login' | 'other';
  ctaName: string;
  ctaLocation: string;
  destination: string;
}): boolean {
  const eventName = input.eventName || resolveCtaEventName(input.target);
  return trackEvent(eventName, {
    cta_name: input.ctaName,
    cta_location: input.ctaLocation,
    destination: input.destination,
  });
}

export function trackRegistrationStarted(source?: string): boolean {
  const now = Date.now();
  if (now - lastRegistrationStartedAtMs < 1000) {
    return false;
  }
  const tracked = trackEvent('registration_started', {
    ...(source ? { entry_point: source } : {}),
  });
  if (tracked) {
    lastRegistrationStartedAtMs = now;
  }
  return tracked;
}

export function trackSignUpSuccess(method: AuthAnalyticsMethod): boolean {
  return trackEvent('sign_up', { method });
}

function hashUserKeyLocally(rawKey: string): string {
  // Deterministic non-reversible FNV-1a digest so neither email nor raw UID is stored or sent
  let hash = 0x811c9dc5;
  for (let i = 0; i < rawKey.length; i += 1) {
    hash ^= rawKey.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `u_${(hash >>> 0).toString(16)}`;
}

function readRecordedFirstLoginKeys(): string[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(FIRST_LOGIN_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((v): v is string => typeof v === 'string');
        }
      }
    }
  } catch {
    // Fallback below
  }
  return Array.from(firstLoginMemoryFallback);
}

function markFirstLoginKeyRecorded(hashedKey: string): void {
  firstLoginMemoryFallback.add(hashedKey);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existing = new Set(readRecordedFirstLoginKeys());
      existing.add(hashedKey);
      // Keep bounded list of recent browser accounts
      const bounded = Array.from(existing).slice(-50);
      window.localStorage.setItem(FIRST_LOGIN_STORAGE_KEY, JSON.stringify(bounded));
    }
  } catch {
    // Ignore storage failures cleanly
  }
}

export function trackLoginSuccess(
  method: AuthAnalyticsMethod,
  userIdentifier?: string | null
): { loginTracked: boolean; firstLoginTracked: boolean } {
  const loginTracked = trackEvent('login', { method });
  let firstLoginTracked = false;

  const cleanId = typeof userIdentifier === 'string' && userIdentifier.trim()
    ? userIdentifier.trim()
    : 'anonymous_session_user';
  const hashedKey = hashUserKeyLocally(cleanId);
  const alreadyRecorded = readRecordedFirstLoginKeys().includes(hashedKey);

  if (!alreadyRecorded) {
    // Record idempotency marker only when analytics event could run OR user completed first login on this browser
    markFirstLoginKeyRecorded(hashedKey);
    firstLoginTracked = trackEvent('first_login', { method });
  }

  return { loginTracked, firstLoginTracked };
}

export function resetAnalyticsStateForTests(): void {
  consentInitialized = false;
  gaConfigured = false;
  lastTrackedPageKey = null;
  pendingPageView = null;
  firstLoginMemoryFallback = new Set();
  lastRegistrationStartedAtMs = 0;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(FIRST_LOGIN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}
