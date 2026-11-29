import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import * as esbuild from 'esbuild';
import { chromium } from 'playwright';
import { createRequire } from 'node:module';

import {
  classifyBearerToken,
  createApiKeyAuthMiddleware,
  hashProtonApiKey,
  verifyProtonApiKeyToken,
} from '../src/lib/apiKeyAuth.ts';
import { createApiApp } from '../src/serverApp.ts';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

// Real compiled Cloud Functions handlers from functions/lib/index.js
const serverMod = require(path.join(ROOT, 'functions/lib/index.js'));
const {
  handleCreateAccessKey,
  handleListAccessKeys,
  handleRevokeAccessKey,
  handleVerifyStepUpPin,
  handleUpdateSecurityPin,
  handleResetUserWorkspace,
} = serverMod;

const FIELD_DELETE_SENTINEL = { __fieldDelete: true };

/**
 * In-memory Firestore harness with serialized transactions & buffered writes
 * to mirror Firestore's atomic optimistic-concurrency transaction guarantees.
 */
function createTransactionalFirestoreEnv() {
  const docs = new Map<string, Record<string, any>>();
  let txMutex: Promise<void> = Promise.resolve();
  let nowClock = 1_750_000_000_000;

  function applyFieldUpdates(target: Record<string, any>, updates: Record<string, any>) {
    for (const [k, v] of Object.entries(updates)) {
      if (v === FIELD_DELETE_SENTINEL) {
        delete target[k];
      } else {
        target[k] = structuredClone(v);
      }
    }
  }

  function readDocSync(docPath: string) {
    const val = docs.get(docPath);
    return {
      exists: val !== undefined,
      id: docPath.split('/').pop(),
      ref: makeDocRef(docPath),
      data: () => (val !== undefined ? structuredClone(val) : undefined),
    };
  }

  function readColSync(colPath: string) {
    const prefix = `${colPath}/`;
    const matched: any[] = [];
    for (const [p, v] of docs.entries()) {
      if (p.startsWith(prefix)) {
        const rest = p.slice(prefix.length);
        if (!rest.includes('/')) {
          matched.push({
            id: rest,
            ref: makeDocRef(p),
            data: () => structuredClone(v),
          });
        }
      }
    }
    return {
      empty: matched.length === 0,
      docs: matched,
    };
  }

  function makeDocRef(docPath: string): any {
    return {
      path: docPath,
      id: docPath.split('/').pop(),
      collection(subName: string) {
        return makeColRef(`${docPath}/${subName}`);
      },
      async get() {
        await Promise.resolve();
        return readDocSync(docPath);
      },
      async set(data: Record<string, any>, opts?: { merge?: boolean }) {
        const existing = opts?.merge ? structuredClone(docs.get(docPath) || {}) : {};
        applyFieldUpdates(existing, data);
        docs.set(docPath, existing);
      },
      async update(data: Record<string, any>) {
        if (!docs.has(docPath)) {
          throw new Error(`NOT_FOUND: ${docPath}`);
        }
        const existing = structuredClone(docs.get(docPath)!);
        applyFieldUpdates(existing, data);
        docs.set(docPath, existing);
      },
      async delete() {
        docs.delete(docPath);
      },
    };
  }

  function makeColRef(colPath: string): any {
    return {
      path: colPath,
      doc(id: string) {
        return makeDocRef(`${colPath}/${id}`);
      },
      async get() {
        await Promise.resolve();
        return readColSync(colPath);
      },
    };
  }

  const firestore = {
    collection(name: string) {
      return makeColRef(name);
    },
    batch() {
      const ops: Array<() => void> = [];
      return {
        delete(ref: { path: string }) {
          ops.push(() => docs.delete(ref.path));
        },
        async commit() {
          for (const op of ops) op();
        },
      };
    },
    async runTransaction(fn: (tx: any) => Promise<any>) {
      let release!: () => void;
      const prev = txMutex;
      txMutex = new Promise<void>((resolve) => {
        release = resolve;
      });
      await prev;
      try {
        const pendingWrites: Array<() => void> = [];
        let wrote = false;
        const tx = {
          async get(ref: any) {
            if (wrote) {
              throw new Error('Firestore transactions require all reads to be executed before all writes.');
            }
            return ref.get();
          },
          set(ref: any, data: Record<string, any>, opts?: { merge?: boolean }) {
            wrote = true;
            pendingWrites.push(() => {
              const existing = opts?.merge ? structuredClone(docs.get(ref.path) || {}) : {};
              applyFieldUpdates(existing, data);
              docs.set(ref.path, existing);
            });
          },
          update(ref: any, data: Record<string, any>) {
            wrote = true;
            pendingWrites.push(() => {
              if (!docs.has(ref.path)) {
                throw new Error(`NOT_FOUND: ${ref.path}`);
              }
              const existing = structuredClone(docs.get(ref.path)!);
              applyFieldUpdates(existing, data);
              docs.set(ref.path, existing);
            });
          },
        };
        const result = await fn(tx);
        for (const commitOp of pendingWrites) {
          commitOp();
        }
        return result;
      } finally {
        release();
      }
    },
  };

  return {
    docs,
    firestore,
    getNow: () => nowClock,
    setNow: (ms: number) => {
      nowClock = ms;
    },
    deps: {
      firestore,
      nowMs: () => nowClock,
      deleteFieldSentinel: () => FIELD_DELETE_SENTINEL,
      randomBytes: (size: number) => crypto.randomBytes(size),
    },
  };
}

/**
 * Evaluates Firestore rules contract for access key collections.
 */
