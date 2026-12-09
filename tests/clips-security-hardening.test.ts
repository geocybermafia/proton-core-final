import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ClipSecurityError,
  addClipCommentInTransaction,
  assertCanEditClip,
  buildVerifiedClipCreatePayload,
  deleteClipAndCommentsInBatch,
  deleteClipCommentInTransaction,
  toggleClipLikeInTransaction,
  validateClipTrimBounds,
} from '../src/lib/clipsSecurity';
import { processClipDeletedCleanup } from '../functions/src/index';

// ============================================================================
// PROTON CLIPS SECURITY HARDENING & CONCURRENCY VERIFICATION SUITE
// ============================================================================
// 1. Static policy & regression checks on firestore.rules, UI, blueprint, and Functions
// 2. Deterministic Firestore Rules evaluator mirroring Section 9 (`clips`, `likes`, `comments`)
// 3. Unit + optimistic-concurrency transaction tests for src/lib/clipsSecurity.ts
// 4. Multi-batch cleanup verification for processClipDeletedCleanup (Cloud Functions)
// ============================================================================

const ROOT = process.cwd();
const RULES_PATH = path.resolve(ROOT, 'firestore.rules');
const SERVER_TS = { __serverTimestamp: true as const };

type AuthCtx = { uid: string } | null;

interface InMemoryClipsDb {
  listings: Map<string, Record<string, any>>;
  clips: Map<string, Record<string, any>>;
  likes: Map<string, Record<string, any>>; // key: `${clipId}/${userId}`
  comments: Map<string, Record<string, any>>; // key: `${clipId}/${commentId}`
}

function clone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val));
}

function isValidId(id: unknown): id is string {
  return typeof id === 'string' && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

function getClipCount(data: Record<string, any>, key: string): number {
  const val = data[key];
  return typeof val === 'number' && Number.isInteger(val) && val >= 0 ? val : 0;
}

function isClipImageUrlOrEmpty(val: unknown, maxLen: number): boolean {
  if (typeof val !== 'string' || val.length > maxLen) return false;
  return (
    val === '' ||
    /^https?:\/\/.+/.test(val) ||
    /^data:image\/(jpeg|jpg|png|webp);base64,.+/.test(val)
  );
}

function computeAffectedKeys(existing: Record<string, any>, incoming: Record<string, any>): string[] {
  const keys = new Set([...Object.keys(existing), ...Object.keys(incoming)]);
  const changed: string[] = [];
  for (const k of keys) {
    const inOld = k in existing;
    const inNew = k in incoming;
    if (inOld !== inNew || JSON.stringify(existing[k]) !== JSON.stringify(incoming[k])) {
      changed.push(k);
    }
  }
  return changed;
}

function isValidClipProductInfo(
  db: InMemoryClipsDb,
  info: unknown,
  productId: string
): boolean {
  if (!info || typeof info !== 'object' || Array.isArray(info)) return false;
  const map = info as Record<string, any>;
  const keys = Object.keys(map);
  if (!['id', 'title', 'price'].every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => ['id', 'title', 'price', 'image', 'category'].includes(k))) return false;
  if (typeof map.id !== 'string' || map.id !== productId) return false;
  if (typeof map.title !== 'string' || map.title.length < 1 || map.title.length > 200) return false;
  if (typeof map.price !== 'number' || !Number.isFinite(map.price) || map.price < 0) return false;
  const listing = db.listings.get(productId);
  if (!listing || map.price !== listing.price) return false;
  if ('image' in map && map.image !== null && !isClipImageUrlOrEmpty(map.image, 2000)) return false;
  if (
    'category' in map &&
    map.category !== null &&
    (typeof map.category !== 'string' || map.category.length > 100)
  ) {
    return false;
  }
  return true;
}

function isValidClipShape(db: InMemoryClipsDb, data: Record<string, any>): boolean {
  const keys = Object.keys(data);
  if (!['videoUrl', 'caption', 'creatorId', 'creatorName', 'createdAt'].every((k) => keys.includes(k))) {
    return false;
  }
  const allowed = [
    'videoUrl',
    'caption',
    'soundName',
    'creatorId',
    'creatorName',
    'creatorAvatar',
    'thumbnailUrl',
    'duration',
    'likesCount',
    'likes',
    'commentsCount',
    'lastCommentOpId',
    'createdAt',
    'productId',
    'productInfo',
    'trimStart',
    'trimEnd',
  ];
  if (!keys.every((k) => allowed.includes(k))) return false;

  if (
    typeof data.videoUrl !== 'string' ||
    data.videoUrl.length < 1 ||
    data.videoUrl.length > 2000 ||
    !/^https?:\/\/.+/.test(data.videoUrl)
  ) {
    return false;
  }
  if (typeof data.caption !== 'string' || data.caption.length > 500) return false;
  if (!isValidId(data.creatorId)) return false;
  if (typeof data.creatorName !== 'string' || data.creatorName.length < 1 || data.creatorName.length > 200) {
    return false;
  }
  if (
    'soundName' in data &&
    data.soundName !== null &&
    (typeof data.soundName !== 'string' || data.soundName.length > 200)
  ) {
    return false;
  }
  if ('creatorAvatar' in data && data.creatorAvatar !== null && !isClipImageUrlOrEmpty(data.creatorAvatar, 2000)) {
    return false;
  }
  if ('thumbnailUrl' in data && data.thumbnailUrl !== null && !isClipImageUrlOrEmpty(data.thumbnailUrl, 500000)) {
    return false;
  }
  if (
    'duration' in data &&
    data.duration !== null &&
    (typeof data.duration !== 'number' || data.duration < 0 || data.duration > 3600)
  ) {
    return false;
  }
  if ('likesCount' in data && (!Number.isInteger(data.likesCount) || data.likesCount < 0)) return false;
  if ('commentsCount' in data && (!Number.isInteger(data.commentsCount) || data.commentsCount < 0)) return false;
  if ('lastCommentOpId' in data && !isValidId(data.lastCommentOpId)) return false;
  if (
    'trimStart' in data &&
    data.trimStart !== null &&
    (typeof data.trimStart !== 'number' || data.trimStart < 0 || data.trimStart > 3600)
  ) {
    return false;
  }
  if ('trimEnd' in data && data.trimEnd !== null) {
    if (typeof data.trimEnd !== 'number' || data.trimEnd <= 0 || data.trimEnd > 3600) return false;
    if ('trimStart' in data && data.trimStart !== null && data.trimEnd < data.trimStart) return false;
  }

  const noProduct =
    (!('productId' in data) || data.productId === null || data.productId === '') &&
    (!('productInfo' in data) || data.productInfo === null);
  const validProduct =
    'productId' in data &&
    isValidId(data.productId) &&
    db.listings.has(data.productId) &&
    'productInfo' in data &&
    isValidClipProductInfo(db, data.productInfo, data.productId);

  return noProduct || validProduct;
}

