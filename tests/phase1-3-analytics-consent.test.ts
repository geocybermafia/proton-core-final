import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  CONSENT_STORAGE_KEY,
  DEFAULT_GOOGLE_CONSENT_STATE,
  getStoredConsentPreferences,
  hasAnalyticsConsent,
  hasConsentDecision,
  resetConsentMemoryForTests,
  resolveGoogleConsentState,
} from '../src/utils/consent';
import {
  denyOptionalCookiesConsent,
  grantAllCookiesConsent,
  grantAnalyticsCookiesConsent,
  initGA,
  resetAnalyticsStateForTests,
  sanitizeAnalyticsParams,
  sanitizePageLocation,
  trackCtaClick,
  trackEvent,
  trackLoginSuccess,
  trackPageView,
  trackRegistrationStarted,
  trackSignUpSuccess,
  updateCustomCookiesConsent,
} from '../src/utils/analytics';
import { captureAttribution, resetAttributionMemoryFallback } from '../src/utils/attribution';
import { CookieConsentBanner } from '../src/components/CookieConsentBanner';
import { LandingPage } from '../src/components/LandingPage';
import { translations } from '../src/translations';

class MockStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

function setupMockBrowser(url = 'https://proton.digital/?utm_source=google&utm_medium=cpc&utm_campaign=launch_2026&gclid=test_gclid') {
  const localStorage = new MockStorage();
  const sessionStorage = new MockStorage();
  const dataLayer: any[] = [];
  const parsedUrl = new URL(url);

  const mockWindow: any = {
    localStorage,
    sessionStorage,
    dataLayer,
    location: {
      href: parsedUrl.href,
      origin: parsedUrl.origin,
      pathname: parsedUrl.pathname,
      search: parsedUrl.search,
      hostname: parsedUrl.hostname,
    },
    history: {
      replaceState: () => {},
    },
  };
  mockWindow.self = mockWindow;
  mockWindow.top = mockWindow;

  (globalThis as any).window = mockWindow;
  (globalThis as any).document = {
    title: 'PROTON Digital Hub',
    referrer: 'https://google.com/',
    head: { appendChild: () => {} },
    getElementById: () => null,
    createElement: () => ({}),
  };

  resetConsentMemoryForTests();
  resetAnalyticsStateForTests();
  resetAttributionMemoryFallback();

  return { mockWindow, localStorage, sessionStorage, dataLayer };
}

function teardownMockBrowser() {
  delete (globalThis as any).window;
  delete (globalThis as any).document;
}

function getGtagCalls(dataLayer: any[]): any[][] {
  return dataLayer.map((entry) => Array.from(entry));
}

test('Consent Mode v2 defaults all 4 signals to denied before any analytics event and blocks tracking until consent', () => {
  const { dataLayer } = setupMockBrowser();
  try {
    initGA();

    const initialCalls = getGtagCalls(dataLayer);
    assert.equal(initialCalls.length, 1);
    assert.equal(initialCalls[0][0], 'consent');
    assert.equal(initialCalls[0][1], 'default');
    assert.deepEqual(
      {
        analytics_storage: initialCalls[0][2].analytics_storage,
        ad_storage: initialCalls[0][2].ad_storage,
        ad_user_data: initialCalls[0][2].ad_user_data,
        ad_personalization: initialCalls[0][2].ad_personalization,
      },
      DEFAULT_GOOGLE_CONSENT_STATE
    );

    assert.equal(hasConsentDecision(), false);
    assert.equal(hasAnalyticsConsent(), false);

    // None of these may emit normal GA4 events while consent is denied
    assert.equal(trackPageView({ pathname: '/', title: 'Home' }), false);
    assert.equal(
      trackCtaClick({ target: 'signup', ctaName: 'Join Free', ctaLocation: 'hero', destination: 'auth_signup' }),
      false
    );
    assert.equal(trackRegistrationStarted('signup_modal'), false);
    assert.equal(trackSignUpSuccess('email'), false);
    assert.deepEqual(trackLoginSuccess('email', 'user_123'), {
      loginTracked: false,
      firstLoginTracked: false,
    });

    const events = getGtagCalls(dataLayer).filter((call) => call[0] === 'event');
    assert.equal(events.length, 0);
  } finally {
    teardownMockBrowser();
  }
});

test('Accept Analytics grants only analytics_storage, flushes pending route page_view once, and keeps ad params denied', () => {
  const { dataLayer, localStorage } = setupMockBrowser();
  try {
    initGA();
    // Unconsented visit queues current page_view
    assert.equal(trackPageView({ pathname: '/market-hub', search: '?listingId=item_7&token=secret', title: 'Market Hub' }), false);

    grantAnalyticsCookiesConsent();

    const stored = getStoredConsentPreferences();
    assert.ok(stored);
    assert.equal(stored.analytics, true);
    assert.equal(stored.advertising, false);
    assert.ok(localStorage.getItem(CONSENT_STORAGE_KEY));

    const calls = getGtagCalls(dataLayer);
    const updateCalls = calls.filter((c) => c[0] === 'consent' && c[1] === 'update');
    assert.equal(updateCalls.length, 1);
    assert.deepEqual(updateCalls[0][2], {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });

    // Flushed pending page_view fires once with sanitized URL (token stripped, listingId kept)
    const pageViews = calls.filter((c) => c[0] === 'event' && c[1] === 'page_view');
    assert.equal(pageViews.length, 1);
    assert.equal(pageViews[0][2].page_path, '/market-hub?listingId=item_7');
    assert.equal(pageViews[0][2].page_location, 'https://proton.digital/market-hub?listingId=item_7');
    assert.equal(pageViews[0][2].page_title, 'Market Hub');
  } finally {
    teardownMockBrowser();
  }
});

