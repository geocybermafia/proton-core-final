import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createPublicProfileSummaryLoader } from '../src/services/publicProfileService';

const ROOT = process.cwd();

function createController(params: {
  lookup: (uid: string) => Promise<{ handle: string } | null>;
}) {
  let appReqId = 0;
  let clipsReqId = 0;
  let mounted = true;
  let activeView: 'clips' | 'dashboard' = 'clips';
  const navigations: string[] = [];
  const fallbacks: string[] = [];

  const invalidateOnViewLeave = (nextView: 'clips' | 'dashboard') => {
    activeView = nextView;
    if (activeView !== 'clips') {
      appReqId += 1;
    }
  };

  const unmountClips = () => {
    mounted = false;
    clipsReqId += 1;
  };

  const appOnOpenCreatorProfile = async (creatorId: string): Promise<boolean> => {
    const cleanId = typeof creatorId === 'string' ? creatorId.trim() : '';
    if (!cleanId || cleanId.startsWith('proton-system')) {
      return false;
    }

    const reqId = ++appReqId;
    try {
      const summary = await params.lookup(cleanId);
      if (reqId !== appReqId) {
        return true;
      }
      const cleanHandle =
        summary && typeof summary.handle === 'string'
          ? summary.handle.trim().toLowerCase()
          : '';
      if (!cleanHandle) {
        return false;
      }
      navigations.push(`/u/${encodeURIComponent(cleanHandle)}`);
      return true;
    } catch {
      if (reqId !== appReqId) {
        return true;
      }
      return false;
    }
  };

  const clickCreator = async (
    id: string,
    name: string,
    overrideCallback?: (creatorId: string, creatorName: string) => boolean | void | Promise<boolean | void>
  ) => {
    const reqId = ++clipsReqId;
    const cleanId = typeof id === 'string' ? id.trim() : '';
    const cb = overrideCallback === undefined ? appOnOpenCreatorProfile : overrideCallback;

    if (!cb || !cleanId || cleanId.startsWith('proton-system')) {
      fallbacks.push(`@${name}`);
      return;
    }

    try {
      const opened = await cb(cleanId, name);
      if (!mounted || reqId !== clipsReqId) {
        return;
      }
      if (opened !== true) {
        fallbacks.push(`@${name}`);
      }
    } catch {
      if (!mounted || reqId !== clipsReqId) {
        return;
      }
      fallbacks.push(`@${name}`);
    }
  };

  return { navigations, fallbacks, clickCreator, invalidateOnViewLeave, unmountClips };
}