type OpWrite =
  | { type: 'create'; col: 'clips'; id: string; data: Record<string, any> }
  | { type: 'update'; col: 'clips'; id: string; patch: Record<string, any> }
  | { type: 'delete'; col: 'clips'; id: string }
  | { type: 'create'; col: 'likes'; clipId: string; userId: string; data: Record<string, any> }
  | { type: 'update'; col: 'likes'; clipId: string; userId: string; patch: Record<string, any> }
  | { type: 'delete'; col: 'likes'; clipId: string; userId: string }
  | { type: 'create'; col: 'comments'; clipId: string; commentId: string; data: Record<string, any> }
  | { type: 'update'; col: 'comments'; clipId: string; commentId: string; patch: Record<string, any> }
  | { type: 'delete'; col: 'comments'; clipId: string; commentId: string };

/**
 * Applies a batch/transaction atomically ONLY if every write satisfies
 * the exact pre-commit and post-commit rules mirrored from `firestore.rules`.
 */
function executeRulesEvaluatedBatch(
  db: InMemoryClipsDb,
  auth: AuthCtx,
  ops: OpWrite[]
): { allowed: boolean; reason?: string } {
  const before: InMemoryClipsDb = {
    listings: new Map([...db.listings].map(([k, v]) => [k, clone(v)])),
    clips: new Map([...db.clips].map(([k, v]) => [k, clone(v)])),
    likes: new Map([...db.likes].map(([k, v]) => [k, clone(v)])),
    comments: new Map([...db.comments].map(([k, v]) => [k, clone(v)])),
  };

  const after: InMemoryClipsDb = {
    listings: new Map([...db.listings].map(([k, v]) => [k, clone(v)])),
    clips: new Map([...db.clips].map(([k, v]) => [k, clone(v)])),
    likes: new Map([...db.likes].map(([k, v]) => [k, clone(v)])),
    comments: new Map([...db.comments].map(([k, v]) => [k, clone(v)])),
  };

  for (const op of ops) {
    if (op.col === 'clips') {
      if (op.type === 'create') {
        if (after.clips.has(op.id)) return { allowed: false, reason: 'clip_already_exists' };
        after.clips.set(op.id, clone(op.data));
      } else if (op.type === 'update') {
        const cur = after.clips.get(op.id);
        if (!cur) return { allowed: false, reason: 'clip_not_found' };
        const next = { ...cur, ...clone(op.patch) };
        for (const [k, v] of Object.entries(next)) {
          if (v === undefined) delete next[k];
        }
        after.clips.set(op.id, next);
      } else if (op.type === 'delete') {
        if (!after.clips.has(op.id)) return { allowed: false, reason: 'clip_not_found' };
        after.clips.delete(op.id);
      }
    } else if (op.col === 'likes') {
      const key = `${op.clipId}/${op.userId}`;
      if (op.type === 'create') {
        if (after.likes.has(key)) return { allowed: false, reason: 'like_already_exists' };
        after.likes.set(key, clone(op.data));
      } else if (op.type === 'update') {
        return { allowed: false, reason: 'like_update_forbidden' };
      } else if (op.type === 'delete') {
        if (!after.likes.has(key)) return { allowed: false, reason: 'like_not_found' };
        after.likes.delete(key);
      }
    } else if (op.col === 'comments') {
      const key = `${op.clipId}/${op.commentId}`;
      if (op.type === 'create') {
        if (after.comments.has(key)) return { allowed: false, reason: 'comment_already_exists' };
        after.comments.set(key, clone(op.data));
      } else if (op.type === 'update') {
        return { allowed: false, reason: 'comment_update_forbidden' };
      } else if (op.type === 'delete') {
        if (!after.comments.has(key)) return { allowed: false, reason: 'comment_not_found' };
        after.comments.delete(key);
      }
    }
  }

  // Evaluate rules for every operation against (before, after)
  if (!auth?.uid) return { allowed: false, reason: 'unauthenticated' };
  const uid = auth.uid;

  for (const op of ops) {
    if (op.col === 'clips') {
      if (!isValidId(op.id)) return { allowed: false, reason: 'invalid_clip_id' };

      if (op.type === 'create') {
        const inc = after.clips.get(op.id)!;
        const ok =
          isValidClipShape(before, inc) &&
          inc.creatorId === uid &&
          JSON.stringify(inc.createdAt) === JSON.stringify(SERVER_TS) &&
          inc.likesCount === 0 &&
          inc.commentsCount === 0 &&
          (!('likes' in inc) || (Array.isArray(inc.likes) && inc.likes.length === 0)) &&
          !('lastCommentOpId' in inc);
        if (!ok) return { allowed: false, reason: 'clip_create_rule_denied' };
      } else if (op.type === 'update') {
        const ex = before.clips.get(op.id)!;
        const inc = after.clips.get(op.id)!;
        const affected = computeAffectedKeys(ex, inc);

        const isLikeBranch =
          affected.every((k) => k === 'likesCount') &&
          Number.isInteger(inc.likesCount) &&
          inc.likesCount === getClipCount(ex, 'likesCount') + 1 &&
          !before.likes.has(`${op.id}/${uid}`) &&
          after.likes.has(`${op.id}/${uid}`);

        const isUnlikeBranch =
          affected.every((k) => k === 'likesCount') &&
          Number.isInteger(inc.likesCount) &&
          getClipCount(ex, 'likesCount') >= 1 &&
          inc.likesCount === getClipCount(ex, 'likesCount') - 1 &&
          before.likes.has(`${op.id}/${uid}`) &&
          !after.likes.has(`${op.id}/${uid}`);

        const isCommentCreateBranch =
          affected.every((k) => ['commentsCount', 'lastCommentOpId'].includes(k)) &&
          Number.isInteger(inc.commentsCount) &&
          inc.commentsCount === getClipCount(ex, 'commentsCount') + 1 &&
          isValidId(inc.lastCommentOpId) &&
          !before.comments.has(`${op.id}/${inc.lastCommentOpId}`) &&
          after.comments.has(`${op.id}/${inc.lastCommentOpId}`) &&
          after.comments.get(`${op.id}/${inc.lastCommentOpId}`)?.userId === uid &&
          after.comments.get(`${op.id}/${inc.lastCommentOpId}`)?.clipId === op.id;

        const isCommentDeleteBranch =
          affected.every((k) => ['commentsCount', 'lastCommentOpId'].includes(k)) &&
          Number.isInteger(inc.commentsCount) &&
          getClipCount(ex, 'commentsCount') >= 1 &&
          inc.commentsCount === getClipCount(ex, 'commentsCount') - 1 &&
          isValidId(inc.lastCommentOpId) &&
          before.comments.has(`${op.id}/${inc.lastCommentOpId}`) &&
          !after.comments.has(`${op.id}/${inc.lastCommentOpId}`) &&
          (before.comments.get(`${op.id}/${inc.lastCommentOpId}`)?.userId === uid || ex.creatorId === uid);

        const isCreatorEditBranch =
          ex.creatorId === uid &&
          inc.creatorId === ex.creatorId &&
          inc.videoUrl === ex.videoUrl &&
          JSON.stringify(inc.createdAt) === JSON.stringify(ex.createdAt) &&
          affected.every((k) =>
            ['caption', 'soundName', 'productId', 'productInfo', 'trimStart', 'trimEnd'].includes(k)
          ) &&
          isValidClipShape(before, inc);

        if (
          !isLikeBranch &&
          !isUnlikeBranch &&
          !isCommentCreateBranch &&
          !isCommentDeleteBranch &&
          !isCreatorEditBranch
        ) {
          return { allowed: false, reason: 'clip_update_rule_denied' };
        }
      } else if (op.type === 'delete') {
        const ex = before.clips.get(op.id)!;
        if (ex.creatorId !== uid) return { allowed: false, reason: 'clip_delete_rule_denied' };
      }
    } else if (op.col === 'likes') {
      if (!isValidId(op.clipId) || !isValidId(op.userId)) return { allowed: false, reason: 'invalid_like_id' };
      const key = `${op.clipId}/${op.userId}`;
      if (op.type === 'create') {
        const inc = after.likes.get(key)!;
        const incKeys = Object.keys(inc);
        const validPayload =
          ['userId', 'clipId', 'createdAt'].every((k) => incKeys.includes(k)) &&
          incKeys.every((k) => ['userId', 'clipId', 'createdAt'].includes(k)) &&
          inc.userId === uid &&
          op.userId === uid &&
          inc.clipId === op.clipId &&
          JSON.stringify(inc.createdAt) === JSON.stringify(SERVER_TS);
        const preClip = before.clips.get(op.clipId);
        const postClip = after.clips.get(op.clipId);
        const atomicOk =
          Boolean(preClip && postClip) &&
          Number.isInteger(postClip!.likesCount) &&
          postClip!.likesCount === getClipCount(preClip!, 'likesCount') + 1;
        if (!validPayload || !atomicOk) return { allowed: false, reason: 'like_create_rule_denied' };
      } else if (op.type === 'delete') {
        const preClip = before.clips.get(op.clipId);
        const postClip = after.clips.get(op.clipId);
        const unlikeOk =
          op.userId === uid &&
          Boolean(preClip && postClip) &&
          getClipCount(preClip!, 'likesCount') >= 1 &&
          Number.isInteger(postClip!.likesCount) &&
          postClip!.likesCount === getClipCount(preClip!, 'likesCount') - 1;
        const parentDeleteOk = Boolean(preClip && preClip.creatorId === uid && !postClip);
        if (!unlikeOk && !parentDeleteOk) return { allowed: false, reason: 'like_delete_rule_denied' };
      }
    } else if (op.col === 'comments') {
      if (!isValidId(op.clipId) || !isValidId(op.commentId)) return { allowed: false, reason: 'invalid_comment_id' };
      const key = `${op.clipId}/${op.commentId}`;
      if (op.type === 'create') {
        const inc = after.comments.get(key)!;
        const incKeys = Object.keys(inc);
        const validComment =
          ['clipId', 'userId', 'userName', 'text', 'createdAt'].every((k) => incKeys.includes(k)) &&
          incKeys.every((k) => ['clipId', 'userId', 'userName', 'userAvatar', 'text', 'createdAt'].includes(k)) &&
          inc.clipId === op.clipId &&
          inc.userId === uid &&
          typeof inc.userName === 'string' &&
          inc.userName.length >= 1 &&
          inc.userName.length <= 200 &&
          (!('userAvatar' in inc) || inc.userAvatar === null || isClipImageUrlOrEmpty(inc.userAvatar, 2000)) &&
          typeof inc.text === 'string' &&
          inc.text.length >= 1 &&
          inc.text.length <= 1000 &&
          JSON.stringify(inc.createdAt) === JSON.stringify(SERVER_TS);
        const preClip = before.clips.get(op.clipId);
        const postClip = after.clips.get(op.clipId);
        const atomicOk =
          Boolean(preClip && postClip) &&
          Number.isInteger(postClip!.commentsCount) &&
          postClip!.commentsCount === getClipCount(preClip!, 'commentsCount') + 1 &&
          postClip!.lastCommentOpId === op.commentId;
        if (!validComment || !atomicOk) return { allowed: false, reason: 'comment_create_rule_denied' };
      } else if (op.type === 'delete') {
        const exComment = before.comments.get(key)!;
        const preClip = before.clips.get(op.clipId);
        const postClip = after.clips.get(op.clipId);
        if (!preClip) return { allowed: false, reason: 'clip_missing_for_comment_delete' };
        const singleDeleteOk =
          (exComment.userId === uid || preClip.creatorId === uid) &&
          Boolean(postClip) &&
          getClipCount(preClip, 'commentsCount') >= 1 &&
          Number.isInteger(postClip!.commentsCount) &&
          postClip!.commentsCount === getClipCount(preClip, 'commentsCount') - 1 &&
          postClip!.lastCommentOpId === op.commentId;
        const parentDeleteOk = preClip.creatorId === uid && !postClip;
        if (!singleDeleteOk && !parentDeleteOk) return { allowed: false, reason: 'comment_delete_rule_denied' };
      }
    }
  }

  // Commit state
  db.clips = after.clips;
  db.likes = after.likes;
  db.comments = after.comments;
  return { allowed: true };
}

