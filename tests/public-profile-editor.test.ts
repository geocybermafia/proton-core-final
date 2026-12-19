import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  MAX_PORTFOLIO_ITEMS,
  MAX_PUBLIC_SKILLS,
  PUBLIC_PROFILE_CONTACT_KEYS,
  addSkillToList,
  buildPublicProfileWritePayload,
  createEmptyPublicProfileDraft,
  getEnabledPublicContactLinks,
  profileToPublicProfileDraft,
  reorderPortfolioItems,
  resolveLocalizedPublicBio,
  updateSkillInList,
  validatePublicHandle,
  validatePublicProfileContactValue,
  validatePublicProfileDraft,
} from '../src/lib/publicProfile';
import type { PortfolioItem, PublicProfile } from '../src/types';

const FIRESTORE_RULES_ALLOWLIST = new Set([
  'uid',
  'handle',
  'displayName',
  'headline',
  'professionKey',
  'bio',
  'bioKa',
  'bioEn',
  'location',
  'avatarUrl',
  'coverUrl',
  'skills',
  'portfolioItems',
  'contacts',
  'enabledContacts',
  'availability',
  'themePreset',
  'isPublished',
  'showListings',
  'showReviews',
  'createdAt',
  'updatedAt',
]);

test('1. Creating a new draft profile initializes unpublished with zero pre-filled private contacts', () => {
  const draft = createEmptyPublicProfileDraft('Nino Beridze');
  assert.equal(draft.isPublished, false);
  assert.equal(draft.displayName, 'Nino Beridze');
  assert.equal(draft.handle, '');
  assert.deepEqual(draft.contacts, {});
  assert.deepEqual(draft.skills, []);
  assert.deepEqual(draft.portfolioItems, []);
  for (const key of PUBLIC_PROFILE_CONTACT_KEYS) {
    assert.equal(draft.enabledContacts?.[key], false);
  }

  const filled = { ...draft, handle: 'nino_design', headline: 'UI/UX Designer' };
  const payload = buildPublicProfileWritePayload(filled, { isPublished: false });
  assert.equal(payload.isPublished, false);
  assert.equal(payload.handle, 'nino_design');
  for (const key of Object.keys(payload)) {
    assert.ok(FIRESTORE_RULES_ALLOWLIST.has(key), `Unallowlisted field written: ${key}`);
  }
});

test('2. Editing an existing profile hydrates and preserves fields cleanly', () => {
  const existing: PublicProfile = {
    uid: 'user_123',
    handle: 'giorgi_dev',
    displayName: 'Giorgi K.',
    headline: 'Full-Stack Developer',
    professionKey: 'developer',
    bio: 'ქართული ბიო',
    bioKa: 'ქართული ბიო',
    bioEn: 'English bio',
    location: 'Tbilisi / Remote',
    avatarUrl: 'https://example.com/avatar.jpg',
    coverUrl: 'https://example.com/cover.jpg',
    skills: ['TypeScript', 'React'],
    portfolioItems: [
      { id: 'p1', title: 'PROTON App', category: 'Web', externalUrl: 'https://example.com/p1' },
    ],
    contacts: {
      website: 'https://giorgi.dev',
      email: 'hello@giorgi.dev',
    },
    enabledContacts: {
      website: true,
      email: false,
    },
    availability: 'busy',
    themePreset: 'dark-studio',
    isPublished: true,
    showListings: true,
    showReviews: false,
  };

  const draft = profileToPublicProfileDraft(existing);
  assert.equal(draft.handle, 'giorgi_dev');
  assert.equal(draft.availability, 'busy');
  assert.equal(draft.themePreset, 'dark-studio');
  assert.equal(draft.enabledContacts?.website, true);
  assert.equal(draft.enabledContacts?.email, false);
  assert.equal(draft.showReviews, false);

  const edited = { ...draft, headline: 'Senior TypeScript Engineer', location: 'Batumi' };
  const payload = buildPublicProfileWritePayload(edited);
  assert.equal(payload.headline, 'Senior TypeScript Engineer');
  assert.equal(payload.location, 'Batumi');
  assert.equal(payload.bioKa, 'ქართული ბიო');
  assert.equal(payload.bioEn, 'English bio');
});

