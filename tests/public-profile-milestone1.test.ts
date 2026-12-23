import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  extractPublicHandleFromPathname,
  isReservedPublicHandle,
  normalizePublicHandle,
  PUBLIC_PROFILE_HANDLE_REGEX,
  RESERVED_PUBLIC_HANDLES_LIST,
  sanitizePublicExternalUrl,
  sanitizePublicProfileInput,
  validatePublicHandle,
} from '../src/lib/publicProfile';
import { resolveRouteSeoMetadata } from '../src/lib/seo';

// ============================================================================
// 1. Handle validation, normalization & reserved words
// ============================================================================
test('validatePublicHandle accepts valid 3-30 char handles (a-z, 0-9, _, -)', () => {
  for (const valid of ['abc', 'nino_dev', 'giorgi-2026', 'a1_b2-c3', 'x'.repeat(30)]) {
    const res = validatePublicHandle(valid);
    assert.equal(res.valid, true, `Expected "${valid}" to be valid`);
    assert.equal(res.normalized, valid);
  }

  // Normalizes whitespace, leading @, and uppercase
  const normalized = validatePublicHandle('  @Nino_Studio  ');
  assert.equal(normalized.valid, true);
  assert.equal(normalized.normalized, 'nino_studio');
});

test('validatePublicHandle rejects dots (prevents vercel.json/server.ts 404)', () => {
  for (const dotted of ['nino.dev', 'a.b', 'user.json', 'first.last']) {
    const res = validatePublicHandle(dotted);
    assert.equal(res.valid, false, `Expected "${dotted}" to be rejected`);
    assert.equal(res.error, 'dot_not_allowed');
    assert.equal(PUBLIC_PROFILE_HANDLE_REGEX.test(dotted), false);
  }
});

test('validatePublicHandle enforces length bounds (3..30) and allowed charset', () => {
  assert.equal(validatePublicHandle('').error, 'empty');
  assert.equal(validatePublicHandle('  ').error, 'empty');
  assert.equal(validatePublicHandle('ab').error, 'too_short');
  assert.equal(validatePublicHandle('a'.repeat(31)).error, 'too_long');
  assert.equal(validatePublicHandle('nino dev').error, 'invalid_chars');
  assert.equal(validatePublicHandle('ნინო123').error, 'invalid_chars');
  assert.equal(validatePublicHandle('user/name').error, 'invalid_chars');
  assert.equal(validatePublicHandle('user!name').error, 'invalid_chars');
});

test('validatePublicHandle blocks reserved route & system handles', () => {
  for (const reserved of [
    'admin',
    'api',
    'market-hub',
    'market',
    'clips',
    'reels',
    'profile',
    'settings',
    'dashboard',
    'organizer',
    'business-hub',
    'creative-studio',
    'translator',
    'documentation',
    'login',
    'auth',
    'support',
    'proton',
    'root',
    'system',
    'null',
    'undefined',
  ]) {
    const res = validatePublicHandle(reserved);
    assert.equal(res.valid, false, `Expected reserved "${reserved}" to be rejected`);
    assert.equal(res.error, 'reserved');
    assert.equal(isReservedPublicHandle(reserved), true);
  }
  assert.equal(normalizePublicHandle('  @Admin '), 'admin');
});

test('extractPublicHandleFromPathname extracts only single-segment /u/{handle}', () => {
  assert.equal(extractPublicHandleFromPathname('/u/nino_dev'), 'nino_dev');
  assert.equal(extractPublicHandleFromPathname('/u/Nino_Dev/'), 'nino_dev');
  assert.equal(extractPublicHandleFromPathname('/u/nino.dev'), 'nino.dev');
  assert.equal(extractPublicHandleFromPathname('/u/'), null);
  assert.equal(extractPublicHandleFromPathname('/u'), null);
  assert.equal(extractPublicHandleFromPathname('/u/nino/extra'), null);
  assert.equal(extractPublicHandleFromPathname('/market-hub'), null);
});