function createSeededDb(): InMemoryClipsDb {
  const db: InMemoryClipsDb = {
    listings: new Map(),
    clips: new Map(),
    likes: new Map(),
    comments: new Map(),
  };
  db.listings.set('listing_1', {
    id: 'listing_1',
    title: 'Ceramic Espresso Set',
    price: 45,
    sellerId: 'alice',
    status: 'active',
  });
  db.clips.set('clip_1', {
    videoUrl: 'https://cdn.proton.test/clips/clip_1.mp4',
    caption: 'Handmade ceramic pour #art',
    soundName: 'Ambient Loop',
    creatorId: 'alice',
    creatorName: 'Alice Studio',
    creatorAvatar: 'https://cdn.proton.test/a/alice.jpg',
    thumbnailUrl: '',
    duration: 15,
    likesCount: 0,
    likes: [],
    commentsCount: 0,
    createdAt: SERVER_TS,
  });
  return db;
}

describe('1. Static Security Policy & Regression Guards for PROTON Clips', () => {
  it('firestore.rules enforces atomic likes/comments coupling and removes vulnerable patterns', () => {
    const rules = fs.readFileSync(RULES_PATH, 'utf8');

    // Public read invariants preserved (required by cross-project-auth-security.test.ts)
    assert.match(rules, /match \/clips\/\{clipId\}\s*\{\s*allow read:\s*if true;/);
    assert.match(rules, /match \/comments\/\{commentId\}\s*\{\s*allow read:\s*if true;/);

    // Regression checks: old vulnerable rules MUST NOT exist
    assert.doesNotMatch(rules, /affectedKeys\(\)\.hasOnly\(\['likes',\s*'likesCount'\]\)/);
    assert.doesNotMatch(rules, /affectedKeys\(\)\.hasOnly\(\['commentsCount'\]\)/);
    assert.doesNotMatch(rules, /incoming\(\)\.createdAt == request\.time \|\| incoming\(\)\.createdAt is string/);

    // Hardened constructs MUST exist
    assert.match(rules, /match \/likes\/\{userId\}/);
    assert.match(rules, /allow get:\s*if isOwner\(userId\)/);
    assert.match(rules, /allow list:\s*if false;/);
    assert.match(rules, /allow update:\s*if false;/);
    assert.match(rules, /isValidClipCreate\(incoming\(\)\)/);
    assert.match(rules, /isValidClipComment\(incoming\(\), clipId, request\.auth\.uid\)/);
    assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/clips\/\$\(clipId\)\/likes\/\$\(request\.auth\.uid\)\)/);
    assert.match(rules, /lastCommentOpId/);
  });

  it('Client UI & Cloud Functions enforce ownership, atomic transactions, and subcollection cleanup', () => {
    const clipsView = fs.readFileSync(path.resolve(ROOT, 'src/components/ClipsView.tsx'), 'utf8');
    const clipPlayer = fs.readFileSync(path.resolve(ROOT, 'src/components/clips/ClipPlayer.tsx'), 'utf8');
    const commentsDrawer = fs.readFileSync(path.resolve(ROOT, 'src/components/clips/ClipCommentsDrawer.tsx'), 'utf8');
    const blueprint = fs.readFileSync(path.resolve(ROOT, 'firebase-blueprint.json'), 'utf8');
    const functionsSrc = fs.readFileSync(path.resolve(ROOT, 'functions/src/index.ts'), 'utf8');

    // ClipsView no longer uses arrayUnion/arrayRemove for likes and uses atomic transaction helpers
    assert.doesNotMatch(clipsView, /arrayUnion|arrayRemove/);
    assert.doesNotMatch(clipsView, /Sparkles/); // preserves icon-identity-unification contract
    assert.match(clipsView, /toggleClipLikeInTransaction/);
    assert.match(clipsView, /addClipCommentInTransaction/);
    assert.match(clipsView, /deleteClipCommentInTransaction/);
    assert.match(clipsView, /deleteClipAndCommentsInBatch/);

    // ClipPlayer restricts Tag Product and Trim & Adjust strictly to clip.creatorId === currentUser?.uid
    assert.doesNotMatch(clipPlayer, /clip\.creatorId === currentUser\?\.uid \|\| \(currentUser && hasSellerListings\)/);
    assert.match(commentsDrawer, /onDeleteComment/);

    // Blueprint & Cloud Functions
    assert.match(blueprint, /"ClipLike":/);
    assert.match(blueprint, /"\/clips\/\{clipId\}\/likes\/\{userId\}"/);
    assert.match(functionsSrc, /export const onClipDeleted = onDocumentDeleted/);
  });
});