test('Reject Optional and Customize persist accurately and restore Consent Mode on reload without duplicating default', () => {
  const { localStorage, dataLayer } = setupMockBrowser();
  try {
    initGA();
    denyOptionalCookiesConsent();
    assert.equal(hasConsentDecision(), true);
    assert.equal(hasAnalyticsConsent(), false);
    assert.equal(trackEvent('cta_click', { cta_name: 'test' }), false);

    // Customize: analytics false, advertising true
    const customPrefs = updateCustomCookiesConsent({ analytics: false, advertising: true });
    assert.deepEqual(resolveGoogleConsentState(customPrefs), {
      analytics_storage: 'denied',
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
    });

    // Accept All
    grantAllCookiesConsent();
    const rawSaved = localStorage.getItem(CONSENT_STORAGE_KEY)!;

    // Simulate reload with persisted consent
    const reloaded = setupMockBrowser();
    reloaded.localStorage.setItem(CONSENT_STORAGE_KEY, rawSaved);
    initGA();

    const reloadedCalls = getGtagCalls(reloaded.dataLayer);
    assert.equal(reloadedCalls[0][0], 'consent');
    assert.equal(reloadedCalls[0][1], 'default');
    assert.equal(reloadedCalls[0][2].analytics_storage, 'denied');
    assert.equal(reloadedCalls[1][0], 'consent');
    assert.equal(reloadedCalls[1][1], 'update');
    assert.equal(reloadedCalls[1][2].analytics_storage, 'granted');
    assert.equal(reloadedCalls[1][2].ad_storage, 'granted');
  } finally {
    teardownMockBrowser();
  }
});

test('SPA Pageviews dedupe identical consecutive paths, strip PII/arbitrary params, and attach safe attribution context', () => {
  const { dataLayer } = setupMockBrowser(
    'https://proton.digital/?utm_source=meta&utm_medium=paid_social&utm_campaign=spring_growth&fbclid=fb123'
  );
  try {
    captureAttribution();
    grantAnalyticsCookiesConsent();

    assert.equal(trackPageView({ pathname: '/', title: 'PROTON Home' }), true);
    // Re-render on exact same route must not duplicate
    assert.equal(trackPageView({ pathname: '/', title: 'PROTON Home' }), false);
    // Route switch fires once
    assert.equal(trackPageView({ pathname: '/clips', search: '?email=user@example.com&clip=clip_9', title: 'PROTON Clips' }), true);

    const pageViews = getGtagCalls(dataLayer).filter((c) => c[0] === 'event' && c[1] === 'page_view');
    assert.equal(pageViews.length, 2);
    assert.equal(pageViews[0][2].utm_source, 'meta');
    assert.equal(pageViews[0][2].utm_medium, 'paid_social');
    assert.equal(pageViews[0][2].utm_campaign, 'spring_growth');
    assert.equal(pageViews[0][2].fbclid, undefined);

    assert.equal(pageViews[1][2].page_path, '/clips?clip=clip_9');
    assert.equal(JSON.stringify(pageViews[1][2]).includes('user@example.com'), false);

    // Parameter sanitizer drops PII keys & email values
    const cleaned = sanitizeAnalyticsParams({
      cta_name: 'Explore Market',
      email: 'alice@example.com',
      uid: 'uid_secret',
      userId: 'uid_secret',
      note: 'contact bob@example.com',
      count: 2,
    });
    assert.deepEqual(cleaned, { cta_name: 'Explore Market', count: 2 });

    const sanitizedLoc = sanitizePageLocation('/u/creator', '?token=abc&email=x@y.com&tab=listings', 'https://proton.digital');
    assert.equal(sanitizedLoc.page_path, '/u/creator?tab=listings');
  } finally {
    teardownMockBrowser();
  }
});

test('Auth events track registration_started, sign_up, login, and idempotent first_login without sending UID or email', () => {
  const { dataLayer } = setupMockBrowser();
  try {
    grantAnalyticsCookiesConsent();

    assert.equal(trackRegistrationStarted('signup_modal'), true);
    assert.equal(trackSignUpSuccess('email'), true);
    assert.equal(trackSignUpSuccess('google'), true);

    // Returning user 1st login on this browser -> login + first_login
    const first = trackLoginSuccess('google', 'uid_abc_1');
    assert.deepEqual(first, { loginTracked: true, firstLoginTracked: true });

    // Returning user 2nd login on this browser -> login only, NOT first_login
    const second = trackLoginSuccess('google', 'uid_abc_1');
    assert.deepEqual(second, { loginTracked: true, firstLoginTracked: false });

    const events = getGtagCalls(dataLayer).filter((c) => c[0] === 'event');
    const names = events.map((e) => e[1]);
    assert.deepEqual(names, ['registration_started', 'sign_up', 'sign_up', 'login', 'first_login', 'login']);

    // Verify zero UID or email ever leaked to GA4 payloads
    const serialized = JSON.stringify(events);
    assert.equal(serialized.includes('uid_abc_1'), false);
    assert.equal(serialized.includes('@'), false);
  } finally {
    teardownMockBrowser();
  }
});