describe('Clips creator public profile navigation', () => {
  it('1. published creator profile navigates to /u/{handle} without running @name fallback', async () => {
    const loader = createPublicProfileSummaryLoader(async (uid) =>
      uid === 'creator_alice_1'
        ? { handle: 'Alice_Studio', isPublished: true, displayName: 'Alice Studio' }
        : null
    );
    const ctrl = createController({ lookup: (uid) => loader.getByUid(uid) });

    await ctrl.clickCreator('creator_alice_1', 'Alice');

    assert.deepEqual(ctrl.navigations, ['/u/alice_studio']);
    assert.deepEqual(ctrl.fallbacks, []);
  });

  it('2. creator without public profile falls back to @name filtering', async () => {
    const loader = createPublicProfileSummaryLoader(async () => null);
    const ctrl = createController({ lookup: (uid) => loader.getByUid(uid) });

    await ctrl.clickCreator('creator_no_profile', 'Nino');

    assert.deepEqual(ctrl.navigations, []);
    assert.deepEqual(ctrl.fallbacks, ['@Nino']);
  });

  it('3. unpublished public profile falls back to @name filtering', async () => {
    const loader = createPublicProfileSummaryLoader(async () => ({
      handle: 'draft_user',
      isPublished: false,
      displayName: 'Draft User',
    }));
    const ctrl = createController({ lookup: (uid) => loader.getByUid(uid) });

    await ctrl.clickCreator('creator_draft_1', 'Draft');

    assert.deepEqual(ctrl.navigations, []);
    assert.deepEqual(ctrl.fallbacks, ['@Draft']);
  });

  it('4. invalid creatorId or lookup error never crashes and triggers @name fallback', async () => {
    const loader = createPublicProfileSummaryLoader(async () => {
      throw Object.assign(new Error('network down'), { code: 'unavailable' });
    });
    const ctrl = createController({ lookup: (uid) => loader.getByUid(uid) });

    await ctrl.clickCreator('invalid id with spaces', 'BadId');
    await ctrl.clickCreator('creator_err_1', 'ErrUser');

    // Direct rejection from callback also safely falls back
    const ctrlReject = createController({
      lookup: async () => {
        throw new Error('boom');
      },
    });
    await ctrlReject.clickCreator('creator_boom_1', 'BoomUser');

    // Omitted callback also falls back
    const ctrlNoCb = createController({ lookup: async () => null });
    await ctrlNoCb.clickCreator('creator_any_1', 'NoCbUser', null as any);

    assert.deepEqual(ctrl.navigations, []);
    assert.deepEqual(ctrl.fallbacks, ['@BadId', '@ErrUser']);
    assert.deepEqual(ctrlReject.navigations, []);
    assert.deepEqual(ctrlReject.fallbacks, ['@BoomUser']);
    assert.deepEqual(ctrlNoCb.fallbacks, ['@NoCbUser']);
  });

  it('5. proton-system* clip short-circuits with zero lookup calls and never navigates', async () => {
    let lookupCalls = 0;
    const ctrl = createController({
      lookup: async () => {
        lookupCalls += 1;
        return { handle: 'should_not_open' };
      },
    });

    await ctrl.clickCreator('proton-system-official', 'PROTON');

    assert.equal(lookupCalls, 0);
    assert.deepEqual(ctrl.navigations, []);
    assert.deepEqual(ctrl.fallbacks, ['@PROTON']);
  });

  it('6. App.tsx, ClipsView.tsx, and ClipPlayer.tsx share the same callback across avatar & name clicks', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    const clipsSrc = fs.readFileSync(path.join(ROOT, 'src/components/ClipsView.tsx'), 'utf8');
    const playerSrc = fs.readFileSync(path.join(ROOT, 'src/components/clips/ClipPlayer.tsx'), 'utf8');

    // App.tsx wires getPublicProfileSummaryByUid & handleOpenClipCreatorProfile into ClipsView
    assert.ok(appSrc.includes("import { getPublicProfileSummaryByUid } from './services/publicProfileService';"));
    assert.ok(appSrc.includes('onOpenCreatorProfile={handleOpenClipCreatorProfile}'));
    assert.ok(appSrc.includes('navigate(`/u/${encodeURIComponent(cleanHandle)}`);'));
    assert.ok(appSrc.includes("if (activeView !== 'clips') {"));

    // ClipsView keeps fallback only when callback is absent, system creator, fails, or returns !== true
    assert.ok(clipsSrc.includes('onOpenCreatorProfile?: (creatorId: string, creatorName: string, creatorAvatar?: string) => boolean | void | Promise<boolean | void>;'));
    assert.ok(clipsSrc.includes('if (opened !== true) {'));
    assert.ok(clipsSrc.includes('creatorProfileReqIdRef'));
    assert.ok(clipsSrc.includes('isClipsMountedRef'));

    // All 3 creator buttons (mobile avatar, desktop name, desktop avatar) invoke the exact same prop
    const playerCalls = playerSrc.match(/onOpenCreatorProfile\(clip\.creatorId, clip\.creatorName, clip\.creatorAvatar\)/g) || [];
    assert.equal(playerCalls.length, 3);
  });

  it('7. rapid repeated clicks and view unmount ignore stale async responses', async () => {
    const resolvers: Record<string, (val: { handle: string } | null) => void> = {};
    const ctrl = createController({
      lookup: (uid) =>
        new Promise((resolve) => {
          resolvers[uid] = resolve;
        }),
    });

    const clickA = ctrl.clickCreator('creator_a', 'Alice');
    const clickB = ctrl.clickCreator('creator_b', 'Bob');

    // Bob resolves first (no public profile -> fallback to @Bob)
    resolvers.creator_b(null);
    await clickB;

    // Alice resolves later with a handle -> MUST be ignored (no stale navigation)
    resolvers.creator_a({ handle: 'alice_stale' });
    await clickA;

    assert.deepEqual(ctrl.navigations, []);
    assert.deepEqual(ctrl.fallbacks, ['@Bob']);

    // Leaving Clips before an in-flight lookup finishes must prevent stale navigation
    const clickC = ctrl.clickCreator('creator_c', 'Charlie');
    ctrl.invalidateOnViewLeave('dashboard');
    ctrl.unmountClips();
    resolvers.creator_c({ handle: 'charlie_late' });
    await clickC;

    assert.deepEqual(ctrl.navigations, []);
    assert.deepEqual(ctrl.fallbacks, ['@Bob']);
  });
});