describe('2. Dirty Dozen Attack Simulations & Functional Security Matrix (Mirrored Rules)', () => {
  it('Attack 1: Arbitrary likesCount / commentsCount / float / negative spoofing is DENIED', () => {
    const db = createSeededDb();

    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        { type: 'update', col: 'clips', id: 'clip_1', patch: { likesCount: 999999 } },
      ]).allowed,
      false
    );
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'alice' }, [
        { type: 'update', col: 'clips', id: 'clip_1', patch: { likesCount: -5 } },
      ]).allowed,
      false
    );
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        { type: 'update', col: 'clips', id: 'clip_1', patch: { likesCount: 1.5 } },
      ]).allowed,
      false
    );
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        { type: 'update', col: 'clips', id: 'clip_1', patch: { commentsCount: 5000 } },
      ]).allowed,
      false
    );
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'alice' }, [
        { type: 'update', col: 'clips', id: 'clip_1', patch: { viewsCount: 100000 } },
      ]).allowed,
      false
    );
  });

  it('Attack 2: Forging or overwriting legacy likes array on create or update is DENIED', () => {
    const db = createSeededDb();

    // Update likes array directly
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: { likes: ['bob', 'fake1', 'fake2'], likesCount: 3 },
        },
      ]).allowed,
      false
    );

    // Create clip with pre-filled likes or non-zero counters
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'create',
          col: 'clips',
          id: 'clip_fake_likes',
          data: {
            videoUrl: 'https://cdn.proton.test/v.mp4',
            caption: 'Fake viral',
            creatorId: 'bob',
            creatorName: 'Bob',
            likesCount: 100,
            likes: ['u1', 'u2'],
            commentsCount: 0,
            createdAt: SERVER_TS,
          },
        },
      ]).allowed,
      false
    );
  });

  it('Attack 3: Duplicate likes, decoupled likes, and cross-user like spoofing DENIED; atomic like +1 SUCCEEDS', () => {
    const db = createSeededDb();

    // Bob creates like doc for Charlie -> DENIED
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'create',
          col: 'likes',
          clipId: 'clip_1',
          userId: 'charlie',
          data: { userId: 'charlie', clipId: 'clip_1', createdAt: SERVER_TS },
        },
        { type: 'update', col: 'clips', id: 'clip_1', patch: { likesCount: 1 } },
      ]).allowed,
      false
    );

    // Bob creates like doc WITHOUT incrementing likesCount -> DENIED
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'create',
          col: 'likes',
          clipId: 'clip_1',
          userId: 'bob',
          data: { userId: 'bob', clipId: 'clip_1', createdAt: SERVER_TS },
        },
      ]).allowed,
      false
    );

    // Bob creates like doc + bumps likesCount by +2 -> DENIED
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'create',
          col: 'likes',
          clipId: 'clip_1',
          userId: 'bob',
          data: { userId: 'bob', clipId: 'clip_1', createdAt: SERVER_TS },
        },
        { type: 'update', col: 'clips', id: 'clip_1', patch: { likesCount: 2 } },
      ]).allowed,
      false
    );

    // Legitimate atomic like -> SUCCEEDS
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'create',
          col: 'likes',
          clipId: 'clip_1',
          userId: 'bob',
          data: { userId: 'bob', clipId: 'clip_1', createdAt: SERVER_TS },
        },
        { type: 'update', col: 'clips', id: 'clip_1', patch: { likesCount: 1 } },
      ]).allowed,
      true
    );
    assert.equal(db.clips.get('clip_1')?.likesCount, 1);

    // Duplicate like by Bob -> DENIED
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'create',
          col: 'likes',
          clipId: 'clip_1',
          userId: 'bob',
          data: { userId: 'bob', clipId: 'clip_1', createdAt: SERVER_TS },
        },
        { type: 'update', col: 'clips', id: 'clip_1', patch: { likesCount: 2 } },
      ]).allowed,
      false
    );
  });

  it('Attack 4: Unliking when not liked or updating likes/{uid} DENIED; legitimate atomic unlike -1 SUCCEEDS', () => {
    const db = createSeededDb();

    // Charlie tries to unlike when he never liked -> DENIED
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'charlie' }, [
        { type: 'update', col: 'clips', id: 'clip_1', patch: { likesCount: 0 } },
      ]).allowed,
      false
    );

    // Bob likes legitimately
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'create',
          col: 'likes',
          clipId: 'clip_1',
          userId: 'bob',
          data: { userId: 'bob', clipId: 'clip_1', createdAt: SERVER_TS },
        },
        { type: 'update', col: 'clips', id: 'clip_1', patch: { likesCount: 1 } },
      ]).allowed,
      true
    );

    // Bob cannot update like doc
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        { type: 'update', col: 'likes', clipId: 'clip_1', userId: 'bob', patch: { clipId: 'clip_1' } },
      ]).allowed,
      false
    );

    // Charlie cannot delete Bob's like
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'charlie' }, [
        { type: 'delete', col: 'likes', clipId: 'clip_1', userId: 'bob' },
        { type: 'update', col: 'clips', id: 'clip_1', patch: { likesCount: 0 } },
      ]).allowed,
      false
    );

    // Bob legitimately unlikes -> SUCCEEDS
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        { type: 'delete', col: 'likes', clipId: 'clip_1', userId: 'bob' },
        { type: 'update', col: 'clips', id: 'clip_1', patch: { likesCount: 0 } },
      ]).allowed,
      true
    );
    assert.equal(db.clips.get('clip_1')?.likesCount, 0);
  });

  it('Attack 5 & 6: Decoupled comments, forged timestamps, shadow fields, and multi-comment replay DENIED; atomic comment SUCCEEDS', () => {
    const db = createSeededDb();

    // Comment without incrementing commentsCount -> DENIED
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'create',
          col: 'comments',
          clipId: 'clip_1',
          commentId: 'c_1',
          data: {
            clipId: 'clip_1',
            userId: 'bob',
            userName: 'Bob',
            text: 'Nice clip',
            createdAt: SERVER_TS,
          },
        },
      ]).allowed,
      false
    );

    // Comment with backdated string timestamp -> DENIED
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'create',
          col: 'comments',
          clipId: 'clip_1',
          commentId: 'c_bad_ts',
          data: {
            clipId: 'clip_1',
            userId: 'bob',
            userName: 'Bob',
            text: 'Nice clip',
            createdAt: '2020-01-01T00:00:00.000Z',
          },
        },
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: { commentsCount: 1, lastCommentOpId: 'c_bad_ts' },
        },
      ]).allowed,
      false
    );

    // Comment with empty text -> DENIED
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'create',
          col: 'comments',
          clipId: 'clip_1',
          commentId: 'c_empty',
          data: {
            clipId: 'clip_1',
            userId: 'bob',
            userName: 'Bob',
            text: '',
            createdAt: SERVER_TS,
          },
        },
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: { commentsCount: 1, lastCommentOpId: 'c_empty' },
        },
      ]).allowed,
      false
    );

    // Two comments created in 1 batch while bumping commentsCount only +1 -> DENIED
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'create',
          col: 'comments',
          clipId: 'clip_1',
          commentId: 'c_batch_1',
          data: { clipId: 'clip_1', userId: 'bob', userName: 'Bob', text: '1', createdAt: SERVER_TS },
        },
        {
          type: 'create',
          col: 'comments',
          clipId: 'clip_1',
          commentId: 'c_batch_2',
          data: { clipId: 'clip_1', userId: 'bob', userName: 'Bob', text: '2', createdAt: SERVER_TS },
        },
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: { commentsCount: 1, lastCommentOpId: 'c_batch_1' },
        },
      ]).allowed,
      false
    );

    // Legitimate atomic comment -> SUCCEEDS
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'create',
          col: 'comments',
          clipId: 'clip_1',
          commentId: 'c_legit_1',
          data: {
            clipId: 'clip_1',
            userId: 'bob',
            userName: 'Bob',
            userAvatar: '',
            text: 'Love this craftsmanship!',
            createdAt: SERVER_TS,
          },
        },
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: { commentsCount: 1, lastCommentOpId: 'c_legit_1' },
        },
      ]).allowed,
      true
    );
    assert.equal(db.clips.get('clip_1')?.commentsCount, 1);

    // Replaying existing commentId to inflate commentsCount again -> DENIED
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: { commentsCount: 2, lastCommentOpId: 'c_legit_1' },
        },
      ]).allowed,
      false
    );
  });

  it('Attack 7 & 8: Cross-user clip/comment edit & delete DENIED; authorized delete & batch cleanup SUCCEED', () => {
    const db = createSeededDb();

    // Seed atomic comment from Bob
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        {
          type: 'create',
          col: 'comments',
          clipId: 'clip_1',
          commentId: 'c_bob_1',
          data: { clipId: 'clip_1', userId: 'bob', userName: 'Bob', text: 'First!', createdAt: SERVER_TS },
        },
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: { commentsCount: 1, lastCommentOpId: 'c_bob_1' },
        },
      ]).allowed,
      true
    );

    // Bob cannot edit Alice's clip caption, trim, or product tag
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        { type: 'update', col: 'clips', id: 'clip_1', patch: { caption: 'Hijacked!' } },
      ]).allowed,
      false
    );
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        { type: 'update', col: 'clips', id: 'clip_1', patch: { trimStart: 2, trimEnd: 5 } },
      ]).allowed,
      false
    );
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        { type: 'delete', col: 'clips', id: 'clip_1' },
      ]).allowed,
      false
    );

    // Charlie (neither author nor clip creator) cannot delete Bob's comment
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'charlie' }, [
        { type: 'delete', col: 'comments', clipId: 'clip_1', commentId: 'c_bob_1' },
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: { commentsCount: 0, lastCommentOpId: 'c_bob_1' },
        },
      ]).allowed,
      false
    );

    // Bob deletes own comment atomically -> SUCCEEDS
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'bob' }, [
        { type: 'delete', col: 'comments', clipId: 'clip_1', commentId: 'c_bob_1' },
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: { commentsCount: 0, lastCommentOpId: 'c_bob_1' },
        },
      ]).allowed,
      true
    );
    assert.equal(db.clips.get('clip_1')?.commentsCount, 0);

    // Charlie posts comment, then Alice (clip creator) deletes entire clip + comments atomically -> SUCCEEDS
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'charlie' }, [
        {
          type: 'create',
          col: 'comments',
          clipId: 'clip_1',
          commentId: 'c_charlie_1',
          data: { clipId: 'clip_1', userId: 'charlie', userName: 'Charlie', text: 'Great', createdAt: SERVER_TS },
        },
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: { commentsCount: 1, lastCommentOpId: 'c_charlie_1' },
        },
      ]).allowed,
      true
    );

    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'alice' }, [
        { type: 'delete', col: 'comments', clipId: 'clip_1', commentId: 'c_charlie_1' },
        { type: 'delete', col: 'clips', id: 'clip_1' },
      ]).allowed,
      true
    );
    assert.equal(db.clips.has('clip_1'), false);
  });

  it('Attack 9 & 11: Unauthenticated writes, XSS URLs, immutable fields, and product price spoofing DENIED', () => {
    const db = createSeededDb();

    // Unauthenticated
    assert.equal(
      executeRulesEvaluatedBatch(db, null, [
        {
          type: 'create',
          col: 'likes',
          clipId: 'clip_1',
          userId: 'anon',
          data: { userId: 'anon', clipId: 'clip_1', createdAt: SERVER_TS },
        },
      ]).allowed,
      false
    );

    // Creator tries javascript: videoUrl -> DENIED
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'alice' }, [
        {
          type: 'create',
          col: 'clips',
          id: 'clip_xss',
          data: {
            videoUrl: 'javascript:alert(1)',
            caption: 'XSS',
            creatorId: 'alice',
            creatorName: 'Alice',
            likesCount: 0,
            commentsCount: 0,
            createdAt: SERVER_TS,
          },
        },
      ]).allowed,
      false
    );

    // Creator tries changing immutable videoUrl or creatorId -> DENIED
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'alice' }, [
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: { videoUrl: 'https://evil.test/other.mp4' },
        },
      ]).allowed,
      false
    );

    // Creator tries tagging nonexistent product or spoofing product price ($0.01 vs $45) -> DENIED
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'alice' }, [
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: {
            productId: 'nonexistent_listing',
            productInfo: { id: 'nonexistent_listing', title: 'Fake', price: 1 },
          },
        },
      ]).allowed,
      false
    );
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'alice' }, [
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: {
            productId: 'listing_1',
            productInfo: { id: 'listing_1', title: 'Ceramic Espresso Set', price: 0.01 },
          },
        },
      ]).allowed,
      false
    );

    // Legitimate product tag matching listing price -> SUCCEEDS
    assert.equal(
      executeRulesEvaluatedBatch(db, { uid: 'alice' }, [
        {
          type: 'update',
          col: 'clips',
          id: 'clip_1',
          patch: {
            productId: 'listing_1',
            productInfo: { id: 'listing_1', title: 'Ceramic Espresso Set', price: 45 },
          },
        },
      ]).allowed,
      true
    );
  });
});