test('3. Username validation enforces length, charset, normalization, and forbids dots', () => {
  assert.deepEqual(validatePublicHandle(''), { valid: false, normalized: '', error: 'empty' });
  assert.deepEqual(validatePublicHandle('ab'), { valid: false, normalized: 'ab', error: 'too_short' });
  assert.equal(validatePublicHandle('a'.repeat(31)).error, 'too_long');
  assert.equal(validatePublicHandle('nino.beridze').error, 'dot_not_allowed');
  assert.equal(validatePublicHandle('nino beridze').error, 'invalid_chars');
  assert.equal(validatePublicHandle('ნინო').error, 'invalid_chars');
  assert.deepEqual(validatePublicHandle('  @Nino_Dev-01  '), {
    valid: true,
    normalized: 'nino_dev-01',
  });
});

test('4. Reserved usernames are rejected', () => {
  for (const reserved of ['admin', 'market-hub', 'proton', 'settings', 'api', 'dashboard', 'profile']) {
    const res = validatePublicHandle(reserved);
    assert.equal(res.valid, false, `Expected "${reserved}" to be rejected`);
    assert.equal(res.error, 'reserved');
  }
  // Short reserved route segment is also rejected (length check triggers first)
  assert.equal(validatePublicHandle('u').valid, false);
});

test('5. Georgian and English bio content are preserved independently without overwriting each other', () => {
  const draft = createEmptyPublicProfileDraft('Ana');
  draft.handle = 'ana_writer';
  draft.bioKa = 'ქართული ტექსტი — კოპირაიტერი თბილისიდან.';
  draft.bioEn = 'English text — copywriter based in Tbilisi.';

  // Simulate editing EN while KA stays untouched
  const afterEnEdit = { ...draft, bioEn: 'Updated English bio text.' };
  const payload = buildPublicProfileWritePayload(afterEnEdit, { isPublished: true });

  assert.equal(payload.bioKa, 'ქართული ტექსტი — კოპირაიტერი თბილისიდან.');
  assert.equal(payload.bioEn, 'Updated English bio text.');

  const resolvedKa = resolveLocalizedPublicBio(payload, 'ka');
  const resolvedEn = resolveLocalizedPublicBio(payload, 'en');
  assert.equal(resolvedKa.text, 'ქართული ტექსტი — კოპირაიტერი თბილისიდან.');
  assert.equal(resolvedEn.text, 'Updated English bio text.');
  assert.equal(resolvedKa.hasBilingualPair, true);
});

test('6. Skills enforce max limit of 12 and prevent empty or case-insensitive duplicates', () => {
  let skills: string[] = [];
  assert.deepEqual(addSkillToList(skills, '   '), { ok: false, reason: 'empty' });

  for (let i = 1; i <= MAX_PUBLIC_SKILLS; i++) {
    const res = addSkillToList(skills, `Skill ${i}`);
    assert.equal(res.ok, true);
    if (res.ok) skills = res.skills;
  }
  assert.equal(skills.length, 12);
  assert.deepEqual(addSkillToList(skills, 'Skill 13'), { ok: false, reason: 'limit' });

  // Duplicate check (case-insensitive)
  const trimmedList = skills.slice(0, 3);
  assert.deepEqual(addSkillToList(trimmedList, 'skill 1'), { ok: false, reason: 'duplicate' });
  assert.deepEqual(updateSkillInList(trimmedList, 1, 'SKILL 1'), { ok: false, reason: 'duplicate' });

  // Valid edit
  const updated = updateSkillInList(trimmedList, 1, 'Figma');
  assert.equal(updated.ok, true);
  if (updated.ok) {
    assert.equal(updated.skills[1], 'Figma');
  }
});

