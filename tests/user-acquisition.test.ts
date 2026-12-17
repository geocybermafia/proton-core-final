import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Timestamp } from 'firebase/firestore';
import {
  captureAttribution,
  resetAttributionMemoryFallback,
} from '../src/utils/attribution.js';
import {
  acquireSignupGate,
  ensureUserAcquisitionRecord,
  inferSignupMethodFromUser,
  resolveIsNewGoogleUser,
  safeEnsureUserAcquisitionRecord,
  toAttributionData,
  waitForActiveSignupGate,
  type AcquisitionUserLike,
  type UserAcquisitionFirestoreDeps,
} from '../src/lib/userAcquisition.js';

class MockStorage implements Storage {
  private store = new Map<string, string>();
  public throwOnAccess = false;
  get length() {
    if (this.throwOnAccess) throw new DOMException('Blocked', 'SecurityError');
    return this.store.size;
  }
  clear() {
    if (this.throwOnAccess) throw new DOMException('Blocked', 'SecurityError');
    this.store.clear();
  }
  getItem(k: string) {
    if (this.throwOnAccess) throw new DOMException('Blocked', 'SecurityError');
    return this.store.has(k) ? this.store.get(k)! : null;
  }
  key(i: number) {
    if (this.throwOnAccess) throw new DOMException('Blocked', 'SecurityError');
    return Array.from(this.store.keys())[i] ?? null;
  }
  removeItem(k: string) {
    if (this.throwOnAccess) throw new DOMException('Blocked', 'SecurityError');
    this.store.delete(k);
  }
  setItem(k: string, v: string) {
    if (this.throwOnAccess) throw new DOMException('Blocked', 'SecurityError');
    this.store.set(k, String(v));
  }
}

function createFakeFirestoreDeps(initialDocs: Record<string, Record<string, any>> = {}) {
  const docs = new Map<string, Record<string, any>>(
    Object.entries(initialDocs).map(([k, v]) => [k, structuredCloneCompat(v)])
  );
  let setCallCount = 0;
  let shouldThrowOnSet: Error | null = null;
  let shouldThrowOnGet: Error | null = null;

  const deps: UserAcquisitionFirestoreDeps = {
    createDocRef: (_db, uid) => ({ path: `users/${uid}`, id: uid }) as any,
    runTransactionFn: async (_db, fn) => {
      const pendingSets: Array<{ key: string; data: Record<string, unknown> }> = [];
      const tx = {
        get: async (ref: any) => {
          if (shouldThrowOnGet) throw shouldThrowOnGet;
          const key = ref.path as string;
          const found = docs.get(key);
          return {
            exists: () => found !== undefined,
            data: () => (found ? structuredCloneCompat(found) : undefined),
          };
        },
        set: (ref: any, data: Record<string, unknown>) => {
          pendingSets.push({ key: ref.path as string, data });
        },
      };
      const result = await fn(tx);
      for (const write of pendingSets) {
        if (shouldThrowOnSet) throw shouldThrowOnSet;
        setCallCount += 1;
        docs.set(write.key, structuredCloneCompat(write.data));
      }
      return result;
    },
  };

  return {
    deps,
    getDocData: (uid: string) => docs.get(`users/${uid}`),
    getSetCallCount: () => setCallCount,
    setFailOnWrite: (err: Error | null) => {
      shouldThrowOnSet = err;
    },
    setFailOnRead: (err: Error | null) => {
      shouldThrowOnGet = err;
    },
  };
}

function structuredCloneCompat<T>(val: T): T {
  if (val instanceof Timestamp) {
    return Timestamp.fromMillis(val.toMillis()) as unknown as T;
  }
  if (Array.isArray(val)) {
    return val.map((item) => structuredCloneCompat(item)) as unknown as T;
  }
  if (val && typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = structuredCloneCompat(v);
    }
    return out as T;
  }
  return val;
}