test('sanitizePublicExternalUrl only allows http/https URLs', () => {
  assert.equal(sanitizePublicExternalUrl('https://example.com/work'), 'https://example.com/work');
  assert.equal(sanitizePublicExternalUrl('http://example.com'), 'http://example.com/');
  assert.equal(sanitizePublicExternalUrl('javascript:alert(1)'), '');
  assert.equal(sanitizePublicExternalUrl('data:text/html,<h1>x</h1>'), '');
  assert.equal(sanitizePublicExternalUrl('ftp://files.example.com'), '');
});

test('sanitizePublicProfileInput deduplicates skills, caps lists, and strips unsafe URLs', () => {
  const cleaned = sanitizePublicProfileInput({
    handle: '@Nino_Dev',
    displayName: '  Nino Beridze  ',
    headline: 'Frontend Engineer',
    professionKey: 'developer',
    bio: 'Building clean web apps.',
    location: 'Tbilisi',
    avatarUrl: 'javascript:alert(1)',
    coverUrl: 'https://cdn.example.com/cover.jpg',
    skills: ['React', 'react', 'TypeScript', ...Array.from({ length: 20 }, (_, i) => `Skill${i}`)],
    portfolioItems: Array.from({ length: 15 }, (_, i) => ({
      id: `p${i}`,
      title: `Project ${i}`,
      externalUrl: i === 0 ? 'javascript:void(0)' : `https://example.com/${i}`,
    })),
    contacts: {
      website: 'https://nino.example.com',
      github: 'javascript:alert(2)',
      email: 'nino@example.com',
    },
    availability: 'available',
    themePreset: 'minimal',
    isPublished: true,
    showListings: true,
    showReviews: true,
  });

  assert.equal(cleaned.handle, 'nino_dev');
  assert.equal(cleaned.displayName, 'Nino Beridze');
  assert.equal(cleaned.avatarUrl, '');
  assert.equal(cleaned.coverUrl, 'https://cdn.example.com/cover.jpg');
  assert.equal(cleaned.skills.length, 12);
  assert.equal(cleaned.portfolioItems.length, 12);
  assert.equal(cleaned.portfolioItems[0].externalUrl, undefined);
  assert.equal(cleaned.contacts.website, 'https://nino.example.com/');
  assert.equal(cleaned.contacts.github, undefined);
});

// ============================================================================
// 2. SEO routing checks for /u/{handle}
// ============================================================================
test('resolveRouteSeoMetadata marks valid /u/{handle} as indexable and invalid /u/* as noindex', () => {
  const valid = resolveRouteSeoMetadata({
    pathname: '/u/Nino_Dev/',
    language: 'ka',
    baseUrl: 'https://proton-core-final.vercel.app',
  });
  assert.equal(valid.isPublicRoute, true);
  assert.equal(valid.indexable, true);
  assert.equal(valid.robots, 'index, follow');
  assert.equal(valid.canonicalUrl, 'https://proton-core-final.vercel.app/u/nino_dev');

  for (const invalidPath of ['/u', '/u/', '/u/invalid.user', '/u/admin', '/u/ab', '/u/a/b']) {
    const seo = resolveRouteSeoMetadata({ pathname: invalidPath });
    assert.equal(seo.isPublicRoute, false, `Expected ${invalidPath} not to be public`);
    assert.equal(seo.indexable, false, `Expected ${invalidPath} to be noindex`);
    assert.equal(seo.robots, 'noindex, nofollow');
    assert.equal(seo.canonicalUrl, null);
  }
});

// ============================================================================
// 3. Static Firestore Rules & Indexes contract verification
// ============================================================================
const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const indexesPath = path.resolve(process.cwd(), 'firestore.indexes.json');
const rulesText = fs.readFileSync(rulesPath, 'utf8');
const indexesJson = JSON.parse(fs.readFileSync(indexesPath, 'utf8'));