describe('3. Client Transaction Helpers & Concurrency Simulation (src/lib/clipsSecurity.ts)', () => {
  it('Concurrent likes & comments via optimistic-locking transaction simulator produce zero drift', async () => {
    const store = new Map<string, Record<string, any>>();
    let storeVersion = 0;

    store.set('clips/clip_1', {
      videoUrl: 'https://cdn.proton.test/clip.mp4',
      caption: 'Hello',
      creatorId: 'alice',
      creatorName: 'Alice',
      likesCount: 0,
      commentsCount: 0,
    });

    async function runOptimisticTx<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      for (let attempt = 0; attempt < 25; attempt++) {
        const readVersion = storeVersion;
        const stagedDeletes = new Set<string>();
        const stagedSets = new Map<string, Record<string, any>>();
        const stagedUpdates = new Map<string, Record<string, any>>();

        const tx = {
          get: async (pathKey: string) => {
            // Yield microtask to maximize interleaving across concurrent callers
            await Promise.resolve();
            const doc = store.get(pathKey);
            return {
              exists: () => Boolean(doc),
              data: () => (doc ? clone(doc) : undefined),
            };
          },
          set: (pathKey: string, data: Record<string, any>) => {
            stagedSets.set(pathKey, clone(data));
          },
          update: (pathKey: string, patch: Record<string, any>) => {
            stagedUpdates.set(pathKey, clone(patch));
          },
          delete: (pathKey: string) => {
            stagedDeletes.add(pathKey);
          },
        };

        const result = await fn(tx);

        // Simulate Firestore optimistic concurrency check on commit
        if (readVersion !== storeVersion) {
          continue;
        }

        for (const k of stagedDeletes) store.delete(k);
        for (const [k, v] of stagedSets) store.set(k, v);
        for (const [k, patch] of stagedUpdates) {
          const prev = store.get(k) || {};
          store.set(k, { ...prev, ...patch });
        }
        storeVersion++;
        return result;
      }
      throw new Error('Transaction contention exceeded max retries');
    }

    // 10 users like concurrently, then 4 of them unlike concurrently; 8 comments posted concurrently
    const userIds = Array.from({ length: 10 }, (_, i) => `user_${i + 1}`);
    await Promise.all(
      userIds.map((uid) =>
        runOptimisticTx((tx) =>
          toggleClipLikeInTransaction({
            tx,
            clipRef: 'clips/clip_1',
            likeRef: `clips/clip_1/likes/${uid}`,
            clipId: 'clip_1',
            userId: uid,
            createdAt: SERVER_TS,
          })
        )
      )
    );
    assert.equal(store.get('clips/clip_1')?.likesCount, 10);

    await Promise.all(
      userIds.slice(0, 4).map((uid) =>
        runOptimisticTx((tx) =>
          toggleClipLikeInTransaction({
            tx,
            clipRef: 'clips/clip_1',
            likeRef: `clips/clip_1/likes/${uid}`,
            clipId: 'clip_1',
            userId: uid,
            createdAt: SERVER_TS,
          })
        )
      )
    );
    assert.equal(store.get('clips/clip_1')?.likesCount, 6);

    await Promise.all(
      userIds.slice(0, 8).map((uid, idx) =>
        runOptimisticTx((tx) =>
          addClipCommentInTransaction({
            tx,
            clipRef: 'clips/clip_1',
            commentRef: `clips/clip_1/comments/cmt_${idx}`,
            clipId: 'clip_1',
            commentId: `cmt_${idx}`,
            userId: uid,
            userName: `User ${idx}`,
            text: `Comment ${idx}`,
            createdAt: SERVER_TS,
          })
        )
      )
    );
    assert.equal(store.get('clips/clip_1')?.commentsCount, 8);

    // Unauthorized comment delete throws FORBIDDEN_COMMENT_DELETE
    await assert.rejects(
      () =>
        runOptimisticTx((tx) =>
          deleteClipCommentInTransaction({
            tx,
            clipRef: 'clips/clip_1',
            commentRef: 'clips/clip_1/comments/cmt_0',
            clipId: 'clip_1',
            commentId: 'cmt_0',
            callerUid: 'intruder_uid',
          })
        ),
      (err: any) => err instanceof ClipSecurityError && err.code === 'FORBIDDEN_COMMENT_DELETE'
    );

    // Clip creator (alice) legitimately deletes someone else's comment on her clip
    const delRes = await runOptimisticTx((tx) =>
      deleteClipCommentInTransaction({
        tx,
        clipRef: 'clips/clip_1',
        commentRef: 'clips/clip_1/comments/cmt_0',
        clipId: 'clip_1',
        commentId: 'cmt_0',
        callerUid: 'alice',
      })
    );
    assert.equal(delRes.commentsCount, 7);
    assert.equal(store.get('clips/clip_1')?.commentsCount, 7);
  });

  it('Client validation & batch delete guards block tampering before Firestore calls', () => {
    assert.throws(
      () =>
        buildVerifiedClipCreatePayload({
          videoUrl: 'javascript:alert(1)',
          caption: 'bad',
          creatorId: 'alice',
          createdAt: SERVER_TS,
        }),
      (err: any) => err instanceof ClipSecurityError && err.code === 'INVALID_INPUT'
    );

    const payload = buildVerifiedClipCreatePayload({
      videoUrl: 'https://cdn.proton.test/clip.mp4',
      caption: 'Clean clip',
      creatorId: 'alice',
      createdAt: SERVER_TS,
    });
    assert.equal(payload.likesCount, 0);
    assert.equal(payload.commentsCount, 0);
    assert.deepEqual(payload.likes, []);

    assert.throws(
      () => validateClipTrimBounds(10, 5),
      (err: any) => err instanceof ClipSecurityError && err.code === 'INVALID_INPUT'
    );

    assert.throws(
      () => assertCanEditClip({ creatorId: 'alice' }, 'bob'),
      (err: any) => err instanceof ClipSecurityError && err.code === 'FORBIDDEN_CLIP_EDIT'
    );

    const deletedRefs: string[] = [];
    const mockBatch = { delete: (ref: string) => deletedRefs.push(ref) };
    assert.throws(
      () =>
        deleteClipAndCommentsInBatch({
          batch: mockBatch,
          clipRef: 'clips/clip_1',
          commentRefs: ['c1', 'c2'],
          clipCreatorId: 'alice',
          callerUid: 'bob',
        }),
      (err: any) => err instanceof ClipSecurityError && err.code === 'FORBIDDEN_CLIP_DELETE'
    );

    const batchRes = deleteClipAndCommentsInBatch({
      batch: mockBatch,
      clipRef: 'clips/clip_1',
      commentRefs: ['c1', 'c2'],
      clipCreatorId: 'alice',
      callerUid: 'alice',
    });
    assert.equal(batchRes.deletedCommentCount, 2);
    assert.deepEqual(deletedRefs, ['c1', 'c2', 'clips/clip_1']);
  });
});

