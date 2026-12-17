import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  captureAttribution,
  FIRST_TOUCH_STORAGE_KEY,
  FIRST_TOUCH_TTL_MS,
  getAttributionSnapshot,
  getFirstTouchAttribution,
  getLastTouchAttribution,
  LAST_TOUCH_STORAGE_KEY,
  resetAttributionMemoryFallback,
} from '../src/utils/attribution.js';

class MockStorage implements Storage {
  private store = new Map<string, string>();
  public throwOnAccess = false;

  get length(): number {
    if (this.throwOnAccess) throw new DOMException('Storage blocked', 'SecurityError');
    return this.store.size;
  }

  clear(): void {
    if (this.throwOnAccess) throw new DOMException('Storage blocked', 'SecurityError');
    this.store.clear();
  }

  getItem(key: string): string | null {
    if (this.throwOnAccess) throw new DOMException('Storage blocked', 'SecurityError');
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  key(index: number): string | null {
    if (this.throwOnAccess) throw new DOMException('Storage blocked', 'SecurityError');
    return Array.from(this.store.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    if (this.throwOnAccess) throw new DOMException('Storage blocked', 'SecurityError');
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.throwOnAccess) throw new DOMException('Storage blocked', 'SecurityError');
    this.store.set(key, String(value));
  }
}

describe('PROTON Phase 1.1 — Attribution Persistence', () => {
  let origWindow: any;
  let origDocument: any;
  let localStore: MockStorage;
  let sessionStore: MockStorage;

  beforeEach(() => {
    origWindow = (globalThis as any).window;
    origDocument = (globalThis as any).document;
    localStore = new MockStorage();
    sessionStore = new MockStorage();
    resetAttributionMemoryFallback();

    (globalThis as any).window = {
      localStorage: localStore,
      sessionStorage: sessionStore,
      location: {
        origin: 'https://proton-core-final.vercel.app',
        pathname: '/',
        search: '',
        href: 'https://proton-core-final.vercel.app/',
      },
    };
    (globalThis as any).document = {
      referrer: '',
    };
  });

  afterEach(() => {
    resetAttributionMemoryFallback();
    (globalThis as any).window = origWindow;
    (globalThis as any).document = origDocument;
  });

  it('1. Extracts and normalizes UTM parameters while ignoring arbitrary/PII query params', () => {
    const now = 1_700_000_000_000;
    const snapshot = captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=%20Google%20&utm_medium=CPC&utm_campaign=Proton_Launch&utm_content=Ad_01&utm_term=Digital%20Hub&email=user@example.com&token=secret123',
      referrer: 'https://www.google.com/search?q=proton+hub',
      now,
    });

    assert.ok(snapshot.firstTouch);
    assert.ok(snapshot.lastTouch);
    assert.equal(snapshot.firstTouch.source, 'google');
    assert.equal(snapshot.firstTouch.medium, 'cpc');
    assert.equal(snapshot.firstTouch.campaign, 'proton_launch');
    assert.equal(snapshot.firstTouch.content, 'ad_01');
    assert.equal(snapshot.firstTouch.term, 'digital hub');
    assert.equal(snapshot.firstTouch.landingPath, '/');
    assert.equal(snapshot.firstTouch.referrer, 'https://www.google.com/search');
    assert.equal(snapshot.firstTouch.timestamp, now);

    const rawStored = localStore.getItem(FIRST_TOUCH_STORAGE_KEY) || '';
    assert.doesNotMatch(rawStored, /user@example\.com/);
    assert.doesNotMatch(rawStored, /secret123/);
    assert.doesNotMatch(rawStored, /q=proton/);
  });

  it('2. Extracts all supported Click IDs preserving exact case and rejecting malformed values', () => {
    const snapshot = captureAttribution({
      url: 'https://proton-core-final.vercel.app/?gclid=Cj0KCQiA_Test123&fbclid=IwAR2_MetaCase&ttclid=TikTok_99&msclkid=Bing_01&wbraid=Wb_AbC&gbraid=Gb_XyZ',
      now: 1_700_000_000_000,
    });

    assert.deepEqual(snapshot.firstTouch?.clickIds, {
      gclid: 'Cj0KCQiA_Test123',
      fbclid: 'IwAR2_MetaCase',
      ttclid: 'TikTok_99',
      msclkid: 'Bing_01',
      wbraid: 'Wb_AbC',
      gbraid: 'Gb_XyZ',
    });
    assert.deepEqual(snapshot.lastTouch?.clickIds, snapshot.firstTouch?.clickIds);
  });

  it('3. Persists First-Touch in localStorage and Last-Touch in sessionStorage on initial visit', () => {
    const now = 1_700_000_000_000;
    captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=google&utm_medium=cpc&utm_campaign=proton_launch&utm_content=ad_01',
      now,
    });