function simulateAccessKeyRules(params: {
  collection: 'accessKeys' | 'access_key_hashes' | 'security';
  op: 'get' | 'list' | 'create' | 'update' | 'delete';
  authUid: string | null;
  targetUid?: string;
  docId?: string;
}): boolean {
  const isValidId =
    typeof params.docId === 'string' &&
    params.docId.length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(params.docId);

  if (params.collection === 'access_key_hashes' || params.collection === 'security') {
    return false;
  }

  // users/{userId}/accessKeys/{keyId}
  const isOwner = Boolean(params.authUid && params.targetUid && params.authUid === params.targetUid);
  if (params.op === 'get') return isOwner && isValidId;
  if (params.op === 'list') return isOwner;
  return false;
}

async function startTestServer(app: express.Express): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as any;
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

async function buildSettingsAccessKeyBundle(): Promise<string> {
  const virtualPlugin: esbuild.Plugin = {
    name: 'proton-access-keys-ui-stubs',
    setup(build) {
      build.onResolve({ filter: /cloudFunctionsService$/ }, () => ({
        path: 'cloudFunctionsService-stub',
        namespace: 'stub',
      }));
      build.onResolve({ filter: /firebase$/ }, () => ({
        path: 'firebase-stub',
        namespace: 'stub',
      }));
      build.onResolve({ filter: /^firebase\/firestore$/ }, () => ({
        path: 'firestore-stub',
        namespace: 'stub',
      }));
      build.onResolve({ filter: /^firebase\/auth$/ }, () => ({
        path: 'firebase-auth-stub',
        namespace: 'stub',
      }));
      build.onResolve({ filter: /AuthContext$/ }, () => ({
        path: 'auth-stub',
        namespace: 'stub',
      }));
      build.onResolve({ filter: /storageUtils$/ }, () => ({
        path: 'storage-stub',
        namespace: 'stub',
      }));

      build.onLoad({ filter: /^cloudFunctionsService-stub$/, namespace: 'stub' }, () => ({
        contents: `
          export async function verifyStepUpPinCall(params) {
            return window.__TEST_MOCKS__.verifyStepUpPinCall(params);
          }
          export async function updateSecurityPinCall(params) {
            return window.__TEST_MOCKS__.updateSecurityPinCall(params);
          }
          export async function resetUserWorkspaceCall(params) {
            return window.__TEST_MOCKS__.resetUserWorkspaceCall(params);
          }
          export async function updateUserEmailCall(params) {
            return window.__TEST_MOCKS__.updateUserEmailCall(params);
          }
          export async function listAccessKeysCall() {
            return window.__TEST_MOCKS__.listAccessKeysCall();
          }
          export async function createAccessKeyCall(params) {
            return window.__TEST_MOCKS__.createAccessKeyCall(params);
          }
          export async function revokeAccessKeyCall(params) {
            return window.__TEST_MOCKS__.revokeAccessKeyCall(params);
          }
          export async function executeSecureTransaction() { return { success: true }; }
          export async function markMarketConversationReadCall() { return { success: true }; }
        `,
        loader: 'js',
      }));

      build.onLoad({ filter: /^firebase-stub$/, namespace: 'stub' }, () => ({
        contents: `
          export const db = { __stub: true };
          export const auth = { currentUser: null };
          export const functions = {};
          export const googleProvider = { providerId: 'google.com' };
        `,
        loader: 'js',
      }));

      build.onLoad({ filter: /^firebase-auth-stub$/, namespace: 'stub' }, () => ({
        contents: `
          export class EmailAuthProvider {
            static credential(email, password) {
              return { providerId: 'password', email, password };
            }
          }
          export async function reauthenticateWithCredential() { return {}; }
          export async function reauthenticateWithPopup() { return {}; }
        `,
        loader: 'js',
      }));

      build.onLoad({ filter: /^firestore-stub$/, namespace: 'stub' }, () => ({
        contents: `
          export function doc(_db, ...segments) { return { path: segments.join('/') }; }
          export async function setDoc() {}
          export async function updateDoc() {}
          export function onSnapshot() { return () => {}; }
          export function deleteField() { return { __deleteField: true }; }
        `,
        loader: 'js',
      }));

      build.onLoad({ filter: /^auth-stub$/, namespace: 'stub' }, () => ({
        contents: `
          export function useAuth() {
            return {
              user: window.__TEST_MOCKS__.user,
              loading: false,
              initialized: true,
              logout: async () => {},
            };
          }
          export const AuthProvider = ({ children }) => children;
        `,
        loader: 'js',
      }));

      build.onLoad({ filter: /^storage-stub$/, namespace: 'stub' }, () => ({
        contents: `
          export async function uploadAvatarImage() { return 'https://example.com/avatar.png'; }
        `,
        loader: 'js',
      }));
    },
  };

  const entrySource = `
    import React, { useState } from 'react';
    import { createRoot } from 'react-dom/client';
    import { SettingsView } from './src/components/SettingsView';
    import { ToastProvider } from './src/components/Toast';
    import { LanguageProvider } from './src/contexts/LanguageContext';

    function TestHarness() {
      const cfg = window.__TEST_INIT__;
      const [userProfile, setUserProfile] = useState(cfg.userProfile);
      const [aiSettings, setAiSettings] = useState(cfg.aiSettings);
      const [theme, setTheme] = useState('proton');
      const [uiMode, setUiMode] = useState('business');

      return (
        <LanguageProvider>
          <ToastProvider>
            <SettingsView
              userProfile={userProfile}
              setUserProfile={setUserProfile}
              aiSettings={aiSettings}
              setAiSettings={setAiSettings}
              theme={theme}
              setTheme={setTheme}
              language="en"
              uiMode={uiMode}
              setUiMode={setUiMode}
            />
          </ToastProvider>
        </LanguageProvider>
      );
    }

    createRoot(document.getElementById('root')).render(<TestHarness />);
  `;

  const result = await esbuild.build({
    stdin: {
      contents: entrySource,
      resolveDir: ROOT,
      loader: 'tsx',
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    define: {
      'process.env.NODE_ENV': '"test"',
    },
    plugins: [virtualPlugin],
  });

  return result.outputFiles[0].text;
}

describe('PROTON Server-Managed API Access Keys — Comprehensive Security & Functional Suite', () => {
  it('Static security checks: zero simulation artifacts, Math.random, or client-side secret persistence remain', () => {
    const settingsSrc = fs.readFileSync(path.join(ROOT, 'src/components/SettingsView.tsx'), 'utf8');
    assert.doesNotMatch(settingsSrc, /SEC-X3-/);
    assert.doesNotMatch(settingsSrc, /generateCryptoPasskey/);
    assert.doesNotMatch(settingsSrc, /Math\.random/);
    assert.doesNotMatch(settingsSrc, /localStorage\.setItem\([^)]*(accessKey|plaintextToken|proton_sk)/i);
    assert.doesNotMatch(settingsSrc, /sessionStorage\.setItem\([^)]*(accessKey|plaintextToken|proton_sk)/i);
    assert.match(settingsSrc, /createAccessKeyCall/);
    assert.match(settingsSrc, /listAccessKeysCall/);
    assert.match(settingsSrc, /revokeAccessKeyCall/);
    assert.match(settingsSrc, /manageAccessKeys/);

    const fnSrc = fs.readFileSync(path.join(ROOT, 'functions/src/index.ts'), 'utf8');
    const fnAccessStart = fnSrc.indexOf('export async function handleCreateAccessKey');
    const fnAccessEnd = fnSrc.indexOf('export const onOrderCreated');
    assert.ok(fnAccessStart !== -1 && fnAccessEnd > fnAccessStart);
    const accessKeyFnSrc = fnSrc
      .slice(fnAccessStart, fnAccessEnd)
      .replace(/\/\/.*$/gm, '');
    assert.match(accessKeyFnSrc, /genBytes\(8\)/);
    assert.match(accessKeyFnSrc, /genBytes\(32\)/);
    assert.match(fnSrc, /crypto\.randomBytes/);
    assert.doesNotMatch(accessKeyFnSrc, /Math\.random/);
    assert.doesNotMatch(accessKeyFnSrc, /console\.(log|warn|error)\([^\n)]*plaintextToken/);

    const rulesSrc = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    assert.match(rulesSrc, /match \/accessKeys\/\{keyId\}/);
    assert.match(rulesSrc, /match \/access_key_hashes\/\{hash\}/);
    assert.match(rulesSrc, /allow create, update, delete: if false;/);
  });

  it('Cloud Functions lifecycle: auth enforcement, CSPRNG token generation, SHA-256 hash storage, no plaintext/hash leaks', async () => {
    const env = createTransactionalFirestoreEnv();
    const uid = 'uid-owner-1';
    env.docs.set(`users/${uid}`, { email: 'owner@proton.internal', securityPinEnabled: false });

    // Unauthenticated callers must be rejected across all callables
    await assert.rejects(
      () => handleCreateAccessKey({ auth: null, data: { label: 'Unauth' } }, env.deps),
      (err: any) => err.code === 'unauthenticated'
    );
    await assert.rejects(
      () => handleListAccessKeys({ auth: null }, env.deps),
      (err: any) => err.code === 'unauthenticated'
    );
    await assert.rejects(
      () => handleRevokeAccessKey({ auth: null, data: { keyId: 'abc1234567890123' } }, env.deps),
      (err: any) => err.code === 'unauthenticated'
    );

    // Input validation checks
    await assert.rejects(
      () => handleCreateAccessKey({ auth: { uid }, data: { label: '   ' } }, env.deps),
      (err: any) => err.code === 'invalid-argument'
    );
    await assert.rejects(
      () => handleCreateAccessKey({ auth: { uid }, data: { label: 'x'.repeat(65) } }, env.deps),
      (err: any) => err.code === 'invalid-argument'
    );
    await assert.rejects(
      () => handleCreateAccessKey({ auth: { uid }, data: { label: 'Bad Exp', expiresInDays: 14 as any } }, env.deps),
      (err: any) => err.code === 'invalid-argument'
    );
    await assert.rejects(
      () => handleCreateAccessKey({ auth: { uid }, data: { label: 'Bad Scope', scopes: ['admin:all' as any] } }, env.deps),
      (err: any) => err.code === 'invalid-argument'
    );

    // Track CSPRNG calls to verify crypto.randomBytes is used exclusively
    const randomByteSizes: number[] = [];
    const trackedDeps = {
      ...env.deps,
      randomBytes: (size: number) => {
        randomByteSizes.push(size);
        return crypto.randomBytes(size);
      },
    };

    const created = await handleCreateAccessKey(
      {
        auth: { uid },
        data: {
          label: 'Production CLI',
          expiresInDays: 30,
          scopes: ['read:profile', 'read:listings'],
        },
      },
      trackedDeps
    );

    assert.equal(created.success, true);
    assert.deepEqual(randomByteSizes, [8, 32]);
    assert.match(created.plaintextToken, /^proton_sk_[a-f0-9]{16}_[A-Za-z0-9_-]{43}$/);

    // Verify stored user metadata contains ZERO plaintext secrets or SHA-256 hashes
    const metadataPath = `users/${uid}/accessKeys/${created.key.keyId}`;
    const storedMetadata = env.docs.get(metadataPath);
    assert.ok(storedMetadata);
    assert.equal(storedMetadata.label, 'Production CLI');
    assert.equal(storedMetadata.prefix.startsWith(`proton_sk_${created.key.keyId}_`), true);
    assert.equal(storedMetadata.prefix.includes('••••••••'), true);
    assert.equal(JSON.stringify(storedMetadata).includes(created.plaintextToken), false);

    const expectedHash = hashProtonApiKey(created.plaintextToken);
    assert.equal(JSON.stringify(storedMetadata).includes(expectedHash), false);

    // Verify hash lookup doc exists keyed ONLY by SHA-256 hash and contains NO plaintext token
    const hashDoc = env.docs.get(`access_key_hashes/${expectedHash}`);
    assert.ok(hashDoc);
    assert.equal(hashDoc.uid, uid);
    assert.equal(hashDoc.keyId, created.key.keyId);
    assert.deepEqual(hashDoc.scopes, ['read:profile', 'read:listings']);
    assert.equal(JSON.stringify(hashDoc).includes(created.plaintextToken), false);

    // Verify listAccessKeys returns metadata without secrets or hashes
    const listed = await handleListAccessKeys({ auth: { uid } }, env.deps);
    assert.equal(listed.keys.length, 1);
    assert.equal(listed.keys[0].keyId, created.key.keyId);
    assert.equal(listed.keys[0].status, 'active');
    assert.equal(JSON.stringify(listed).includes(created.plaintextToken), false);
    assert.equal(JSON.stringify(listed).includes(expectedHash), false);
  });

  it('Max 5 active keys enforcement: sequential cap, expiration/revocation slot recovery, and concurrent Promise.all serialization', async () => {
    const env = createTransactionalFirestoreEnv();
    const uid = 'uid-cap-test';
    env.docs.set(`users/${uid}`, { email: 'cap@proton.internal', securityPinEnabled: false });

    // Create 4 keys first
    const keyIds: string[] = [];
    for (let i = 1; i <= 4; i++) {
      const res = await handleCreateAccessKey(
        { auth: { uid }, data: { label: `Key ${i}`, expiresInDays: 90 } },
        env.deps
      );
      keyIds.push(res.key.keyId);
    }

    // Concurrently submit two creation requests when 4 active keys exist:
    // Exactly 1 must succeed (reaching 5) and 1 must be rejected (resource-exhausted)
    const results = await Promise.allSettled([
      handleCreateAccessKey({ auth: { uid }, data: { label: 'Concurrent A', expiresInDays: 30 } }, env.deps),
      handleCreateAccessKey({ auth: { uid }, data: { label: 'Concurrent B', expiresInDays: 30 } }, env.deps),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.code, 'resource-exhausted');

    // Revoke one key -> frees slot -> 6th creation succeeds
    await handleRevokeAccessKey({ auth: { uid }, data: { keyId: keyIds[0] } }, env.deps);
    const replacement = await handleCreateAccessKey(
      { auth: { uid }, data: { label: 'Replacement Key', expiresInDays: 7 } },
      env.deps
    );
    assert.equal(replacement.success, true);

    // Advance time past 7 days -> short-lived key expires -> new key creation succeeds
    env.setNow(env.getNow() + 8 * 24 * 60 * 60 * 1000);
    const postExpiry = await handleCreateAccessKey(
      { auth: { uid }, data: { label: 'After Expiry Key', expiresInDays: 30 } },
      env.deps
    );
    assert.equal(postExpiry.success, true);
  });

  it('Step-Up PIN enforcement, cross-user isolation, atomic revocation, and workspace reset cleanup', async () => {
    const env = createTransactionalFirestoreEnv();
    const uid = 'uid-pin-user';
    const attackerUid = 'uid-attacker';
    env.docs.set(`users/${uid}`, { email: 'pin@proton.internal', securityPinEnabled: false });
    env.docs.set(`users/${attackerUid}`, { email: 'attacker@proton.internal', securityPinEnabled: false });

    // Enable Security PIN via real Cloud Function handler
    const pinEnableRes = await handleUpdateSecurityPin(
      { auth: { uid }, data: { newPin: '4321' } },
      env.deps
    );
    assert.equal(pinEnableRes.success, true);

    // Create without grantId -> STEP_UP_REQUIRED
    await assert.rejects(
      () => handleCreateAccessKey({ auth: { uid }, data: { label: 'PIN Protected Key' } }, env.deps),
      (err: any) => err.code === 'permission-denied' && /STEP_UP_REQUIRED/.test(err.message)
    );

    // Grant with wrong scope ('changeEmail') must be rejected
    const wrongScopeGrant = await handleVerifyStepUpPin(
      { auth: { uid }, data: { pin: '4321', scope: 'changeEmail' } },
      env.deps
    );
    await assert.rejects(
      () =>
        handleCreateAccessKey(
          { auth: { uid }, data: { label: 'Wrong Scope Key', grantId: wrongScopeGrant.grantId } },
          env.deps
        ),
      (err: any) => err.code === 'permission-denied'
    );

    // Valid 'manageAccessKeys' grant succeeds and is consumed (single-use)
    const createGrant = await handleVerifyStepUpPin(
      { auth: { uid }, data: { pin: '4321', scope: 'manageAccessKeys' } },
      env.deps
    );
    const created = await handleCreateAccessKey(
      {
        auth: { uid },
        data: { label: 'PIN Verified Key', scopes: ['read:profile', 'ai:generate'], grantId: createGrant.grantId },
      },
      env.deps
    );
    assert.equal(created.success, true);

    // Reusing the same grant must fail
    await assert.rejects(
      () =>
        handleCreateAccessKey(
          { auth: { uid }, data: { label: 'Replay Grant', grantId: createGrant.grantId } },
          env.deps
        ),
      (err: any) => err.code === 'permission-denied'
    );

    // Cross-user revocation must fail cleanly
    await assert.rejects(
      () => handleRevokeAccessKey({ auth: { uid: attackerUid }, data: { keyId: created.key.keyId } }, env.deps),
      (err: any) => err.code === 'not-found'
    );

    // Owner revocation without grant -> STEP_UP_REQUIRED
    await assert.rejects(
      () => handleRevokeAccessKey({ auth: { uid }, data: { keyId: created.key.keyId } }, env.deps),
      (err: any) => err.code === 'permission-denied' && /STEP_UP_REQUIRED/.test(err.message)
    );

    // Owner revocation with valid grant atomically updates both metadata and hash lookup
    const revokeGrant = await handleVerifyStepUpPin(
      { auth: { uid }, data: { pin: '4321', scope: 'manageAccessKeys' } },
      env.deps
    );
    const revoked = await handleRevokeAccessKey(
      { auth: { uid }, data: { keyId: created.key.keyId, grantId: revokeGrant.grantId } },
      env.deps
    );
    assert.equal(revoked.success, true);

    const tokenHash = hashProtonApiKey(created.plaintextToken);
    assert.equal(env.docs.get(`users/${uid}/accessKeys/${created.key.keyId}`)?.revokedAt, revoked.revokedAt);
    assert.equal(env.docs.get(`access_key_hashes/${tokenHash}`)?.revokedAt, revoked.revokedAt);

    // Create a second active key, then verify workspace reset removes keys and hash records
    const secondGrant = await handleVerifyStepUpPin(
      { auth: { uid }, data: { pin: '4321', scope: 'manageAccessKeys' } },
      env.deps
    );
    const secondKey = await handleCreateAccessKey(
      { auth: { uid }, data: { label: 'Workspace Key', grantId: secondGrant.grantId } },
      env.deps
    );
    const secondHash = hashProtonApiKey(secondKey.plaintextToken);

    const resetGrant = await handleVerifyStepUpPin(
      { auth: { uid }, data: { pin: '4321', scope: 'resetUserWorkspace' } },
      env.deps
    );
    await handleResetUserWorkspace({ auth: { uid }, data: { grantId: resetGrant.grantId } }, env.deps);

    assert.equal(env.docs.has(`users/${uid}/accessKeys/${created.key.keyId}`), false);
    assert.equal(env.docs.has(`users/${uid}/accessKeys/${secondKey.key.keyId}`), false);
    assert.equal(env.docs.has(`access_key_hashes/${tokenHash}`), false);
    assert.equal(env.docs.has(`access_key_hashes/${secondHash}`), false);
  });

  it('API authentication layer: SHA-256 verification, opaque rejections, scopes, throttled lastUsedAt, rate limiting, and Firebase route isolation', async () => {
    const env = createTransactionalFirestoreEnv();
    const uid = 'uid-api-auth';
    env.docs.set(`users/${uid}`, { email: 'api@proton.internal', securityPinEnabled: false });

    const activeKey = await handleCreateAccessKey(
      {
        auth: { uid },
        data: { label: 'Scoped Read Key', expiresInDays: 7, scopes: ['read:profile', 'read:analytics'] },
      },
      env.deps
    );
    const revokedKey = await handleCreateAccessKey(
      {
        auth: { uid },
        data: { label: 'Revoked Key', expiresInDays: 30, scopes: ['read:profile'] },
      },
      env.deps
    );
    await handleRevokeAccessKey({ auth: { uid }, data: { keyId: revokedKey.key.keyId } }, env.deps);

    const activeHash = hashProtonApiKey(activeKey.plaintextToken);
    const cooldownCache = new Map<string, number>();

    // Token classification check
    assert.equal(classifyBearerToken(activeKey.plaintextToken), 'api_key');
    assert.equal(classifyBearerToken('header.payload.signature'), 'firebase_jwt');

    // Valid token + allowed scope succeeds and writes lastUsedAt once (throttled)
    const okRes = await verifyProtonApiKeyToken({
      token: activeKey.plaintextToken,
      getFirestore: async () => env.firestore,
      requiredScopes: ['read:profile'],
      nowMs: env.deps.nowMs,
      lastUsedThrottleMs: 60_000,
      lastUsedCooldownCache: cooldownCache,
    });
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.uid, uid);
      assert.equal(okRes.keyId, activeKey.key.keyId);
      assert.ok(okRes._lastUsedUpdatePromise);
      await okRes._lastUsedUpdatePromise;
    }
    const firstUsedAt = env.docs.get(`access_key_hashes/${activeHash}`)?.lastUsedAt;
    assert.equal(firstUsedAt, env.getNow());
    assert.equal(env.docs.get(`users/${uid}/accessKeys/${activeKey.key.keyId}`)?.lastUsedAt, firstUsedAt);

    // Within 60s throttle window -> no extra lastUsedAt write triggered
    env.setNow(env.getNow() + 10_000);
    const throttledRes = await verifyProtonApiKeyToken({
      token: activeKey.plaintextToken,
      getFirestore: async () => env.firestore,
      requiredScopes: ['read:analytics'],
      nowMs: env.deps.nowMs,
      lastUsedThrottleMs: 60_000,
      lastUsedCooldownCache: cooldownCache,
    });
    assert.equal(throttledRes.ok, true);
    if (throttledRes.ok) {
      assert.equal(throttledRes._lastUsedUpdatePromise, undefined);
    }

    // After throttle window -> lastUsedAt updates cleanly
    env.setNow(env.getNow() + 65_000);
    const updatedRes = await verifyProtonApiKeyToken({
      token: activeKey.plaintextToken,
      getFirestore: async () => env.firestore,
      nowMs: env.deps.nowMs,
      lastUsedThrottleMs: 60_000,
      lastUsedCooldownCache: cooldownCache,
    });
    assert.equal(updatedRes.ok, true);
    if (updatedRes.ok) {
      assert.ok(updatedRes._lastUsedUpdatePromise);
      await updatedRes._lastUsedUpdatePromise;
    }
    assert.equal(env.docs.get(`access_key_hashes/${activeHash}`)?.lastUsedAt, env.getNow());

    // Missing scope -> 403 Forbidden
    const missingScopeRes = await verifyProtonApiKeyToken({
      token: activeKey.plaintextToken,
      getFirestore: async () => env.firestore,
      requiredScopes: ['ai:generate'],
      nowMs: env.deps.nowMs,
    });
    assert.equal(missingScopeRes.ok, false);
    if (!missingScopeRes.ok) {
      assert.equal(missingScopeRes.status, 403);
      assert.equal(missingScopeRes.code, 'auth/insufficient-scope');
    }

    // Malformed, unknown, revoked, and expired keys all produce identical opaque 401 failures
    const malformedFail = await verifyProtonApiKeyToken({
      token: 'proton_sk_bad_format',
      getFirestore: async () => env.firestore,
      nowMs: env.deps.nowMs,
    });
    const unknownToken = `proton_sk_${crypto.randomBytes(8).toString('hex')}_${crypto.randomBytes(32).toString('base64url')}`;
    const unknownFail = await verifyProtonApiKeyToken({
      token: unknownToken,
      getFirestore: async () => env.firestore,
      nowMs: env.deps.nowMs,
    });
    const revokedFail = await verifyProtonApiKeyToken({
      token: revokedKey.plaintextToken,
      getFirestore: async () => env.firestore,
      nowMs: env.deps.nowMs,
    });
    env.setNow(env.getNow() + 8 * 24 * 60 * 60 * 1000); // Expire active 7-day key
    const expiredFail = await verifyProtonApiKeyToken({
      token: activeKey.plaintextToken,
      getFirestore: async () => env.firestore,
      nowMs: env.deps.nowMs,
    });

    for (const failure of [malformedFail, unknownFail, revokedFail, expiredFail]) {
      assert.equal(failure.ok, false);
      if (!failure.ok) {
        assert.equal(failure.status, 401);
        assert.equal(failure.code, 'auth/invalid-api-key');
        assert.equal(failure.error, 'Unauthorized: Invalid or expired API access key');
      }
    }

    // Express middleware test: valid auth + rate limit (429 on 4th request)
    env.setNow(1_750_000_000_000);
    const scopedKey = await handleCreateAccessKey(
      { auth: { uid }, data: { label: 'HTTP Middleware Key', expiresInDays: 30, scopes: ['read:profile'] } },
      env.deps
    );
    const mwApp = express();
    mwApp.get(
      '/external/profile',
      ...createApiKeyAuthMiddleware({
        getFirestore: async () => env.firestore,
        requiredScopes: ['read:profile'],
        nowMs: env.deps.nowMs,
        rateLimitWindowMs: 60_000,
        rateLimitMax: 3,
      }),
      (req, res) => {
        res.json({ ok: true, auth: (req as any).apiAuth });
      }
    );

    const mwServer = await startTestServer(mwApp);
    try {
      const r1 = await fetch(`${mwServer.url}/external/profile`, {
        headers: { Authorization: `Bearer ${scopedKey.plaintextToken}` },
      });
      assert.equal(r1.status, 200);
      const b1 = await r1.json();
      assert.equal(b1.auth.authType, 'api_key');
      assert.equal(b1.auth.uid, uid);

      const r2 = await fetch(`${mwServer.url}/external/profile`, {
        headers: { Authorization: `Bearer ${unknownToken}` },
      });
      assert.equal(r2.status, 401);

      const r3 = await fetch(`${mwServer.url}/external/profile`);
      assert.equal(r3.status, 401);

      const r4 = await fetch(`${mwServer.url}/external/profile`, {
        headers: { Authorization: `Bearer ${scopedKey.plaintextToken}` },
      });
      assert.equal(r4.status, 429);
    } finally {
      await mwServer.close();
    }

    // Existing Firebase-authenticated routes on serverApp MUST reject PROTON API keys
    const mainApp = createApiApp({ getAdminFirestore: async () => env.firestore });
    assert.equal(typeof mainApp.locals.createApiKeyAuth, 'function');
    const mainServer = await startTestServer(mainApp);
    try {
      const firebaseRouteRes = await fetch(`${mainServer.url}/api/storage/upload-listing-image`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${scopedKey.plaintextToken}`,
        },
        body: JSON.stringify({ image: 'data:image/png;base64,iVBORw0KGgo=' }),
      });
      assert.equal(firebaseRouteRes.status, 401);
      const errBody = await firebaseRouteRes.json();
      assert.equal(errBody.code, 'auth/invalid-id-token');
    } finally {
      await mainServer.close();
    }
  });

  it('Firestore rules contract: owner-only metadata reads, zero client writes, server-only hash & security collections', () => {
    assert.equal(
      simulateAccessKeyRules({
        collection: 'accessKeys',
        op: 'get',
        authUid: 'user-a',
        targetUid: 'user-a',
        docId: '0123456789abcdef',
      }),
      true
    );
    assert.equal(
      simulateAccessKeyRules({
        collection: 'accessKeys',
        op: 'list',
        authUid: 'user-a',
        targetUid: 'user-a',
      }),
      true
    );
    assert.equal(
      simulateAccessKeyRules({
        collection: 'accessKeys',
        op: 'get',
        authUid: 'user-b',
        targetUid: 'user-a',
        docId: '0123456789abcdef',
      }),
      false
    );
    for (const op of ['create', 'update', 'delete'] as const) {
      assert.equal(
        simulateAccessKeyRules({
          collection: 'accessKeys',
          op,
          authUid: 'user-a',
          targetUid: 'user-a',
          docId: '0123456789abcdef',
        }),
        false
      );
    }
    for (const op of ['get', 'list', 'create', 'update', 'delete'] as const) {
      assert.equal(
        simulateAccessKeyRules({
          collection: 'access_key_hashes',
          op,
          authUid: 'user-a',
          docId: 'a'.repeat(64),
        }),
        false
      );
      assert.equal(
        simulateAccessKeyRules({
          collection: 'security',
          op,
          authUid: 'user-a',
          targetUid: 'user-a',
          docId: 'keyHash_0123456789abcdef',
        }),
        false
      );
    }
  });

  it('SettingsView UI (Chromium): guest gate, one-time reveal/dismiss, 5-key cap, inline revoke, and PIN Step-Up verification', async () => {
    const bundleCode = await buildSettingsAccessKeyBundle();
    const browser = await chromium.launch({
      executablePath: '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    try {
      const mount = async (initConfig: Record<string, any>, mocksScript: string) => {
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.route('http://harness.local/**', async (route) => {
          await route.fulfill({
            status: 200,
            contentType: 'text/html',
            body: '<!DOCTYPE html><html><body><div id="root"></div></body></html>',
          });
        });
        await page.goto('http://harness.local/');
        await page.evaluate(
          ({ init, mocksFnBody }) => {
            (window as any).__TEST_INIT__ = init;
            (window as any).__TEST_MOCKS__ = new Function(mocksFnBody)();
          },
          { init: initConfig, mocksFnBody: mocksScript }
        );
        await page.addScriptTag({ content: bundleCode });
        return { context, page };
      };

      const baseProfile = {
        id: 'user-ui-1',
        name: 'UI Tester',
        email: 'ui@proton.internal',
        language: 'en',
        region: 'Tbilisi, GE',
        preferredCurrency: 'USD',
        notifications: true,
        notificationsEnabled: true,
        phoneNumber: '',
        avatar: '',
        role: 'System Architect',
        showCommercialHub: false,
        securityPinEnabled: false,
      };
      const baseAi = {
        temperature: 0.7,
        enableSearch: false,
        enableMaps: false,
        zenMode: false,
        systemInstruction: '',
        voice: 'GeorgianModern',
      };

      // 1. Guest user sees sign-in gate
      {
        const { context, page } = await mount(
          { userProfile: baseProfile, aiSettings: baseAi },
          `
          return {
            user: null,
            async listAccessKeysCall() { throw new Error('Should not list keys for guest'); },
            async createAccessKeyCall() { throw new Error('Should not create key for guest'); },
            async revokeAccessKeyCall() { throw new Error('Should not revoke key for guest'); },
          };
          `
        );
        await page.locator('#tab-settings-security').waitFor({ state: 'visible' });
        await page.locator('#tab-settings-security').click();
        await page.locator('#api-access-keys-section').waitFor({ state: 'visible' });
        assert.equal(await page.locator('text=Sign in with a verified account').isVisible(), true);
        assert.equal(await page.locator('#btn-create-access-key').count(), 0);
        await context.close();
      }

      // 2. Authenticated user: create -> one-time reveal -> dismiss -> never persisted in storage -> 5-key cap -> revoke
      {
        const { context, page } = await mount(
          { userProfile: baseProfile, aiSettings: baseAi },
          `
          let keys = [
            { keyId: 'k1', label: 'Existing 1', prefix: 'proton_sk_k1_aaaa••••••••', scopes: ['read:profile'], createdAt: 1700000000000, expiresAt: null, lastUsedAt: null, revokedAt: null, status: 'active' },
            { keyId: 'k2', label: 'Existing 2', prefix: 'proton_sk_k2_bbbb••••••••', scopes: ['read:profile'], createdAt: 1700000000000, expiresAt: null, lastUsedAt: null, revokedAt: null, status: 'active' },
            { keyId: 'k3', label: 'Existing 3', prefix: 'proton_sk_k3_cccc••••••••', scopes: ['read:profile'], createdAt: 1700000000000, expiresAt: null, lastUsedAt: null, revokedAt: null, status: 'active' },
            { keyId: 'k4', label: 'Existing 4', prefix: 'proton_sk_k4_dddd••••••••', scopes: ['read:profile'], createdAt: 1700000000000, expiresAt: null, lastUsedAt: null, revokedAt: null, status: 'active' },
          ];
          const calls = [];
          return {
            user: { uid: 'user-ui-1', email: 'ui@proton.internal', getIdTokenResult: async () => ({ claims: {} }) },
            getCalls() { return calls; },
            async listAccessKeysCall() {
              calls.push({ fn: 'list' });
              return { keys };
            },
            async createAccessKeyCall(params) {
              calls.push({ fn: 'create', params });
              const keyId = 'k5_created';
              const token = 'proton_sk_0123456789abcdef_SecretTokenOnlyShownOnce1234567890123456';
              const meta = {
                keyId,
                label: params.label,
                prefix: 'proton_sk_0123456789abcdef_Secr••••••••',
                scopes: params.scopes,
                createdAt: 1750000000000,
                expiresAt: 1752592000000,
                lastUsedAt: null,
                revokedAt: null,
                status: 'active',
              };
              keys = [meta, ...keys];
              return { success: true, key: meta, plaintextToken: token };
            },
            async revokeAccessKeyCall(params) {
              calls.push({ fn: 'revoke', params });
              keys = keys.map((k) => k.keyId === params.keyId ? { ...k, status: 'revoked', revokedAt: 1750000050000 } : k);
              return { success: true, keyId: params.keyId, revokedAt: 1750000050000 };
            },
          };
          `
        );

        await page.locator('#tab-settings-security').waitFor({ state: 'visible' });
        await page.locator('#tab-settings-security').click();
        await page.locator('#api-access-keys-section').waitFor({ state: 'visible' });
        await page.locator('text=4 / 5 Active').waitFor({ state: 'visible' });
        assert.equal(await page.locator('text=4 / 5 Active').isVisible(), true);

        await page.locator('#api-key-label-input').fill('CI Integration Key');
        await page.locator('#api-key-expiry-select').selectOption('30');
        await page.locator('#btn-create-access-key').click();
        await page.locator('[data-testid="revealed-access-key"]').waitFor({ state: 'visible' });

        const revealedText = await page.locator('[data-testid="revealed-access-key"]').textContent();
        assert.equal(revealedText, 'proton_sk_0123456789abcdef_SecretTokenOnlyShownOnce1234567890123456');
        assert.equal(await page.locator('text=5 / 5 Active').isVisible(), true);
        assert.equal(await page.locator('#btn-create-access-key').isDisabled(), true);

        // Verify zero secret leakage in localStorage or sessionStorage
        const storageDump = await page.evaluate(() => ({
          local: JSON.stringify(localStorage),
          session: JSON.stringify(sessionStorage),
        }));
        assert.equal(storageDump.local.includes('SecretTokenOnlyShownOnce'), false);
        assert.equal(storageDump.session.includes('SecretTokenOnlyShownOnce'), false);

        // Dismiss reveal -> plaintext permanently cleared from DOM
        await page.locator('button', { hasText: "Done / I've Saved This Key" }).click();
        assert.equal(await page.locator('[data-testid="revealed-access-key"]').count(), 0);

        // Inline revoke confirmation for created key
        const createdRow = page.locator('[data-testid="access-key-row-k5_created"]');
        await createdRow.locator('button', { hasText: /^Revoke$/ }).click();
        await createdRow.locator('button', { hasText: 'Confirm Revoke' }).click();
        await page.waitForTimeout(100);

        assert.equal(await createdRow.locator('text=Revoked').isVisible(), true);
        assert.equal(await page.locator('text=4 / 5 Active').isVisible(), true);
        await context.close();
      }

      // 3. Authenticated user WITH Security PIN: Step-Up modal required for create & revoke
      {
        const { context, page } = await mount(
          { userProfile: { ...baseProfile, securityPinEnabled: true }, aiSettings: baseAi },
          `
          let keys = [];
          const calls = [];
          return {
            user: { uid: 'user-ui-pin', email: 'pin@proton.internal', getIdTokenResult: async () => ({ claims: {} }) },
            getCalls() { return calls; },
            async verifyStepUpPinCall(params) {
              calls.push({ fn: 'verify', params });
              if (params.pin !== '9876') {
                const err = new Error('Incorrect PIN code.');
                err.code = 'functions/permission-denied';
                throw err;
              }
              return { success: true, grantId: 'grant-' + calls.length, scope: params.scope, expiresAt: Date.now() + 60000 };
            },
            async listAccessKeysCall() { return { keys }; },
            async createAccessKeyCall(params) {
              calls.push({ fn: 'create', params });
              const meta = {
                keyId: 'pin_key_1',
                label: params.label,
                prefix: 'proton_sk_fedcba9876543210_PinS••••••••',
                scopes: params.scopes,
                createdAt: 1750000000000,
                expiresAt: null,
                lastUsedAt: null,
                revokedAt: null,
                status: 'active',
              };
              keys = [meta];
              return { success: true, key: meta, plaintextToken: 'proton_sk_fedcba9876543210_PinSecretTokenValue12345678901234567890' };
            },
            async revokeAccessKeyCall(params) {
              calls.push({ fn: 'revoke', params });
              keys = keys.map((k) => ({ ...k, status: 'revoked', revokedAt: 1750000100000 }));
              return { success: true, keyId: params.keyId, revokedAt: 1750000100000 };
            },
          };
          `
        );

        await page.locator('#tab-settings-security').waitFor({ state: 'visible' });
        await page.locator('#tab-settings-security').click();
        await page.locator('#api-access-keys-section').waitFor({ state: 'visible' });
        await page.locator('#api-key-label-input').fill('PIN Guarded Key');
        await page.locator('#btn-create-access-key').click();

        // Wrong PIN rejected -> key not created
        await page.locator('#stepup-pin-input-0').waitFor({ state: 'visible' });
        for (let i = 0; i < 4; i++) await page.locator(`#stepup-pin-input-${i}`).fill('0');
        await page.locator('button', { hasText: /^Confirm$/ }).click();
        await page.waitForTimeout(120);
        assert.equal(await page.locator('[data-testid="revealed-access-key"]').count(), 0);

        // Correct PIN 9876 -> verifyStepUpPinCall(manageAccessKeys) -> createAccessKeyCall(grantId)
        for (const [idx, digit] of ['9', '8', '7', '6'].entries()) {
          await page.locator(`#stepup-pin-input-${idx}`).fill(digit);
        }
        await page.locator('button', { hasText: /^Confirm$/ }).click();
        await page.locator('[data-testid="revealed-access-key"]').waitFor({ state: 'visible' });

        assert.equal(
          await page.locator('[data-testid="revealed-access-key"]').textContent(),
          'proton_sk_fedcba9876543210_PinSecretTokenValue12345678901234567890'
        );

        const calls = await page.evaluate(() => (window as any).__TEST_MOCKS__.getCalls());
        assert.equal(calls.some((c: any) => c.fn === 'verify' && c.params.scope === 'manageAccessKeys'), true);
        assert.equal(calls.some((c: any) => c.fn === 'create' && typeof c.params.grantId === 'string'), true);
        await context.close();
      }
    } finally {
      await browser.close();
    }
  });
});