describe('4. Cloud Function Server Cleanup (processClipDeletedCleanup)', () => {
  it('Sweeps multi-batch likes and overflow comments when a clip is deleted', async () => {
    const likes = Array.from({ length: 450 }, (_, i) => `u_${i}`);
    const comments = Array.from({ length: 120 }, (_, i) => `c_${i}`);

    const fakeFirestore = {
      collection: (colName: string) => {
        assert.equal(colName, 'clips');
        return {
          doc: (clipId: string) => {
            assert.equal(clipId, 'clip_big');
            return {
              collection: (sub: 'likes' | 'comments') => {
                const backing = sub === 'likes' ? likes : comments;
                return {
                  limit: (n: number) => ({
                    get: async () => {
                      const slice = backing.slice(0, n);
                      return {
                        empty: slice.length === 0,
                        docs: slice.map((id) => ({ id, ref: { sub, id } })),
                      };
                    },
                  }),
                };
              },
            };
          },
        };
      },
      batch: () => {
        const ops: Array<{ sub: 'likes' | 'comments'; id: string }> = [];
        return {
          delete: (ref: { sub: 'likes' | 'comments'; id: string }) => ops.push(ref),
          commit: async () => {
            for (const op of ops) {
              const arr = op.sub === 'likes' ? likes : comments;
              const idx = arr.indexOf(op.id);
              if (idx >= 0) arr.splice(idx, 1);
            }
          },
        };
      },
    };

    const result = await processClipDeletedCleanup({
      clipId: 'clip_big',
      firestore: fakeFirestore,
    });

    assert.equal(result.likesDeleted, 450);
    assert.equal(result.commentsDeleted, 120);
    assert.equal(likes.length, 0);
    assert.equal(comments.length, 0);
  });
});