test('CTA helper dispatches clean single event per target without duplicates', () => {
  const { dataLayer } = setupMockBrowser();
  try {
    grantAnalyticsCookiesConsent();

    trackCtaClick({ target: 'market', ctaName: 'Browse Market Hub', ctaLocation: 'hero', destination: '/market-hub' });
    trackCtaClick({ target: 'clips', ctaName: 'Watch Clips', ctaLocation: 'hero', destination: '/clips' });
    trackCtaClick({ target: 'signup', ctaName: 'Join Free', ctaLocation: 'navbar', destination: 'auth_signup' });
    trackCtaClick({ target: 'login', ctaName: 'Sign In', ctaLocation: 'navbar', destination: 'auth_login' });

    const events = getGtagCalls(dataLayer).filter((c) => c[0] === 'event');
    assert.deepEqual(
      events.map((e) => [e[1], e[2].cta_location, e[2].destination]),
      [
        ['explore_market_hub', 'hero', '/market-hub'],
        ['explore_clips', 'hero', '/clips'],
        ['sign_up_cta', 'navbar', 'auth_signup'],
        ['sign_in_cta', 'navbar', 'auth_login'],
      ]
    );
  } finally {
    teardownMockBrowser();
  }
});

test('CookieConsentBanner and LandingPage render safely in EN and KA SSR markup', () => {
  setupMockBrowser();
  try {
    const bannerSummaryEn = renderToStaticMarkup(
      React.createElement(CookieConsentBanner, {
        language: 'en',
        onOpenPrivacyPolicy: () => {},
      })
    );
    assert.match(bannerSummaryEn, /Cookie &amp; Storage Preferences/);
    assert.match(bannerSummaryEn, /Reject Optional/);
    assert.match(bannerSummaryEn, /Accept Analytics/);
    assert.match(bannerSummaryEn, /Accept All/);
    assert.match(bannerSummaryEn, /Privacy Policy/);

    const bannerCustomEn = renderToStaticMarkup(
      React.createElement(CookieConsentBanner, {
        language: 'en',
        onOpenPrivacyPolicy: () => {},
        forceOpen: true,
      })
    );
    assert.match(bannerCustomEn, /Necessary Storage/);
    assert.match(bannerCustomEn, /Save Preferences/);

    const bannerKa = renderToStaticMarkup(
      React.createElement(CookieConsentBanner, {
        language: 'ka',
        onOpenPrivacyPolicy: () => {},
        forceOpen: true,
      })
    );
    assert.match(bannerKa, /Cookie და მეხსიერების პარამეტრები/);
    assert.match(bannerKa, /არჩევანის შენახვა/);
  } finally {
    teardownMockBrowser();
  }

  const landingHtml = renderToStaticMarkup(
    React.createElement(LandingPage, {
      onGetStarted: () => {},
      onLogin: () => {},
      onExploreMarket: () => {},
      onExploreClips: () => {},
      onOpenCookieSettings: () => {},
      language: 'ka',
      onLanguageChange: () => {},
    })
  );
  assert.match(landingHtml, /Cookie პარამეტრები/);
});

test('Privacy Policy and ClipsView escrow copy are truthful and aligned with PROTON P2P behavior', () => {
  const enPrivacy = translations.en.market.legal.privacy_content;
  const kaPrivacy = translations.ka.market.legal.privacy_content;

  assert.equal(/billing address|shipping address|payment information/i.test(enPrivacy), false);
  assert.match(enPrivacy, /Peer-to-Peer/);
  assert.match(enPrivacy, /Cookie Preferences/);
  assert.match(enPrivacy, /only with your consent/i);

  assert.equal(/გადახდის მისამართ|მიწოდების მისამართ|გადახდის ინფორმაციას/i.test(kaPrivacy), false);
  assert.match(kaPrivacy, /Peer-to-Peer/);
  assert.match(kaPrivacy, /Cookie პარამეტრებიდან/);
  assert.match(kaPrivacy, /მხოლოდ თქვენი თანხმობით/);

  const clipsSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ClipsView.tsx'),
    'utf8'
  );
  assert.equal(clipsSource.includes('escrow security'), false);
  assert.equal(clipsSource.includes('უსაფრთხო დეპონირებით'), false);
  assert.match(clipsSource, /Connect directly with sellers\. Payment and delivery arrangements are agreed between users\./);
  assert.match(clipsSource, /დაუკავშირდი გამყიდველს პირდაპირ\. გადახდისა და მიწოდების პირობები მომხმარებლებს შორის თანხმდება\./);
});