    const first = getFirstTouchAttribution({ now });
    const last = getLastTouchAttribution();

    assert.ok(first);
    assert.ok(last);
    assert.equal(first.source, 'google');
    assert.equal(first.expiresAt, now + FIRST_TOUCH_TTL_MS);
    assert.equal(last.source, 'google');
    assert.ok(localStore.getItem(FIRST_TOUCH_STORAGE_KEY));
    assert.ok(sessionStore.getItem(LAST_TOUCH_STORAGE_KEY));
  });

  it('4. Does NOT overwrite First-Touch on repeat visits within 30 days', () => {
    const t0 = 1_700_000_000_000;
    captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=google&utm_medium=cpc&utm_campaign=proton_launch',
      now: t0,
    });

    // Simulate a new session 5 days later via a different ad channel
    sessionStore.clear();
    const t1 = t0 + 5 * 24 * 60 * 60 * 1000;
    const snap2 = captureAttribution({
      url: 'https://proton-core-final.vercel.app/market-hub?utm_source=linkedin&utm_medium=paid_social&utm_campaign=retarget&fbclid=fb_999',
      now: t1,
    });

    assert.equal(snap2.firstTouch?.source, 'google');
    assert.equal(snap2.firstTouch?.medium, 'cpc');
    assert.equal(snap2.firstTouch?.campaign, 'proton_launch');
    assert.equal(snap2.firstTouch?.landingPath, '/');
    assert.equal(snap2.firstTouch?.timestamp, t0);
  });

  it('5. Updates Last-Touch in sessionStorage when new campaign parameters arrive', () => {
    const t0 = 1_700_000_000_000;
    captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=google&utm_medium=cpc&utm_campaign=proton_launch',
      now: t0,
    });

    const t1 = t0 + 60_000;
    const snap2 = captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=tiktok&utm_medium=paid_video&utm_campaign=creators_v2&ttclid=tt_777',
      now: t1,
    });

    assert.equal(snap2.firstTouch?.source, 'google');
    assert.equal(snap2.lastTouch?.source, 'tiktok');
    assert.equal(snap2.lastTouch?.medium, 'paid_video');
    assert.equal(snap2.lastTouch?.campaign, 'creators_v2');
    assert.deepEqual(snap2.lastTouch?.clickIds, { ttclid: 'tt_777' });
    assert.equal(snap2.lastTouch?.timestamp, t1);
  });

  it('6. Preserves both First-Touch and Last-Touch across internal SPA navigation when URL loses query params', () => {
    const t0 = 1_700_000_000_000;
    captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=google&utm_medium=cpc&utm_campaign=proton_launch&utm_content=ad_01',
      now: t0,
    });

    // Simulate SPA route transitions to /market-hub -> /clips -> /dashboard without UTMs
    for (const route of ['/market-hub', '/clips', '/dashboard']) {
      (globalThis as any).window.location.pathname = route;
      (globalThis as any).window.location.search = '';
      (globalThis as any).window.location.href = `https://proton-core-final.vercel.app${route}`;

      const duringNav = captureAttribution({ now: t0 + 10_000 });
      assert.equal(duringNav.firstTouch?.source, 'google');
      assert.equal(duringNav.firstTouch?.campaign, 'proton_launch');
      assert.equal(duringNav.lastTouch?.source, 'google');
      assert.equal(duringNav.lastTouch?.campaign, 'proton_launch');
      assert.equal(duringNav.lastTouch?.landingPath, '/');
    }

    const finalSnapshot = getAttributionSnapshot({ now: t0 + 15_000 });
    assert.equal(finalSnapshot.firstTouch?.source, 'google');
    assert.equal(finalSnapshot.lastTouch?.source, 'google');

    // Also verify session termination clears sessionStorage (Last-Touch) while First-Touch remains
    sessionStore.clear();
    const afterSessionEnd = getAttributionSnapshot({ now: t0 + 20_000 });
    assert.equal(afterSessionEnd.firstTouch?.source, 'google');
    assert.equal(afterSessionEnd.lastTouch, null);
  });

  it('7. Enforces 30-day TTL on First-Touch (valid right before 30d, expired at 30d)', () => {
    const t0 = 1_700_000_000_000;
    captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=google&utm_medium=cpc',
      now: t0,
    });

    const justBeforeExpiry = t0 + FIRST_TOUCH_TTL_MS - 1;
    const stillValid = getFirstTouchAttribution({ now: justBeforeExpiry });
    assert.ok(stillValid);
    assert.equal(stillValid.source, 'google');

    const atExpiry = t0 + FIRST_TOUCH_TTL_MS;
    const expired = getFirstTouchAttribution({ now: atExpiry });
    assert.equal(expired, null);
    assert.equal(localStore.getItem(FIRST_TOUCH_STORAGE_KEY), null);
  });

  it('8. Automatically deletes expired First-Touch and captures the next visit as new First-Touch', () => {
    const t0 = 1_700_000_000_000;
    captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=old_campaign&utm_medium=cpc',
      now: t0,
    });

    const after31Days = t0 + 31 * 24 * 60 * 60 * 1000;
    assert.equal(getFirstTouchAttribution({ now: after31Days }), null);
    assert.equal(localStore.getItem(FIRST_TOUCH_STORAGE_KEY), null);

    sessionStore.clear();
    const snapNew = captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=new_campaign&utm_medium=display',
      now: after31Days,
    });
    assert.equal(snapNew.firstTouch?.source, 'new_campaign');
    assert.equal(snapNew.firstTouch?.medium, 'display');
    assert.equal(snapNew.firstTouch?.timestamp, after31Days);
  });

  it('9. Handles empty UTM parameters cleanly without storing empty strings or overwriting active attribution', () => {
    const t0 = 1_700_000_000_000;
    const snapEmpty = captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=&utm_medium=%20%20&utm_campaign=&gclid=',
      now: t0,
    });

    assert.equal(snapEmpty.firstTouch?.source, null);
    assert.equal(snapEmpty.firstTouch?.medium, null);
    assert.equal(snapEmpty.firstTouch?.campaign, null);
    assert.deepEqual(snapEmpty.firstTouch?.clickIds, {});

    // Now seed valid Last-Touch, then hit URL with empty UTMs -> must NOT overwrite Last-Touch
    captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=reddit&utm_medium=paid_social',
      now: t0 + 1000,
    });
    const snapAfterEmpty = captureAttribution({
      url: 'https://proton-core-final.vercel.app/market-hub?utm_source=&utm_medium=',
      now: t0 + 2000,
    });
    assert.equal(snapAfterEmpty.lastTouch?.source, 'reddit');
    assert.equal(snapAfterEmpty.lastTouch?.medium, 'paid_social');
  });

  it('10. Recovers cleanly from corrupted JSON or invalid schemas in storage', () => {
    localStore.setItem(FIRST_TOUCH_STORAGE_KEY, '{broken_json:::');
    sessionStore.setItem(LAST_TOUCH_STORAGE_KEY, JSON.stringify({ source: 'google', timestamp: 'not-a-number' }));

    const beforeCapture = getAttributionSnapshot();
    assert.equal(beforeCapture.firstTouch, null);
    assert.equal(beforeCapture.lastTouch, null);
    assert.equal(localStore.getItem(FIRST_TOUCH_STORAGE_KEY), null);
    assert.equal(sessionStore.getItem(LAST_TOUCH_STORAGE_KEY), null);

    const recovered = captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=youtube&utm_medium=video',
      now: 1_700_000_000_000,
    });
    assert.equal(recovered.firstTouch?.source, 'youtube');
    assert.equal(recovered.lastTouch?.source, 'youtube');
  });

  it('11. Never throws when localStorage and sessionStorage are blocked or throw errors', () => {
    localStore.throwOnAccess = true;
    sessionStore.throwOnAccess = true;

    assert.deepEqual(getAttributionSnapshot(), { firstTouch: null, lastTouch: null });

    let snap: ReturnType<typeof captureAttribution> | null = null;
    assert.doesNotThrow(() => {
      snap = captureAttribution({
        url: 'https://proton-core-final.vercel.app/?utm_source=search_ad&utm_medium=cpc&gclid=safe_fallback_1',
        now: 1_700_000_000_000,
      });
    });

    assert.equal(snap!.firstTouch?.source, 'search_ad');
    assert.equal(snap!.lastTouch?.source, 'search_ad');
    assert.equal(getFirstTouchAttribution({ now: 1_700_000_001_000 })?.source, 'search_ad');
    assert.equal(getLastTouchAttribution()?.source, 'search_ad');
  });

  it('12. src/main.tsx invokes captureAttribution() prior to ReactDOM.createRoot and BrowserRouter mounting', () => {
    const mainSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/main.tsx'), 'utf8');
    const importMatch = mainSrc.indexOf("captureAttribution");
    const callIdx = mainSrc.indexOf("captureAttribution()");
    const renderIdx = mainSrc.indexOf("ReactDOM.createRoot");

    assert.ok(importMatch !== -1, 'main.tsx must import captureAttribution');
    assert.ok(callIdx !== -1, 'main.tsx must call captureAttribution()');
    assert.ok(renderIdx !== -1, 'main.tsx must call ReactDOM.createRoot');
    assert.ok(callIdx < renderIdx, 'captureAttribution() must run before ReactDOM.createRoot renders BrowserRouter');
  });
});