test('firestore.rules defines every reserved handle from RESERVED_PUBLIC_HANDLES_LIST', () => {
  const match = rulesText.match(/function isReservedPublicHandle\(handle\)\s*\{[\s\S]*?return handle in \[([\s\S]*?)\];/);
  assert.ok(match, 'isReservedPublicHandle helper must exist in firestore.rules');
  const rulesHandles = new Set(
    Array.from(match[1].matchAll(/'([^']+)'/g)).map((m) => m[1])
  );
  for (const handle of RESERVED_PUBLIC_HANDLES_LIST) {
    assert.ok(rulesHandles.has(handle), `Missing reserved handle "${handle}" in firestore.rules`);
  }
});

test('firestore.rules forbids list/enumeration and enforces resource==null owner get on public_profiles', () => {
  assert.match(
    rulesText,
    /match \/usernames\/\{handle\}[\s\S]*?allow get:\s*if isSignedIn\(\)\s*&& isValidPublicHandle\(handle\)\s*&& \(resource == null \|\| isOwner\(resource\.data\.uid\)\);/
  );
  assert.match(rulesText, /match \/usernames\/\{handle\}[\s\S]*?allow list:\s*if false;/);
  assert.match(rulesText, /match \/usernames\/\{handle\}[\s\S]*?allow update:\s*if false;/);
  assert.match(rulesText, /match \/public_profiles\/\{uid\}[\s\S]*?allow list:\s*if false;/);
  assert.match(
    rulesText,
    /resource == null \? isOwner\(uid\) : \(resource\.data\.isPublished == true \|\| isOwner\(uid\)\)/
  );
  // Atomic cross-document getAfter/existsAfter checks
  assert.match(rulesText, /getAfter\(\/databases\/\$\(database\)\/documents\/public_profiles\/\$\(incoming\(\)\.uid\)\)\.data\.handle == handle/);
  assert.match(rulesText, /getAfter\(\/databases\/\$\(database\)\/documents\/usernames\/\$\(incoming\(\)\.handle\)\)\.data\.uid == uid/);
});

test('firestore.rules hardens market_messages with MH-03 dual-branch trusted-source verification', () => {
  const msgMatch = rulesText.match(/match \/market_messages\/\{messageId\}\s*\{([\s\S]*?)\n    \}/);
  assert.ok(msgMatch, 'market_messages match block must exist');
  const block = msgMatch[1];
  assert.match(block, /incoming\(\)\.keys\(\)\.hasOnly\(/);
  assert.match(block, /incoming\(\)\.conversationId == incoming\(\)\.listingId \+ '_' \+ incoming\(\)\.buyerId/);
  assert.match(block, /incoming\(\)\.receiverId == \(request\.auth\.uid == incoming\(\)\.sellerId \? incoming\(\)\.buyerId : incoming\(\)\.sellerId\)/);
  assert.match(block, /incoming\(\)\.createdAt == request\.time/);
  assert.match(block, /isTrustedMarketMessageSource\(incoming\(\)\)/);
  assert.match(rulesText, /function isTrustedMarketMessageSource\(data\)/);
  assert.match(rulesText, /function isTrustedExistingConversationForMessage\(data\)/);
  assert.match(rulesText, /function isTrustedOrderForMessage\(data\)/);
  assert.match(rulesText, /listings\/\$\(data\.listingId\)/);
  assert.match(rulesText, /market_conversations\/\$\(data\.conversationId\)/);
  assert.match(rulesText, /orders\/\$\(data\.orderId\)/);
});

test('firestore.indexes.json contains both required Milestone 1 composite indexes', () => {
  const hasListingsIndex = indexesJson.indexes.some(
    (idx: any) =>
      idx.collectionGroup === 'listings' &&
      idx.fields.length === 3 &&
      idx.fields[0].fieldPath === 'sellerId' &&
      idx.fields[0].order === 'ASCENDING' &&
      idx.fields[1].fieldPath === 'status' &&
      idx.fields[1].order === 'ASCENDING' &&
      idx.fields[2].fieldPath === 'createdAt' &&
      idx.fields[2].order === 'DESCENDING'
  );
  const hasReviewsIndex = indexesJson.indexes.some(
    (idx: any) =>
      idx.collectionGroup === 'seller_reviews' &&
      idx.fields.length === 2 &&
      idx.fields[0].fieldPath === 'sellerId' &&
      idx.fields[0].order === 'ASCENDING' &&
      idx.fields[1].fieldPath === 'createdAt' &&
      idx.fields[1].order === 'DESCENDING'
  );
  assert.equal(hasListingsIndex, true, 'Missing listings (sellerId ASC, status ASC, createdAt DESC) index');
  assert.equal(hasReviewsIndex, true, 'Missing seller_reviews (sellerId ASC, createdAt DESC) index');
});

test('users/{uid} UserProfile model is not polluted with publicHandle in Milestone 1', () => {
  const typesText = fs.readFileSync(path.resolve(process.cwd(), 'src/types.ts'), 'utf8');
  assert.equal(typesText.includes('publicHandle'), false);
});

// ============================================================================
// 4. Security rules behavioral simulation (guest / owner / other user / atomic tx)
// ============================================================================
interface SimDoc {
  [key: string]: any;
}
interface SimDb {
  usernames: Record<string, SimDoc>;
  public_profiles: Record<string, SimDoc>;
}

const SERVER_TIME = '__SERVER_TIME__';

function canGetUsername(handle: string): boolean {
  return PUBLIC_PROFILE_HANDLE_REGEX.test(handle);
}

function canGetPublicProfile(
  authUid: string | null,
  targetUid: string,
  existingDoc: SimDoc | null
): boolean {
  if (!existingDoc) return authUid === targetUid;
  return existingDoc.isPublished === true || authUid === targetUid;
}

function canCommitAtomicTx(
  authUid: string | null,
  before: SimDb,
  after: SimDb
): { ok: boolean; reason?: string } {
  if (!authUid) return { ok: false, reason: 'unauthenticated' };

  const allHandles = new Set([...Object.keys(before.usernames), ...Object.keys(after.usernames)]);
  for (const h of allHandles) {
    const prev = before.usernames[h];
    const next = after.usernames[h];
    if (!prev && next) {
      // create
      if (!PUBLIC_PROFILE_HANDLE_REGEX.test(h) || isReservedPublicHandle(h)) {
        return { ok: false, reason: 'invalid_or_reserved_handle' };
      }
      if (next.uid !== authUid || next.createdAt !== SERVER_TIME || next.updatedAt !== SERVER_TIME) {
        return { ok: false, reason: 'bad_username_create_payload' };
      }
      const afterProfile = after.public_profiles[next.uid];
      if (!afterProfile || afterProfile.handle !== h) {
        return { ok: false, reason: 'orphan_username_hoarding_blocked' };
      }
    } else if (prev && next && prev !== next) {
      return { ok: false, reason: 'username_update_forbidden' };
    } else if (prev && !next) {
      // delete
      if (prev.uid !== authUid) return { ok: false, reason: 'not_owner_username_delete' };
      const afterProfile = after.public_profiles[prev.uid];
      if (afterProfile && afterProfile.handle === h) {
        return { ok: false, reason: 'dangling_profile_handle_blocked' };
      }
    }
  }

  const allUids = new Set([...Object.keys(before.public_profiles), ...Object.keys(after.public_profiles)]);
  for (const uid of allUids) {
    const prev = before.public_profiles[uid];
    const next = after.public_profiles[uid];
    if (!prev && next) {
      if (uid !== authUid) return { ok: false, reason: 'not_owner_profile_create' };
      const afterHandle = after.usernames[next.handle];
      if (!afterHandle || afterHandle.uid !== uid) {
        return { ok: false, reason: 'missing_username_claim' };
      }
    } else if (prev && next && prev !== next) {
      if (uid !== authUid) return { ok: false, reason: 'not_owner_profile_update' };
      if (next.uid !== prev.uid || next.createdAt !== prev.createdAt || next.updatedAt !== SERVER_TIME) {
        return { ok: false, reason: 'immutable_field_violation' };
      }
      if (next.handle !== prev.handle) {
        if (after.usernames[prev.handle]) return { ok: false, reason: 'old_handle_not_released' };
        if (after.usernames[next.handle]?.uid !== uid) return { ok: false, reason: 'new_handle_not_claimed' };
      }
    } else if (prev && !next) {
      if (uid !== authUid) return { ok: false, reason: 'not_owner_profile_delete' };
      if (after.usernames[prev.handle]) return { ok: false, reason: 'handle_not_released_on_delete' };
    }
  }

  return { ok: true };
}

test('rules simulation: guest, owner, and other-user read matrix', () => {
  assert.equal(canGetUsername('nino_dev'), true);
  assert.equal(canGetUsername('nino.dev'), false);

  const published = { uid: 'u1', isPublished: true };
  const draft = { uid: 'u1', isPublished: false };

  // Guest
  assert.equal(canGetPublicProfile(null, 'u1', published), true);
  assert.equal(canGetPublicProfile(null, 'u1', draft), false);
  assert.equal(canGetPublicProfile(null, 'u1', null), false);

  // Owner (including resource == null before first profile creation)
  assert.equal(canGetPublicProfile('u1', 'u1', published), true);
  assert.equal(canGetPublicProfile('u1', 'u1', draft), true);
  assert.equal(canGetPublicProfile('u1', 'u1', null), true);

  // Other authenticated user
  assert.equal(canGetPublicProfile('u2', 'u1', published), true);
  assert.equal(canGetPublicProfile('u2', 'u1', draft), false);
  assert.equal(canGetPublicProfile('u2', 'u1', null), false);
});

test('rules simulation: atomic create, rename, delete pass; hoarding & hijack fail', () => {
  const empty: SimDb = { usernames: {}, public_profiles: {} };

  // Orphan handle hoarding blocked
  assert.equal(
    canCommitAtomicTx('u1', empty, {
      usernames: { nino_dev: { uid: 'u1', createdAt: SERVER_TIME, updatedAt: SERVER_TIME } },
      public_profiles: {},
    }).reason,
    'orphan_username_hoarding_blocked'
  );

  // Valid atomic create
  const created: SimDb = {
    usernames: { nino_dev: { uid: 'u1', createdAt: SERVER_TIME, updatedAt: SERVER_TIME } },
    public_profiles: {
      u1: { uid: 'u1', handle: 'nino_dev', createdAt: SERVER_TIME, updatedAt: SERVER_TIME },
    },
  };
  assert.equal(canCommitAtomicTx('u1', empty, created).ok, true);

  // Valid atomic rename (old released + new claimed)
  const renamed: SimDb = {
    usernames: { nino_studio: { uid: 'u1', createdAt: SERVER_TIME, updatedAt: SERVER_TIME } },
    public_profiles: {
      u1: { uid: 'u1', handle: 'nino_studio', createdAt: SERVER_TIME, updatedAt: SERVER_TIME },
    },
  };
  assert.equal(canCommitAtomicTx('u1', created, renamed).ok, true);

  // Rename without releasing old handle blocked
  assert.equal(
    canCommitAtomicTx('u1', created, {
      usernames: {
        ...created.usernames,
        nino_studio: { uid: 'u1', createdAt: SERVER_TIME, updatedAt: SERVER_TIME },
      },
      public_profiles: renamed.public_profiles,
    }).reason,
    'old_handle_not_released'
  );

  // Other user hijack blocked
  assert.equal(
    canCommitAtomicTx('u2', created, { usernames: {}, public_profiles: {} }).reason,
    'not_owner_username_delete'
  );

  // Valid atomic delete
  assert.equal(canCommitAtomicTx('u1', renamed, empty).ok, true);
});