test('7. Portfolio enforces max limit of 12, sanitizes URLs, and supports reordering', () => {
  const items: PortfolioItem[] = Array.from({ length: 15 }, (_, i) => ({
    id: `item_${i + 1}`,
    title: `Project ${i + 1}`,
    imageUrl: i === 0 ? 'javascript:alert(1)' : `https://example.com/${i + 1}.jpg`,
    externalUrl: `https://behance.net/project-${i + 1}`,
  }));

  const draft = {
    ...createEmptyPublicProfileDraft('Designer'),
    handle: 'design_studio',
    portfolioItems: items,
  };
  const check = validatePublicProfileDraft(draft);
  assert.equal(check.valid, false);
  assert.equal(check.errors.portfolioItems, 'too_many');
  assert.equal(check.errors.portfolioItemErrors?.item_1?.imageUrl, 'invalid_url');

  const payload = buildPublicProfileWritePayload(draft);
  assert.equal(payload.portfolioItems.length, MAX_PORTFOLIO_ITEMS);
  assert.equal(payload.portfolioItems[0].imageUrl, undefined);

  const reordered = reorderPortfolioItems(payload.portfolioItems.slice(0, 3), 0, 2);
  assert.deepEqual(
    reordered.map((x) => x.id),
    ['item_2', 'item_3', 'item_1']
  );
});

test('8. Disabled contact channels are excluded from public contact links', () => {
  const contacts = {
    website: 'https://studio.ge',
    email: 'contact@studio.ge',
    phone: '+995555123456',
    telegram: '@studio_ge',
  };
  const enabledContacts = {
    website: true,
    email: false,
    phone: false,
    telegram: true,
  };

  const links = getEnabledPublicContactLinks(contacts, enabledContacts);
  assert.deepEqual(
    links.map((l) => l.key),
    ['website', 'telegram']
  );
});

test('9 & 10. Publishing and unpublishing toggle isPublished cleanly without wiping data', () => {
  const draft = {
    ...createEmptyPublicProfileDraft('Luka'),
    handle: 'luka_photo',
    headline: 'Commercial Photographer',
    bioKa: 'ფოტოგრაფი',
    skills: ['Portrait', 'Lighting'],
  };

  const published = buildPublicProfileWritePayload(draft, { isPublished: true });
  assert.equal(published.isPublished, true);
  assert.equal(published.handle, 'luka_photo');
  assert.deepEqual(published.skills, ['Portrait', 'Lighting']);

  const unpublished = buildPublicProfileWritePayload(published, { isPublished: false });
  assert.equal(unpublished.isPublished, false);
  assert.equal(unpublished.handle, 'luka_photo');
  assert.equal(unpublished.bioKa, 'ფოტოგრაფი');
});

test('11. Validation catches missing/invalid fields without throwing or mutating user draft', () => {
  const draft = {
    ...createEmptyPublicProfileDraft(''),
    handle: 'bad.handle',
    avatarUrl: 'data:image/png;base64,abc',
    contacts: {
      email: 'not-an-email',
      website: '',
    },
    enabledContacts: {
      email: true,
      website: true,
    },
    portfolioItems: [
      { id: 'p_empty', title: '   ', externalUrl: 'ftp://invalid.com' },
    ],
  };

  const snapshotBefore = JSON.stringify(draft);
  const { valid, errors } = validatePublicProfileDraft(draft);
  assert.equal(valid, false);
  assert.equal(errors.displayName, 'required');
  assert.equal(errors.handle, 'dot_not_allowed');
  assert.equal(errors.avatarUrl, 'invalid_url');
  assert.equal(errors.contacts?.email, 'invalid_format');
  assert.equal(errors.contacts?.website, 'required_when_enabled');
  assert.equal(errors.portfolioItemErrors?.p_empty?.title, 'required');
  assert.equal(errors.portfolioItemErrors?.p_empty?.externalUrl, 'invalid_url');
  assert.equal(JSON.stringify(draft), snapshotBefore);

  assert.equal(validatePublicProfileContactValue('telegram', '@valid_user'), true);
  assert.equal(validatePublicProfileContactValue('telegram', 'https://evil.com/user'), false);
  assert.equal(validatePublicProfileContactValue('whatsapp', '+995555112233'), true);
});