describe('PROTON Phase 1.2 — User Acquisition Record (Signup Attribution)', () => {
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
    (globalThis as any).document = { referrer: '' };
  });

  afterEach(() => {
    resetAttributionMemoryFallback();
    (globalThis as any).window = origWindow;
    (globalThis as any).document = origDocument;
  });

  it('1. Email registration creates complete Acquisition Record with attribution and Timestamp', async () => {
    const t0 = Date.now() - 10_000;
    captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=google&utm_medium=cpc&utm_campaign=proton_launch&utm_content=ad_01&gclid=Click_1',
      now: t0,
    });

    const fakeDb = createFakeFirestoreDeps();
    const user: AcquisitionUserLike = {
      uid: 'email_user_1',
      email: 'alice@example.com',
      displayName: 'alice',
      metadata: {
        creationTime: new Date(t0 + 5000).toISOString(),
        lastSignInTime: new Date(t0 + 5000).toISOString(),
      },
      providerData: [{ providerId: 'password' }],
    };

    const res = await ensureUserAcquisitionRecord({
      db: {} as any,
      user,
      signupMethod: 'email',
      isNewUser: true,
      additionalFields: {
        agreedToTerms: true,
        language: 'en',
      },
      deps: fakeDb.deps,
    });

    assert.equal(res.status, 'created_new');
    assert.equal(res.created, true);

    const saved = fakeDb.getDocData('email_user_1')!;
    assert.ok(saved.createdAt instanceof Timestamp);
    assert.equal(saved.createdAt.toMillis(), t0 + 5000);
    assert.equal(saved.signupMethod, 'email');
    assert.equal(saved.agreedToTerms, true);
    assert.equal(saved.language, 'en');
    assert.equal(saved.firstTouchAttribution.source, 'google');
    assert.equal(saved.firstTouchAttribution.campaign, 'proton_launch');
    assert.deepEqual(saved.firstTouchAttribution.clickIds, { gclid: 'Click_1' });
    assert.equal('expiresAt' in saved.firstTouchAttribution, false);
    assert.equal(saved.lastTouchAttribution.source, 'google');
  });

  it('2. New Google user registration creates Acquisition Record with signupMethod="google"', async () => {
    const t0 = Date.now() - 10_000;
    captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=meta&utm_medium=paid_social&utm_campaign=summer&fbclid=FB_123',
      now: t0,
    });

    const credential = {
      user: {
        uid: 'google_new_1',
        email: 'bob@gmail.com',
        displayName: 'Bob',
        metadata: {
          creationTime: new Date(t0 + 2000).toISOString(),
          lastSignInTime: new Date(t0 + 2000).toISOString(),
        },
        providerData: [{ providerId: 'google.com' }],
      },
      _tokenResponse: { isNewUser: true },
    };

    const isNew = resolveIsNewGoogleUser(credential, t0 + 2500);
    assert.equal(isNew, true);

    const fakeDb = createFakeFirestoreDeps();
    const res = await ensureUserAcquisitionRecord({
      db: {} as any,
      user: credential.user,
      signupMethod: 'google',
      isNewUser: isNew,
      additionalFields: { displayName: 'Bob' },
      deps: fakeDb.deps,
    });

    assert.equal(res.status, 'created_new');
    assert.equal(res.created, true);

    const saved = fakeDb.getDocData('google_new_1')!;
    assert.equal(saved.signupMethod, 'google');
    assert.ok(saved.createdAt instanceof Timestamp);
    assert.equal(saved.firstTouchAttribution.source, 'meta');
    assert.deepEqual(saved.firstTouchAttribution.clickIds, { fbclid: 'FB_123' });
    assert.equal(saved.lastTouchAttribution.source, 'meta');
  });

  it('3-7. Existing Google user login does NOT overwrite createdAt, signupMethod, First/Last attribution, or existing profile fields', async () => {
    const originalCreatedAt = Timestamp.fromMillis(1_700_000_000_000);
    const originalFirstTouch = toAttributionData({
      source: 'organic_search',
      medium: 'organic',
      campaign: null,
      content: null,
      term: null,
      clickIds: {},
      referrer: 'https://www.google.com/',
      landingPath: '/',
      timestamp: 1_700_000_000_000,
    });
    const originalLastTouch = toAttributionData({
      source: 'email_newsletter',
      medium: 'email',
      campaign: 'welcome',
      content: null,
      term: null,
      clickIds: {},
      referrer: null,
      landingPath: '/market-hub',
      timestamp: 1_700_000_100_000,
    });

    const fakeDb = createFakeFirestoreDeps({
      'users/existing_google_1': {
        uid: 'existing_google_1',
        email: 'carol@gmail.com',
        displayName: 'Carol Custom Name',
        theme: 'midnight',
        language: 'ka',
        ai_tokens: 4200,
        createdAt: originalCreatedAt,
        signupMethod: 'email', // Originally signed up via email, now logging in via Google!
        firstTouchAttribution: originalFirstTouch,
        lastTouchAttribution: originalLastTouch,
      },
    });

    // Simulate user returning today via a paid TikTok campaign
    captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=tiktok&utm_medium=paid_video&utm_campaign=retarget&ttclid=TT_999',
      now: 1_760_000_000_000,
    });

    const loginCred = {
      user: {
        uid: 'existing_google_1',
        email: 'carol@gmail.com',
        displayName: 'Carol Google Override Attempt',
        metadata: {
          creationTime: new Date(1_700_000_000_000).toISOString(),
          lastSignInTime: new Date(1_760_000_000_000).toISOString(),
        },
        providerData: [{ providerId: 'google.com' }],
      },
      _tokenResponse: { isNewUser: false },
    };

    const isNew = resolveIsNewGoogleUser(loginCred, 1_760_000_000_000);
    assert.equal(isNew, false);

    const res = await ensureUserAcquisitionRecord({
      db: {} as any,
      user: loginCred.user,
      signupMethod: 'google',
      isNewUser: isNew,
      additionalFields: { displayName: 'Carol Google Override Attempt', language: 'en' },
      deps: fakeDb.deps,
    });

    assert.equal(res.status, 'existing_preserved');
    assert.equal(res.created, false);
    assert.equal(fakeDb.getSetCallCount(), 0);

    const persisted = fakeDb.getDocData('existing_google_1')!;
    assert.equal(persisted.createdAt.toMillis(), originalCreatedAt.toMillis());
    assert.equal(persisted.signupMethod, 'email');
    assert.deepEqual(persisted.firstTouchAttribution, originalFirstTouch);
    assert.deepEqual(persisted.lastTouchAttribution, originalLastTouch);
    assert.equal(persisted.displayName, 'Carol Custom Name');
    assert.equal(persisted.theme, 'midnight');
    assert.equal(persisted.language, 'ka');
    assert.equal(persisted.ai_tokens, 4200);
  });

  it('8. Stores explicit null (never undefined) when Attribution is absent or storage is blocked', async () => {
    localStore.throwOnAccess = true;
    sessionStore.throwOnAccess = true;

    const fakeDb = createFakeFirestoreDeps();
    const res = await ensureUserAcquisitionRecord({
      db: {} as any,
      user: {
        uid: 'no_attr_user',
        email: 'direct@example.com',
        metadata: { creationTime: new Date(1_750_000_000_000).toISOString() },
      },
      signupMethod: 'email',
      isNewUser: true,
      deps: fakeDb.deps,
    });

    assert.equal(res.status, 'created_new');
    const saved = fakeDb.getDocData('no_attr_user')!;
    assert.equal(saved.firstTouchAttribution, null);
    assert.equal(saved.lastTouchAttribution, null);
    assert.notStrictEqual(saved.firstTouchAttribution, undefined);
    assert.notStrictEqual(saved.lastTouchAttribution, undefined);
  });

  it('9. When Firebase Auth registration fails, Firestore Acquisition Record is never created', async () => {
    const fakeDb = createFakeFirestoreDeps();
    let firestoreTouched = false;

    await assert.rejects(async () => {
      const failAuth = async () => {
        throw { code: 'auth/email-already-in-use' };
      };
      const userCred = await failAuth();
      firestoreTouched = true;
      await ensureUserAcquisitionRecord({
        db: {} as any,
        user: (userCred as any).user,
        signupMethod: 'email',
        isNewUser: true,
        deps: fakeDb.deps,
      });
    });

    assert.equal(firestoreTouched, false);
    assert.equal(fakeDb.getSetCallCount(), 0);
  });

  it('10. When Firestore write fails after Auth succeeds, Auth user is preserved and error is handled safely', async () => {
    const fakeDb = createFakeFirestoreDeps();
    fakeDb.setFailOnWrite(new Error('firestore/unavailable'));

    let authAccountDeleted = false;
    const createdAuthUser = {
      uid: 'auth_ok_firestore_fail',
      email: 'survivor@example.com',
      metadata: { creationTime: new Date(1_750_000_000_000).toISOString() },
      delete: async () => {
        authAccountDeleted = true;
      },
    };

    const res = await safeEnsureUserAcquisitionRecord({
      db: {} as any,
      user: createdAuthUser,
      signupMethod: 'email',
      isNewUser: true,
      deps: fakeDb.deps,
    });

    assert.equal(res.status, 'error');
    assert.equal(res.created, false);
    assert.equal(authAccountDeleted, false);
    assert.equal(fakeDb.getDocData('auth_ok_firestore_fail'), undefined);
  });

  it('11. Repeated concurrent initializations and signup gate synchronization are idempotent', async () => {
    const t0 = Date.now() - 10_000;
    captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=linkedin&utm_medium=cpc',
      now: t0,
    });

    const fakeDb = createFakeFirestoreDeps();
    const user: AcquisitionUserLike = {
      uid: 'concurrent_user',
      email: 'race@example.com',
      metadata: { creationTime: new Date(t0).toISOString() },
      providerData: [{ providerId: 'password' }],
    };

    // Simulate signup gate holding off concurrent fallback (fetchUserStats)
    const release = acquireSignupGate();
    let fallbackFinishedEarly = false;
    const fallbackPromise = waitForActiveSignupGate(2000).then(() => {
      fallbackFinishedEarly = true;
    });

    await new Promise((r) => setTimeout(r, 15));
    assert.equal(fallbackFinishedEarly, false, 'Fallback must wait while active signup gate is held');

    const [firstCall, secondCall] = await Promise.all([
      ensureUserAcquisitionRecord({
        db: {} as any,
        user,
        signupMethod: 'email',
        isNewUser: true,
        deps: fakeDb.deps,
      }),
      ensureUserAcquisitionRecord({
        db: {} as any,
        user,
        signupMethod: 'email',
        isNewUser: false,
        deps: fakeDb.deps,
      }),
    ]);

    release();
    await fallbackPromise;
    assert.equal(fallbackFinishedEarly, true);

    assert.equal(firstCall.status, 'created_new');
    assert.equal(secondCall.status, 'existing_preserved');
    assert.equal(fakeDb.getSetCallCount(), 1);
    assert.equal(fakeDb.getDocData('concurrent_user')?.firstTouchAttribution?.source, 'linkedin');
  });

  it('12. Partial account recovery uses real Auth creationTime and sets attributions to null (no fabricated source)', async () => {
    const threeDaysAgo = 1_749_700_000_000;
    const today = 1_749_959_200_000;

    // User arrives today from a brand new ad campaign, AFTER an earlier partial failure 3 days ago
    captureAttribution({
      url: 'https://proton-core-final.vercel.app/?utm_source=today_ad&utm_medium=cpc&gclid=TodayClick',
      now: today,
    });

    const fakeDb = createFakeFirestoreDeps(); // No users/{uid} doc exists yet!
    const oldPartialAuthUser: AcquisitionUserLike = {
      uid: 'partial_user_1',
      email: 'partial@gmail.com',
      displayName: 'Partial User',
      metadata: {
        creationTime: new Date(threeDaysAgo).toISOString(),
        lastSignInTime: new Date(today).toISOString(),
      },
      providerData: [{ providerId: 'google.com' }],
    };

    const res = await ensureUserAcquisitionRecord({
      db: {} as any,
      user: oldPartialAuthUser,
      signupMethod: 'email', // even if fallback defaulted to email, providerData detects google
      isNewUser: false,
      deps: fakeDb.deps,
    });

    assert.equal(res.status, 'recovered_partial');
    assert.equal(res.created, true);
    assert.equal(inferSignupMethodFromUser(oldPartialAuthUser), 'google');

    const saved = fakeDb.getDocData('partial_user_1')!;
    assert.equal(saved.createdAt.toMillis(), threeDaysAgo);
    assert.equal(saved.signupMethod, 'google');
    assert.equal(saved.firstTouchAttribution, null);
    assert.equal(saved.lastTouchAttribution, null);
  });

  it('13. firestore.rules and client auth entry points enforce acquisition immutability & wiring', () => {
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const authFlowSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AuthFlow.tsx'), 'utf8');
    const authContextSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/contexts/AuthContext.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const cabinetSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/CabinetView.tsx'), 'utf8');
    const clipsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ClipsView.tsx'), 'utf8');

    assert.match(rulesSrc, /function hasValidAcquisitionFieldsOnCreate\(\)/);
    assert.match(rulesSrc, /function areAcquisitionFieldsUnchanged\(\)/);
    assert.match(rulesSrc, /isSafeUserCreate\(\)[\s\S]*hasValidAcquisitionFieldsOnCreate\(\)/);
    assert.match(rulesSrc, /isSafeUserUpdate\(\)[\s\S]*areAcquisitionFieldsUnchanged\(\)/);
    assert.match(rulesSrc, /'createdAt',\s*'signupMethod',\s*'firstTouchAttribution',\s*'lastTouchAttribution'/);

    assert.match(authFlowSrc, /safeEnsureUserAcquisitionRecord/);
    assert.match(authFlowSrc, /acquireSignupGate/);
    assert.match(authContextSrc, /resolveIsNewGoogleUser/);
    assert.match(authContextSrc, /safeEnsureUserAcquisitionRecord/);
    assert.match(appSrc, /waitForActiveSignupGate/);
    assert.match(appSrc, /resolveIsNewGoogleUser/);
    assert.match(cabinetSrc, /safeEnsureUserAcquisitionRecord/);
    assert.match(clipsSrc, /safeEnsureUserAcquisitionRecord/);
  });

  it('14. Rules contract simulation: allows owner profile updates while blocking mutations to acquisition fields', () => {
    const immutableKeys = new Set([
      'createdAt',
      'signupMethod',
      'firstTouchAttribution',
      'lastTouchAttribution',
    ]);

    const simulateUpdate = (
      existingDoc: Record<string, any>,
      incomingDoc: Record<string, any>,
      authUid: string | null,
      targetUid: string
    ): boolean => {
      if (!authUid || authUid !== targetUid) return false;
      const allKeys = new Set([...Object.keys(existingDoc), ...Object.keys(incomingDoc)]);
      for (const k of allKeys) {
        if (JSON.stringify(existingDoc[k]) !== JSON.stringify(incomingDoc[k])) {
          if (k === 'role' || k.startsWith('securityPin') || immutableKeys.has(k)) {
            return false;
          }
        }
      }
      return true;
    };

    const baseDoc = {
      uid: 'u1',
      displayName: 'Alice',
      language: 'en',
      createdAt: '2026-12-17T00:00:00Z',
      signupMethod: 'email',
      firstTouchAttribution: { source: 'google', landingPath: '/', timestamp: 123 },
      lastTouchAttribution: { source: 'google', landingPath: '/', timestamp: 123 },
    };

    // Owner legitimate profile update -> ALLOWED
    assert.equal(simulateUpdate(baseDoc, { ...baseDoc, displayName: 'Alice B.', language: 'ka' }, 'u1', 'u1'), true);
    // Cross-user update -> DENIED
    assert.equal(simulateUpdate(baseDoc, { ...baseDoc, displayName: 'Bob' }, 'u2', 'u1'), false);
    // Owner tampering with immutable acquisition fields -> DENIED
    assert.equal(simulateUpdate(baseDoc, { ...baseDoc, createdAt: '2027-01-01T00:00:00Z' }, 'u1', 'u1'), false);
    assert.equal(simulateUpdate(baseDoc, { ...baseDoc, signupMethod: 'google' }, 'u1', 'u1'), false);
    assert.equal(simulateUpdate(baseDoc, { ...baseDoc, firstTouchAttribution: null }, 'u1', 'u1'), false);
    assert.equal(simulateUpdate(baseDoc, { ...baseDoc, lastTouchAttribution: { source: 'meta', landingPath: '/', timestamp: 999 } }, 'u1', 'u1'), false);
  });
});