test('12. Static security check: editor scopes strictly to authenticated uid, avoids users/{uid}, reuses PublicProfileView, and avoids unsafe dialogs/HTML', () => {
  const editorPath = path.resolve(process.cwd(), 'src/components/public-profile/PublicProfileEditor.tsx');
  const cabinetPath = path.resolve(process.cwd(), 'src/components/CabinetView.tsx');
  const editorSrc = fs.readFileSync(editorPath, 'utf8');
  const cabinetSrc = fs.readFileSync(cabinetPath, 'utf8');

  assert.equal(editorSrc.includes('dangerouslySetInnerHTML'), false);
  assert.equal(editorSrc.includes('window.alert'), false);
  assert.equal(editorSrc.includes('window.confirm'), false);
  assert.equal(editorSrc.includes("doc(db, 'users'"), false);
  assert.equal(editorSrc.includes('collection(db, \'users\''), false);

  // Uses PublicProfileView for preview rather than duplicating renderer
  assert.equal(editorSrc.includes('<PublicProfileView'), true);
  assert.equal(editorSrc.includes('previewProfile={previewProfile}'), true);

  // Scopes reads/writes to own uid passed from authenticated user.uid in CabinetView
  assert.equal(editorSrc.includes('getMyPublicProfile(uid)'), true);
  assert.equal(editorSrc.includes('saveMyPublicProfile(uid, payload)'), true);
  assert.equal(cabinetSrc.includes('uid={user.uid}'), true);

  // Never auto-copies private email into PublicProfileEditor props
  assert.equal(cabinetSrc.includes('defaultEmail='), false);
  assert.equal(cabinetSrc.includes('defaultPhone='), false);
});

test('13. Permission-denied UX invariants: disables persistence actions, skips doomed handle lookups, preserves edits on retry, and logs genuine errors', () => {
  const editorPath = path.resolve(process.cwd(), 'src/components/public-profile/PublicProfileEditor.tsx');
  const editorSrc = fs.readFileSync(editorPath, 'utf8');

  // Tracks explicit permissionBlocked state and disables Save/Publish/Unpublish
  assert.equal(editorSrc.includes('const [permissionBlocked, setPermissionBlocked] = useState(false);'), true);
  assert.equal(editorSrc.includes('disabled={isSaving || permissionBlocked}'), true);

  // Distinguishes local-only mode from saved database state
  assert.equal(editorSrc.includes('Local preview only'), true);
  assert.equal(editorSrc.includes('Not saved to database'), true);

  // Skips Firestore handle lookup when permissionBlocked is true
  assert.equal(editorSrc.includes("status: 'permission_blocked'"), true);

  // Supports re-checking access while preserving local draft edits
  assert.equal(editorSrc.includes('preserveLocalEdits: true'), true);

  // Does NOT silently swallow genuine unexpected errors
  assert.equal(editorSrc.includes("console.error('[PublicProfileEditor] Unexpected error loading profile:', err);"), true);
  assert.equal(editorSrc.includes("console.error('[PublicProfileEditor] Unexpected error saving profile:', err);"), true);
});

test('14. Regression: whatsapp (>40) and telegram (>100) links are rejected before silent truncation', () => {
  const longWhatsapp = 'https://api.whatsapp.com/send?phone=995555123456'; // 48 chars > 40
  assert.equal(validatePublicProfileContactValue('whatsapp', longWhatsapp), false);
  assert.equal(validatePublicProfileContactValue('whatsapp', 'https://wa.me/995555123456'), true);

  const longTelegram = `https://t.me/${'a'.repeat(95)}`; // > 100 chars
  assert.equal(validatePublicProfileContactValue('telegram', longTelegram), false);
  assert.equal(validatePublicProfileContactValue('telegram', 'https://t.me/proton_dev'), true);
});

test('15. Regression: PublicProfileEditor prevents language-switch data loss, double-submit, silent unpublish, and nested Escape leak', () => {
  const editorPath = path.resolve(process.cwd(), 'src/components/public-profile/PublicProfileEditor.tsx');
  const viewPath = path.resolve(process.cwd(), 'src/components/public-profile/PublicProfileView.tsx');
  const marketPath = path.resolve(process.cwd(), 'src/components/MarketHub.tsx');

  const editorSrc = fs.readFileSync(editorPath, 'utf8');
  const viewSrc = fs.readFileSync(viewPath, 'utf8');
  const marketSrc = fs.readFileSync(marketPath, 'utf8');

  // loadOwnerProfile must NOT depend on isKa or defaultDisplayName
  assert.equal(editorSrc.includes('[uid, defaultDisplayName, isKa]'), false);

  // Synchronous double-submit ref guard
  assert.equal(editorSrc.includes('isSavingRef.current'), true);

  // Preview parity: sanitizes portfolio and contacts identically to saved payload
  assert.equal(editorSrc.includes('sanitizePortfolioItems(draft.portfolioItems)'), true);
  assert.equal(editorSrc.includes('sanitizePublicProfileContacts(draft.contacts)'), true);

  // Incomplete profile publish confirmation
  assert.equal(editorSrc.includes('confirmIncompletePublishOpen'), true);

  // Nested lightbox Escape guard
  assert.equal(viewSrc.includes('data-portfolio-lightbox="true"'), true);
  assert.equal(editorSrc.includes("document.querySelector('[data-portfolio-lightbox=\"true\"]')"), true);

  // MarketHub subscribes to summary cache invalidation
  assert.equal(marketSrc.includes('subscribePublicProfileSummaryInvalidation'), true);
});

test('16. PP-03: Delete profile UI requires explicit confirmation, calls deleteMyPublicProfile(uid), resets state, handles failures, and releases username atomically', () => {
  const editorPath = path.resolve(process.cwd(), 'src/components/public-profile/PublicProfileEditor.tsx');
  const servicePath = path.resolve(process.cwd(), 'src/services/publicProfileService.ts');
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');

  const editorSrc = fs.readFileSync(editorPath, 'utf8');
  const serviceSrc = fs.readFileSync(servicePath, 'utf8');
  const rulesSrc = fs.readFileSync(rulesPath, 'utf8');

  // Editor imports and calls existing deleteMyPublicProfile(uid) behind confirmation alertdialog
  assert.equal(editorSrc.includes('deleteMyPublicProfile,'), true);
  assert.equal(editorSrc.includes('await deleteMyPublicProfile(uid);'), true);
  assert.equal(editorSrc.includes('confirmDeleteOpen && savedProfile'), true);
  assert.equal(editorSrc.includes('onClick={handleDeleteProfile}'), true);
  assert.equal(editorSrc.includes('window.confirm'), false);
  assert.equal(editorSrc.includes('window.alert'), false);

  // Trigger button is only shown for an existing savedProfile and respects saving/permission guards
  assert.equal(editorSrc.includes('savedProfile && !confirmDeleteOpen'), true);
  assert.equal(editorSrc.includes("if (!savedProfile || permissionBlocked || isSavingRef.current)"), true);
  assert.equal(editorSrc.includes("setSavingAction('delete');"), true);

  // Success resets UI state & invalidates stale handle checks
  assert.equal(editorSrc.includes('handleCheckNonceRef.current += 1;'), true);
  assert.equal(editorSrc.includes('setSavedProfile(null);'), true);
  assert.equal(editorSrc.includes("setHandleCheck({ status: 'idle' });"), true);

  // Error handling covers both permission-denied and unexpected errors cleanly
  assert.equal(editorSrc.includes("console.error('[PublicProfileEditor] Unexpected error deleting profile:', err);"), true);
  assert.equal(editorSrc.includes('პროფილის წაშლა ვერ მოხერხდა'), true);
  assert.equal(editorSrc.includes('პროფილი არ წაიშალა: სერვერმა წვდომა შეზღუდა'), true);

  // Service deletes both usernames/{handle} and public_profiles/{uid} in a single transaction
  const deleteFnMatch = serviceSrc.match(/export async function deleteMyPublicProfile[\s\S]*?\n\}/);
  assert.ok(deleteFnMatch, 'deleteMyPublicProfile must exist');
  const deleteFnBody = deleteFnMatch[0];
  assert.equal(deleteFnBody.includes('runTransaction(db'), true);
  assert.equal(deleteFnBody.includes('tx.delete(doc(db, USERNAMES_COLLECTION, handle))'), true);
  assert.equal(deleteFnBody.includes('tx.delete(profileRef)'), true);
  assert.equal(deleteFnBody.includes('clearPublicProfileSummaryCache(uid)'), true);

  // Rules enforce atomic cross-doc deletion for both collections
  assert.equal(
    rulesSrc.includes('!existsAfter(/databases/$(database)/documents/usernames/$(existing().handle))'),
    true
  );
  assert.equal(
    rulesSrc.includes('!existsAfter(/databases/$(database)/documents/public_profiles/$(existing().uid))'),
    true
  );

  // Behavioral simulation: success releases username; error preserves both documents
  const runAtomicDeleteSim = (
    db: { public_profiles: Record<string, { uid: string; handle: string }>; usernames: Record<string, { uid: string }> },
    actorUid: string,
    targetUid: string,
    shouldFail = false
  ) => {
    const profile = db.public_profiles[targetUid];
    if (!profile) return { deleted: false };
    if (actorUid !== targetUid) {
      const err: any = new Error('permission-denied');
      err.code = 'permission-denied';
      throw err;
    }
    const handleDoc = db.usernames[profile.handle];
    if (handleDoc && handleDoc.uid !== actorUid) {
      const err: any = new Error('permission-denied');
      err.code = 'permission-denied';
      throw err;
    }
    if (shouldFail) {
      throw new Error('network-error');
    }
    const nextProfiles = { ...db.public_profiles };
    const nextUsernames = { ...db.usernames };
    delete nextProfiles[targetUid];
    delete nextUsernames[profile.handle];
    db.public_profiles = nextProfiles;
    db.usernames = nextUsernames;
    return { deleted: true, releasedHandle: profile.handle };
  };

  // Scenario 1: Failed delete (permission-denied or transient error) keeps profile & username intact
  const db = {
    public_profiles: { user_1: { uid: 'user_1', handle: 'nino_dev' } },
    usernames: { nino_dev: { uid: 'user_1' } },
  };
  assert.throws(() => runAtomicDeleteSim(db, 'user_2', 'user_1'), /permission-denied/);
  assert.ok(db.public_profiles.user_1);
  assert.ok(db.usernames.nino_dev);

  assert.throws(() => runAtomicDeleteSim(db, 'user_1', 'user_1', true), /network-error/);
  assert.ok(db.public_profiles.user_1);
  assert.ok(db.usernames.nino_dev);

  // Scenario 2: Confirmed owner delete removes profile AND frees username for another user
  const ok = runAtomicDeleteSim(db, 'user_1', 'user_1');
  assert.deepEqual(ok, { deleted: true, releasedHandle: 'nino_dev' });
  assert.equal(db.public_profiles.user_1, undefined);
  assert.equal(db.usernames.nino_dev, undefined);

  // Scenario 3: Repeating delete on missing profile is a safe no-op
  assert.deepEqual(runAtomicDeleteSim(db, 'user_1', 'user_1'), { deleted: false });
});



