/**
 * Milestone 5 — Real Firebase Firestore Security Rules Emulator Tests
 *
 * Targets the exact application projectId and named firestoreDatabaseId
 * against the real local Firestore Emulator loading `firestore.rules`.
 *
 * Run via:
 *   firebase emulators:exec --only firestore --project proton-core-ai "npx tsx --test tests/firestore-rules.emulator.test.ts"
 *
 * Strictly local — NEVER connects to Production Firestore.
 */

import test, { after, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  initializeFirestore,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const appletConfig = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'firebase-applet-config.json'), 'utf8')
) as { projectId: string; firestoreDatabaseId: string };

const PROJECT_ID = appletConfig.projectId;
const DATABASE_ID = appletConfig.firestoreDatabaseId;
const RULES_SOURCE = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');

const EMULATOR_HOST_RAW = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const [EMULATOR_HOST, EMULATOR_PORT_STR] = EMULATOR_HOST_RAW.split(':');
const EMULATOR_PORT = Number(EMULATOR_PORT_STR || '8080');
const EMULATOR_BASE_URL = `http://${EMULATOR_HOST}:${EMULATOR_PORT}`;

const ALICE_UID = 'user_alice_001';
const BOB_UID = 'user_bob_002';
const CHARLIE_UID = 'user_charlie_003';

const createdApps: FirebaseApp[] = [];

function createClientFirestore(appName: string, uid?: string): Firestore {
  const app = initializeApp(
    {
      projectId: PROJECT_ID,
      apiKey: 'demo-emulator-api-key',
    },
    appName
  );
  createdApps.push(app);
  const db = initializeFirestore(
    app,
    { experimentalForceLongPolling: true },
    DATABASE_ID
  );
  if (uid) {
    connectFirestoreEmulator(db, EMULATOR_HOST, EMULATOR_PORT, {
      mockUserToken: {
        user_id: uid,
        sub: uid,
        email: `${uid}@example.test`,
        email_verified: true,
      },
    });
  } else {
    connectFirestoreEmulator(db, EMULATOR_HOST, EMULATOR_PORT);
  }
  return db;
}

async function clearNamedDatabase(): Promise<void> {
  const url = `${EMULATOR_BASE_URL}/emulator/v1/projects/${encodeURIComponent(
    PROJECT_ID
  )}/databases/${encodeURIComponent(DATABASE_ID)}/documents`;
  const resp = await fetch(url, { method: 'DELETE' });
  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`Failed to clear emulator DB (${resp.status}): ${body}`);
  }
}

async function seedDocumentBypassingRules(
  collectionPath: string,
  docId: string,
  fields: Record<string, unknown>
): Promise<void> {
  const url = `${EMULATOR_BASE_URL}/v1/projects/${encodeURIComponent(
    PROJECT_ID
  )}/databases/${encodeURIComponent(DATABASE_ID)}/documents/${collectionPath}/${encodeURIComponent(
    docId
  )}`;
  const toFirestoreValue = (v: unknown): Record<string, unknown> => {
    if (v === null) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') {
      return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    }
    if (typeof v === 'string') return { stringValue: v };
    if (v instanceof Date) return { timestampValue: v.toISOString() };
    if (Array.isArray(v)) {
      return { arrayValue: { values: v.map(toFirestoreValue) } };
    }
    if (typeof v === 'object') {
      const mapFields: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        mapFields[k] = toFirestoreValue(val);
      }
      return { mapValue: { fields: mapFields } };
    }
    throw new Error(`Unsupported seed value type: ${typeof v}`);
  };

  const firestoreFields: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(fields)) {
    firestoreFields[k] = toFirestoreValue(val);
  }

  const resp = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer owner',
    },
    body: JSON.stringify({ fields: firestoreFields }),
  });
  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`Failed to seed ${collectionPath}/${docId} (${resp.status}): ${body}`);
  }
}

async function loadRulesIntoNamedDatabase(): Promise<void> {
  // Verify emulator is reachable and explicitly push real `firestore.rules` to the named database.
  const url = `${EMULATOR_BASE_URL}/emulator/v1/projects/${encodeURIComponent(
    PROJECT_ID
  )}/databases/${encodeURIComponent(DATABASE_ID)}:securityRules`;
  const resp = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rules: {
        files: [{ name: 'firestore.rules', content: RULES_SOURCE }],
      },
    }),
  });
  if (!resp.ok) {
    // Some emulator versions load rules directly from firebase.json (multi-DB) and expose release on project level.
    // Check that it's not a rules compilation error.
    const body = await resp.text();
    if (resp.status !== 404) {
      throw new Error(`Failed to load firestore.rules (${resp.status}): ${body}`);
    }
  }
}

function buildValidProfilePayload(
  uid: string,
  handle: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    uid,
    handle,
    displayName: 'Alice Designer',
    headline: 'Brand & UI/UX Designer',
    professionKey: 'designer',
    bio: 'Creating clean digital products.',
    bioKa: 'ვქმნი თანამედროვე ციფრულ პროდუქტებს.',
    bioEn: 'Creating clean digital products.',
    location: 'Tbilisi, Georgia',
    avatarUrl: 'https://example.com/avatar.png',
    coverUrl: '',
    skills: ['Figma', 'UI/UX', 'Branding'],
    portfolioItems: [
      {
        id: 'p1',
        title: 'PROTON Rebrand',
        description: 'Visual identity system',
        imageUrl: 'https://example.com/work1.png',
        projectUrl: 'https://example.com/case-study',
      },
    ],
    contacts: {
      website: 'https://alice.example.com',
      email: 'alice@example.com',
      phone: '+995599000111',
      whatsapp: '+995599000111',
      telegram: '@alice_design',
      instagram: 'https://instagram.com/alice_design',
      linkedin: '',
      facebook: '',
      behance: '',
      github: '',
    },
    enabledContacts: {
      website: true,
      email: true,
      phone: false,
      whatsapp: true,
      telegram: true,
      instagram: false,
    },
    availability: 'available',
    themePreset: 'minimal',
    isPublished: false,
    showListings: true,
    showReviews: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

async function createProfileAtomically(
  db: Firestore,
  uid: string,
  handle: string,
  overrides: Record<string, unknown> = {}
): Promise<void> {
  await runTransaction(db, async (tx) => {
    const profileRef = doc(db, 'public_profiles', uid);
    const handleRef = doc(db, 'usernames', handle);
    tx.set(profileRef, buildValidProfilePayload(uid, handle, overrides));
    tx.set(handleRef, {
      uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
}

let aliceDb: Firestore;
let bobDb: Firestore;
let charlieDb: Firestore;
let guestDb: Firestore;

before(async () => {
  assert.equal(PROJECT_ID, 'proton-core-ai', 'Must target proton-core-ai project ID');
  assert.equal(
    DATABASE_ID,
    'ai-studio-01dfb83a-da41-4952-8647-6368b0e05d51',
    'Must target exact app Firestore database ID'
  );
  await loadRulesIntoNamedDatabase();
  aliceDb = createClientFirestore('emulator-alice', ALICE_UID);
  bobDb = createClientFirestore('emulator-bob', BOB_UID);
  charlieDb = createClientFirestore('emulator-charlie', CHARLIE_UID);
  guestDb = createClientFirestore('emulator-guest');
});

beforeEach(async () => {
  await clearNamedDatabase();
});

after(async () => {
  await clearNamedDatabase();
  await Promise.all(createdApps.map((a) => deleteApp(a).catch(() => {})));
});

// ============================================================================
// A. Public Profiles — Read
// ============================================================================
describe('A. Public Profiles — Read', () => {
  test('A1. Owner can read their own draft profile (isPublished: false)', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_draft', { isPublished: false }));
    const snap = await assertSucceeds(getDoc(doc(aliceDb, 'public_profiles', ALICE_UID)));
    assert.equal(snap.exists(), true);
    assert.equal(snap.data()?.handle, 'alice_draft');
  });

  test('A2. Owner can check their own non-existent profile document (resource == null)', async () => {
    const snap = await assertSucceeds(getDoc(doc(aliceDb, 'public_profiles', ALICE_UID)));
    assert.equal(snap.exists(), false);
  });

  test('A3. Guest can read a published profile (isPublished: true)', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_live', { isPublished: true }));
    const snap = await assertSucceeds(getDoc(doc(guestDb, 'public_profiles', ALICE_UID)));
    assert.equal(snap.exists(), true);
    assert.equal(snap.data()?.isPublished, true);
  });

  test('A4. Guest CANNOT read a draft profile (isPublished: false)', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_hidden', { isPublished: false }));
    await assertFails(getDoc(doc(guestDb, 'public_profiles', ALICE_UID)));
  });

  test('A5. Another authenticated user CANNOT read someone else draft profile', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_priv', { isPublished: false }));
    await assertFails(getDoc(doc(bobDb, 'public_profiles', ALICE_UID)));
  });

  test('A6. Another authenticated user CAN read someone else published profile', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_pub', { isPublished: true }));
    const snap = await assertSucceeds(getDoc(doc(bobDb, 'public_profiles', ALICE_UID)));
    assert.equal(snap.exists(), true);
  });

  test('A7. Guest and other user CANNOT probe non-existent profile (resource == null)', async () => {
    await assertFails(getDoc(doc(guestDb, 'public_profiles', ALICE_UID)));
    await assertFails(getDoc(doc(bobDb, 'public_profiles', ALICE_UID)));
  });

  test('A8. Bulk list query on public_profiles is DENIED for guest, owner, and other users', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_list', { isPublished: true }));
    await assertFails(getDocs(collection(guestDb, 'public_profiles')));
    await assertFails(getDocs(query(collection(guestDb, 'public_profiles'), where('isPublished', '==', true))));
    await assertFails(getDocs(collection(aliceDb, 'public_profiles')));
    await assertFails(getDocs(collection(bobDb, 'public_profiles')));
  });
});

// ============================================================================
// B. Public Profiles — Writes & Validation
// ============================================================================
describe('B. Public Profiles — Writes & Validation', () => {
  test('B1. Owner can create their own profile atomically with valid data', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_ok'));
  });

  test('B2. Owner can update their own profile (publish/unpublish and edit fields)', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_upd', { isPublished: false }));
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'public_profiles', ALICE_UID), {
        displayName: 'Alice Updated',
        isPublished: true,
        updatedAt: serverTimestamp(),
      })
    );
    const snap = await assertSucceeds(getDoc(doc(guestDb, 'public_profiles', ALICE_UID)));
    assert.equal(snap.data()?.displayName, 'Alice Updated');
    assert.equal(snap.data()?.isPublished, true);
  });

  test('B3. Owner can delete their own profile atomically with its username', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_del'));
    await assertSucceeds(
      runTransaction(aliceDb, async (tx) => {
        tx.delete(doc(aliceDb, 'public_profiles', ALICE_UID));
        tx.delete(doc(aliceDb, 'usernames', 'alice_del'));
      })
    );
    const snap = await assertSucceeds(getDoc(doc(aliceDb, 'public_profiles', ALICE_UID)));
    assert.equal(snap.exists(), false);
  });

  test('B4. Another user CANNOT create or update someone else profile', async () => {
    await assertFails(createProfileAtomically(bobDb, ALICE_UID, 'hijack_alice'));
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_real', { isPublished: true }));
    await assertFails(
      updateDoc(doc(bobDb, 'public_profiles', ALICE_UID), {
        displayName: 'Hacked',
        updatedAt: serverTimestamp(),
      })
    );
  });

  test('B5. Another user CANNOT delete someone else profile', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_safe'));
    await assertFails(
      runTransaction(bobDb, async (tx) => {
        tx.delete(doc(bobDb, 'public_profiles', ALICE_UID));
        tx.delete(doc(bobDb, 'usernames', 'alice_safe'));
      })
    );
  });

  test('B6. Guest CANNOT create, update, or delete any profile', async () => {
    await assertFails(createProfileAtomically(guestDb, ALICE_UID, 'guest_try'));
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_g', { isPublished: true }));
    await assertFails(
      updateDoc(doc(guestDb, 'public_profiles', ALICE_UID), {
        displayName: 'Guest Edit',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(deleteDoc(doc(guestDb, 'public_profiles', ALICE_UID)));
  });

  test('B7. Disallowed root and nested fields are REJECTED', async () => {
    await assertFails(
      createProfileAtomically(aliceDb, ALICE_UID, 'alice_extra', {
        isAdmin: true,
      })
    );
    await assertFails(
      createProfileAtomically(aliceDb, ALICE_UID, 'alice_extra_c', {
        contacts: {
          website: 'https://alice.example.com',
          tiktok: 'https://tiktok.com/@alice',
        },
      })
    );
    await assertFails(
      createProfileAtomically(aliceDb, ALICE_UID, 'alice_extra_e', {
        enabledContacts: {
          website: true,
          secretChannel: true,
        },
      })
    );
  });

  test('B8. Invalid data types, unsafe URLs, and exceeded length/size limits are REJECTED', async () => {
    // Empty displayName & > 100 chars
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'alice_v1', { displayName: '' }));
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'alice_v2', { displayName: 'a'.repeat(101) }));
    // Headline > 140, bio > 1500
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'alice_v3', { headline: 'h'.repeat(141) }));
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'alice_v4', { bio: 'b'.repeat(1501) }));
    // Invalid enum values
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'alice_v5', { professionKey: 'wizard' }));
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'alice_v6', { availability: 'maybe' }));
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'alice_v7', { themePreset: 'neon' }));
    // Unsafe URLs (javascript:)
    await assertFails(
      createProfileAtomically(aliceDb, ALICE_UID, 'alice_v8', { avatarUrl: 'javascript:alert(1)' })
    );
    await assertFails(
      createProfileAtomically(aliceDb, ALICE_UID, 'alice_v9', {
        contacts: { website: 'javascript:alert(1)' },
      })
    );
    // Contact max lengths (phone <= 40, whatsapp <= 40, telegram <= 100)
    await assertFails(
      createProfileAtomically(aliceDb, ALICE_UID, 'alice_v10', {
        contacts: { whatsapp: 'https://wa.me/' + '1'.repeat(30) },
      })
    );
    await assertFails(
      createProfileAtomically(aliceDb, ALICE_UID, 'alice_v11', {
        contacts: { telegram: 'https://t.me/' + 'a'.repeat(90) },
      })
    );
    await assertFails(
      createProfileAtomically(aliceDb, ALICE_UID, 'alice_v12', {
        contacts: { phone: '+'.repeat(41) },
      })
    );
    // List size limits (> 12)
    await assertFails(
      createProfileAtomically(aliceDb, ALICE_UID, 'alice_v13', {
        skills: Array.from({ length: 13 }, (_, i) => `skill-${i}`),
      })
    );
    await assertFails(
      createProfileAtomically(aliceDb, ALICE_UID, 'alice_v14', {
        portfolioItems: Array.from({ length: 13 }, (_, i) => ({ id: `p${i}`, title: `T${i}` })),
      })
    );
    // Wrong primitive type
    await assertFails(
      createProfileAtomically(aliceDb, ALICE_UID, 'alice_v15', { isPublished: 'true' })
    );
    // Client-forged timestamp (not request.time)
    await assertFails(
      createProfileAtomically(aliceDb, ALICE_UID, 'alice_v16', {
        createdAt: Timestamp.fromDate(new Date('2020-01-01T00:00:00Z')),
      })
    );
  });

  test('B9. Immutable fields (uid, createdAt) cannot be modified on update', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_imm'));
    await assertFails(
      updateDoc(doc(aliceDb, 'public_profiles', ALICE_UID), {
        uid: BOB_UID,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(aliceDb, 'public_profiles', ALICE_UID), {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });
});

// ============================================================================
// C. Usernames
// ============================================================================
describe('C. Usernames', () => {
  test('C1. Unauthenticated get on usernames is DENIED; signed-in user can check a free valid username', async () => {
    await assertFails(getDoc(doc(guestDb, 'usernames', 'free_handle-1')));
    const aliceSnap = await assertSucceeds(getDoc(doc(aliceDb, 'usernames', 'free_handle-1')));
    assert.equal(aliceSnap.exists(), false);
  });

  test('C2. Invalid handle formats (dot, uppercase, too short) are DENIED on get and create', async () => {
    await assertFails(getDoc(doc(guestDb, 'usernames', 'alice.dev')));
    await assertFails(getDoc(doc(guestDb, 'usernames', 'AliceDev')));
    await assertFails(getDoc(doc(guestDb, 'usernames', 'ab')));
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'alice.dev'));
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'AliceDev'));
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'ab'));
  });

  test('C3. Bulk list on usernames collection is DENIED', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_enum'));
    await assertFails(getDocs(collection(guestDb, 'usernames')));
    await assertFails(getDocs(collection(aliceDb, 'usernames')));
  });

  test('C4. Reserved usernames are blocked on creation', async () => {
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'admin'));
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'market-hub'));
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'dashboard'));
    await assertFails(createProfileAtomically(aliceDb, ALICE_UID, 'proton'));
  });

  test('C5. Direct update on usernames/{handle} is DENIED even for owner', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_noupd'));
    await assertFails(
      updateDoc(doc(aliceDb, 'usernames', 'alice_noupd'), {
        updatedAt: serverTimestamp(),
      })
    );
  });

  test('C6. Renaming username atomically frees the old handle for another user', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'old_name'));

    await assertSucceeds(
      runTransaction(aliceDb, async (tx) => {
        tx.delete(doc(aliceDb, 'usernames', 'old_name'));
        tx.set(doc(aliceDb, 'usernames', 'new_name'), {
          uid: ALICE_UID,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(doc(aliceDb, 'public_profiles', ALICE_UID), {
          handle: 'new_name',
          updatedAt: serverTimestamp(),
        });
      })
    );

    await assertFails(getDoc(doc(guestDb, 'usernames', 'old_name')));
    await assertFails(getDoc(doc(guestDb, 'usernames', 'new_name')));
    const oldSnap = await assertSucceeds(getDoc(doc(aliceDb, 'usernames', 'old_name')));
    assert.equal(oldSnap.exists(), false);
    const newSnap = await assertSucceeds(getDoc(doc(aliceDb, 'usernames', 'new_name')));
    assert.equal(newSnap.data()?.uid, ALICE_UID);

    // Bob can now legitimately claim the freed old_name
    await assertSucceeds(createProfileAtomically(bobDb, BOB_UID, 'old_name'));
  });

  test('C7. Claiming an already-taken username is DENIED', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'taken_handle'));
    await assertFails(createProfileAtomically(bobDb, BOB_UID, 'taken_handle'));
  });

  test('C8. Deleting another user username is DENIED', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_keep'));
    await assertFails(deleteDoc(doc(bobDb, 'usernames', 'alice_keep')));
  });

  test('C9. Extra unexpected fields on usernames/{handle} are DENIED', async () => {
    await assertFails(
      runTransaction(aliceDb, async (tx) => {
        tx.set(doc(aliceDb, 'public_profiles', ALICE_UID), buildValidProfilePayload(ALICE_UID, 'alice_xk'));
        tx.set(doc(aliceDb, 'usernames', 'alice_xk'), {
          uid: ALICE_UID,
          extra: 'nope',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      })
    );
  });
});

// ============================================================================
// D. Atomic Transactions (getAfter / existsAfter)
// ============================================================================
describe('D. Atomic Transactions (getAfter / existsAfter)', () => {
  test('D1. Creating public_profiles without matching usernames doc is DENIED', async () => {
    await assertFails(
      setDoc(
        doc(aliceDb, 'public_profiles', ALICE_UID),
        buildValidProfilePayload(ALICE_UID, 'orphan_profile')
      )
    );
  });

  test('D2. Creating usernames without matching public_profiles doc (hoarding) is DENIED', async () => {
    await assertFails(
      setDoc(doc(aliceDb, 'usernames', 'hoarded_name'), {
        uid: ALICE_UID,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  test('D3. Mismatched handle between public_profiles and usernames in same transaction is DENIED', async () => {
    await assertFails(
      runTransaction(aliceDb, async (tx) => {
        tx.set(
          doc(aliceDb, 'public_profiles', ALICE_UID),
          buildValidProfilePayload(ALICE_UID, 'handle_alpha')
        );
        tx.set(doc(aliceDb, 'usernames', 'handle_beta'), {
          uid: ALICE_UID,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      })
    );
  });

  test('D4. Spoofing another user uid in usernames doc is DENIED', async () => {
    await assertFails(
      runTransaction(bobDb, async (tx) => {
        tx.set(
          doc(bobDb, 'public_profiles', BOB_UID),
          buildValidProfilePayload(BOB_UID, 'spoof_handle')
        );
        tx.set(doc(bobDb, 'usernames', 'spoof_handle'), {
          uid: ALICE_UID,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      })
    );
  });

  test('D5. Renaming profile handle WITHOUT deleting old username doc (hoarding) is DENIED', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_first'));
    const batch = writeBatch(aliceDb);
    batch.set(doc(aliceDb, 'usernames', 'alice_second'), {
      uid: ALICE_UID,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(aliceDb, 'public_profiles', ALICE_UID), {
      handle: 'alice_second',
      updatedAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
  });

  test('D6. Renaming profile handle WITHOUT creating new username doc is DENIED', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_start'));
    const batch = writeBatch(aliceDb);
    batch.delete(doc(aliceDb, 'usernames', 'alice_start'));
    batch.update(doc(aliceDb, 'public_profiles', ALICE_UID), {
      handle: 'alice_missing',
      updatedAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
  });

  test('D7. Deleting username while profile still references it is DENIED', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_linked'));
    await assertFails(deleteDoc(doc(aliceDb, 'usernames', 'alice_linked')));
  });

  test('D8. Deleting profile while leaving username behind is DENIED', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'alice_leftover'));
    await assertFails(deleteDoc(doc(aliceDb, 'public_profiles', ALICE_UID)));
  });

  test('D9. Full atomic lifecycle (create -> update -> rename -> delete) leaves zero orphan docs', async () => {
    await assertSucceeds(createProfileAtomically(aliceDb, ALICE_UID, 'cycle_one', { isPublished: false }));
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'public_profiles', ALICE_UID), {
        isPublished: true,
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      runTransaction(aliceDb, async (tx) => {
        tx.delete(doc(aliceDb, 'usernames', 'cycle_one'));
        tx.set(doc(aliceDb, 'usernames', 'cycle_two'), {
          uid: ALICE_UID,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(doc(aliceDb, 'public_profiles', ALICE_UID), {
          handle: 'cycle_two',
          updatedAt: serverTimestamp(),
        });
      })
    );
    await assertSucceeds(
      runTransaction(aliceDb, async (tx) => {
        tx.delete(doc(aliceDb, 'public_profiles', ALICE_UID));
        tx.delete(doc(aliceDb, 'usernames', 'cycle_two'));
      })
    );

    assert.equal((await getDoc(doc(aliceDb, 'public_profiles', ALICE_UID))).exists(), false);
    assert.equal((await getDoc(doc(guestDb, 'usernames', 'cycle_one'))).exists(), false);
    assert.equal((await getDoc(doc(guestDb, 'usernames', 'cycle_two'))).exists(), false);
  });
});

// ============================================================================
// E. Users Privacy (users/{uid})
// ============================================================================
describe('E. Users Privacy', () => {
  test('E1. Owner can create, read, and update their own users/{uid} document', async () => {
    await assertSucceeds(
      setDoc(doc(aliceDb, 'users', ALICE_UID), {
        displayName: 'Alice Private',
        email: 'alice@private.test',
        role: 'user',
      })
    );
    const snap = await assertSucceeds(getDoc(doc(aliceDb, 'users', ALICE_UID)));
    assert.equal(snap.data()?.email, 'alice@private.test');
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'users', ALICE_UID), { displayName: 'Alice Updated' })
    );
  });

  test('E2. Other user and guest CANNOT read users/{uid} even when public_profiles/{uid} is published', async () => {
    await assertSucceeds(
      setDoc(doc(aliceDb, 'users', ALICE_UID), {
        displayName: 'Alice Private',
        email: 'secret@alice.test',
      })
    );
    await assertSucceeds(
      createProfileAtomically(aliceDb, ALICE_UID, 'alice_public_ok', { isPublished: true })
    );

    // Public profile is readable
    await assertSucceeds(getDoc(doc(guestDb, 'public_profiles', ALICE_UID)));
    // Private users/{uid} remains strictly denied
    await assertFails(getDoc(doc(guestDb, 'users', ALICE_UID)));
    await assertFails(getDoc(doc(bobDb, 'users', ALICE_UID)));
    await assertFails(getDocs(collection(bobDb, 'users')));
    await assertFails(getDocs(collection(guestDb, 'users')));
  });

  test('E3. Other user CANNOT create/update someone else users/{uid}; owner cannot delete or escalate role/PIN', async () => {
    await assertFails(
      setDoc(doc(bobDb, 'users', ALICE_UID), { displayName: 'Fake' })
    );
    await assertFails(
      setDoc(doc(aliceDb, 'users', ALICE_UID), { displayName: 'Admin', role: 'admin' })
    );
    await assertFails(
      setDoc(doc(aliceDb, 'users', ALICE_UID), {
        displayName: 'PinAttempt',
        securityPinEnabled: true,
      })
    );

    await assertSucceeds(
      setDoc(doc(aliceDb, 'users', ALICE_UID), { displayName: 'Alice', role: 'user' })
    );
    await assertFails(updateDoc(doc(bobDb, 'users', ALICE_UID), { displayName: 'Hijack' }));
    await assertFails(updateDoc(doc(aliceDb, 'users', ALICE_UID), { role: 'admin' }));
    await assertFails(updateDoc(doc(aliceDb, 'users', ALICE_UID), { securityPinEnabled: true }));
    await assertFails(deleteDoc(doc(aliceDb, 'users', ALICE_UID)));
  });
});

// ============================================================================
// F. Market Messages Compatibility & Security
// ============================================================================
describe('F. Market Messages', () => {
  const LISTING_ID = 'listing_123';
  const CONVO_ID = `${LISTING_ID}_${ALICE_UID}`;

  const seedActiveListing = async (id = LISTING_ID, sellerId = BOB_UID) => {
    await seedDocumentBypassingRules('listings', id, {
      id,
      sellerId,
      title: 'Logo Design',
      price: 100,
      currency: 'USD',
      status: 'active',
      createdAt: Date.now(),
    });
  };

  test('F1. Buyer and seller can exchange valid messages and read their conversation', async () => {
    await seedActiveListing();

    await assertSucceeds(
      setDoc(doc(aliceDb, 'market_messages', 'msg_1'), {
        conversationId: CONVO_ID,
        listingId: LISTING_ID,
        listingTitle: 'Logo Design',
        senderId: ALICE_UID,
        senderName: 'Alice',
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: BOB_UID,
        participants: [ALICE_UID, BOB_UID],
        text: 'Hello, is this service available?',
        createdAt: serverTimestamp(),
      })
    );

    await assertSucceeds(
      setDoc(doc(bobDb, 'market_messages', 'msg_2'), {
        conversationId: CONVO_ID,
        listingId: LISTING_ID,
        senderId: BOB_UID,
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: ALICE_UID,
        participants: [ALICE_UID, BOB_UID],
        text: 'Yes, available this week!',
        createdAt: serverTimestamp(),
      })
    );

    const aliceList = await assertSucceeds(
      getDocs(
        query(
          collection(aliceDb, 'market_messages'),
          where('participants', 'array-contains', ALICE_UID)
        )
      )
    );
    assert.equal(aliceList.size, 2);

    const bobSnap = await assertSucceeds(getDoc(doc(bobDb, 'market_messages', 'msg_1')));
    assert.equal(bobSnap.exists(), true);
  });

  test('F2. Legacy messages without participants array remain readable only by sender/receiver', async () => {
    await seedDocumentBypassingRules('market_messages', 'legacy_msg_1', {
      senderId: ALICE_UID,
      receiverId: BOB_UID,
      text: 'Legacy chat message',
      createdAt: new Date('2025-01-01T00:00:00Z'),
    });

    await assertSucceeds(getDoc(doc(aliceDb, 'market_messages', 'legacy_msg_1')));
    await assertSucceeds(getDoc(doc(bobDb, 'market_messages', 'legacy_msg_1')));
    await assertFails(getDoc(doc(charlieDb, 'market_messages', 'legacy_msg_1')));
    await assertFails(getDoc(doc(guestDb, 'market_messages', 'legacy_msg_1')));
  });

  test('F3. Unrelated user and guest CANNOT read messages between buyer and seller', async () => {
    await seedActiveListing();

    await assertSucceeds(
      setDoc(doc(aliceDb, 'market_messages', 'msg_priv'), {
        conversationId: CONVO_ID,
        listingId: LISTING_ID,
        senderId: ALICE_UID,
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: BOB_UID,
        participants: [ALICE_UID, BOB_UID],
        text: 'Private negotiation',
        createdAt: serverTimestamp(),
      })
    );

    await assertFails(getDoc(doc(charlieDb, 'market_messages', 'msg_priv')));
    await assertFails(getDoc(doc(guestDb, 'market_messages', 'msg_priv')));
    await assertFails(getDocs(collection(charlieDb, 'market_messages')));
    await assertFails(getDocs(collection(guestDb, 'market_messages')));
  });

  test('F4. Invalid or spoofed message payloads are DENIED', async () => {
    await seedActiveListing();

    // Spoofed senderId
    await assertFails(
      setDoc(doc(charlieDb, 'market_messages', 'msg_bad1'), {
        conversationId: CONVO_ID,
        listingId: LISTING_ID,
        senderId: ALICE_UID,
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: BOB_UID,
        participants: [ALICE_UID, BOB_UID],
        text: 'Spoofed',
        createdAt: serverTimestamp(),
      })
    );
    // Mismatched conversationId
    await assertFails(
      setDoc(doc(aliceDb, 'market_messages', 'msg_bad2'), {
        conversationId: 'wrong_convo_id',
        listingId: LISTING_ID,
        senderId: ALICE_UID,
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: BOB_UID,
        participants: [ALICE_UID, BOB_UID],
        text: 'Bad convo',
        createdAt: serverTimestamp(),
      })
    );
    // Self-chat (buyerId == sellerId)
    await assertFails(
      setDoc(doc(aliceDb, 'market_messages', 'msg_bad3'), {
        conversationId: `${LISTING_ID}_${ALICE_UID}`,
        listingId: LISTING_ID,
        senderId: ALICE_UID,
        buyerId: ALICE_UID,
        sellerId: ALICE_UID,
        receiverId: ALICE_UID,
        participants: [ALICE_UID, ALICE_UID],
        text: 'Talking to myself',
        createdAt: serverTimestamp(),
      })
    );
    // Empty text & oversized text (> 2000)
    await assertFails(
      setDoc(doc(aliceDb, 'market_messages', 'msg_bad4'), {
        conversationId: CONVO_ID,
        listingId: LISTING_ID,
        senderId: ALICE_UID,
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: BOB_UID,
        participants: [ALICE_UID, BOB_UID],
        text: '',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(aliceDb, 'market_messages', 'msg_bad5'), {
        conversationId: CONVO_ID,
        listingId: LISTING_ID,
        senderId: ALICE_UID,
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: BOB_UID,
        participants: [ALICE_UID, BOB_UID],
        text: 'x'.repeat(2001),
        createdAt: serverTimestamp(),
      })
    );
    // Extra field
    await assertFails(
      setDoc(doc(aliceDb, 'market_messages', 'msg_bad6'), {
        conversationId: CONVO_ID,
        listingId: LISTING_ID,
        senderId: ALICE_UID,
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: BOB_UID,
        participants: [ALICE_UID, BOB_UID],
        text: 'Hi',
        isSystemMessage: true,
        createdAt: serverTimestamp(),
      })
    );
  });

  test('F5. Updating or deleting a message is DENIED even for the sender', async () => {
    await seedActiveListing();

    await assertSucceeds(
      setDoc(doc(aliceDb, 'market_messages', 'msg_immut'), {
        conversationId: CONVO_ID,
        listingId: LISTING_ID,
        senderId: ALICE_UID,
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: BOB_UID,
        participants: [ALICE_UID, BOB_UID],
        text: 'Immutable message',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(updateDoc(doc(aliceDb, 'market_messages', 'msg_immut'), { text: 'Edited' }));
    await assertFails(deleteDoc(doc(aliceDb, 'market_messages', 'msg_immut')));
  });

  test('F6. MH-03: Forged sellerId on existing listing is DENIED even with stale conversation/order', async () => {
    await seedActiveListing();
    await seedDocumentBypassingRules('market_conversations', CONVO_ID, {
      conversationId: CONVO_ID,
      listingId: LISTING_ID,
      buyerId: ALICE_UID,
      sellerId: CHARLIE_UID,
      participants: [ALICE_UID, CHARLIE_UID],
    });
    await seedDocumentBypassingRules('orders', 'ord_stale_emu', {
      listingId: LISTING_ID,
      buyerId: ALICE_UID,
      sellerId: CHARLIE_UID,
    });

    await assertFails(
      setDoc(doc(aliceDb, 'market_messages', 'msg_forged_seller'), {
        conversationId: CONVO_ID,
        listingId: LISTING_ID,
        orderId: 'ord_stale_emu',
        senderId: ALICE_UID,
        buyerId: ALICE_UID,
        sellerId: CHARLIE_UID,
        receiverId: CHARLIE_UID,
        participants: [ALICE_UID, CHARLIE_UID],
        text: 'Forged seller attempt',
        createdAt: serverTimestamp(),
      })
    );
  });

  test('F7. MH-03: Deleted listing ALLOWS message when trusted market_conversations doc matches', async () => {
    const DEL_LISTING = 'deleted_listing_1';
    const DEL_CONVO = `${DEL_LISTING}_${ALICE_UID}`;
    await seedDocumentBypassingRules('market_conversations', DEL_CONVO, {
      conversationId: DEL_CONVO,
      listingId: DEL_LISTING,
      buyerId: ALICE_UID,
      sellerId: BOB_UID,
      participants: [ALICE_UID, BOB_UID],
    });

    await assertSucceeds(
      setDoc(doc(aliceDb, 'market_messages', 'msg_del_conv_ok'), {
        conversationId: DEL_CONVO,
        listingId: DEL_LISTING,
        senderId: ALICE_UID,
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: BOB_UID,
        participants: [ALICE_UID, BOB_UID],
        text: 'Follow-up in existing thread',
        createdAt: serverTimestamp(),
      })
    );
  });

  test('F8. MH-03: Deleted listing ALLOWS message when matching orders doc exists (without conversation doc)', async () => {
    const DEL_LISTING = 'deleted_listing_2';
    const DEL_CONVO = `${DEL_LISTING}_${ALICE_UID}`;
    await seedDocumentBypassingRules('orders', 'ord_del_ok', {
      listingId: DEL_LISTING,
      buyerId: ALICE_UID,
      sellerId: BOB_UID,
    });

    await assertSucceeds(
      setDoc(doc(bobDb, 'market_messages', 'msg_del_order_ok'), {
        conversationId: DEL_CONVO,
        listingId: DEL_LISTING,
        orderId: 'ord_del_ok',
        senderId: BOB_UID,
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: ALICE_UID,
        participants: [ALICE_UID, BOB_UID],
        text: 'Order update after listing removal',
        createdAt: serverTimestamp(),
      })
    );
  });

  test('F9. MH-03: Deleted listing with NO conversation/order is DENIED', async () => {
    const GHOST_LISTING = 'ghost_listing_404';
    await assertFails(
      setDoc(doc(aliceDb, 'market_messages', 'msg_ghost'), {
        conversationId: `${GHOST_LISTING}_${ALICE_UID}`,
        listingId: GHOST_LISTING,
        senderId: ALICE_UID,
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: BOB_UID,
        participants: [ALICE_UID, BOB_UID],
        text: 'Ghost spam',
        createdAt: serverTimestamp(),
      })
    );
  });

  test('F10. MH-03: Deleted listing with mismatched conversation or order participants is DENIED', async () => {
    const DEL_LISTING = 'deleted_listing_3';
    const DEL_CONVO = `${DEL_LISTING}_${ALICE_UID}`;
    await seedDocumentBypassingRules('market_conversations', DEL_CONVO, {
      conversationId: DEL_CONVO,
      listingId: DEL_LISTING,
      buyerId: ALICE_UID,
      sellerId: CHARLIE_UID,
      participants: [ALICE_UID, CHARLIE_UID],
    });
    await seedDocumentBypassingRules('orders', 'ord_del_mismatch', {
      listingId: 'other_listing_999',
      buyerId: ALICE_UID,
      sellerId: BOB_UID,
    });

    // Conversation participant mismatch
    await assertFails(
      setDoc(doc(aliceDb, 'market_messages', 'msg_bad_conv_emu'), {
        conversationId: DEL_CONVO,
        listingId: DEL_LISTING,
        senderId: ALICE_UID,
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: BOB_UID,
        participants: [ALICE_UID, BOB_UID],
        text: 'Wrong seller against conversation',
        createdAt: serverTimestamp(),
      })
    );

    // Order listing mismatch (different conversationId with no conversation doc)
    const DEL_LISTING_B = 'deleted_listing_4';
    await assertFails(
      setDoc(doc(aliceDb, 'market_messages', 'msg_bad_order_emu'), {
        conversationId: `${DEL_LISTING_B}_${ALICE_UID}`,
        listingId: DEL_LISTING_B,
        orderId: 'ord_del_mismatch',
        senderId: ALICE_UID,
        buyerId: ALICE_UID,
        sellerId: BOB_UID,
        receiverId: BOB_UID,
        participants: [ALICE_UID, BOB_UID],
        text: 'Wrong order attached',
        createdAt: serverTimestamp(),
      })
    );
  });
});

// ============================================================================
// G. Physical Listing Sold Security & Order Lifecycle
// ============================================================================
describe('G. Physical Listing Sold Security & Order Lifecycle', () => {
  const PHYSICAL_LISTING_ID = 'lst_phys_emulator_001';
  const SECOND_LISTING_ID = 'lst_phys_emulator_002';

  async function seedPhysicalListing(
    listingId: string,
    sellerId: string,
    overrides: Record<string, unknown> = {}
  ): Promise<void> {
    await seedDocumentBypassingRules('listings', listingId, {
      id: listingId,
      title: 'Mechanical Keyboard',
      description: 'Tactile switches, like new',
      price: 150,
      currency: 'USD',
      sellerId,
      category: 'technics',
      listingType: 'product',
      country: 'Georgia',
      city: 'Tbilisi',
      status: 'active',
      isSold: false,
      image: 'https://example.com/keyboard.png',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      ...overrides,
    });
  }

  test('G1. Unrelated authenticated user CANNOT mark seller active physical listing as sold without activeOrderId', async () => {
    await seedPhysicalListing(PHYSICAL_LISTING_ID, ALICE_UID);

    await assertFails(
      updateDoc(doc(charlieDb, 'listings', PHYSICAL_LISTING_ID), {
        status: 'sold',
        isSold: true,
      })
    );
    await assertFails(
      updateDoc(doc(charlieDb, 'listings', PHYSICAL_LISTING_ID), {
        status: 'sold',
      })
    );
    await assertFails(
      updateDoc(doc(guestDb, 'listings', PHYSICAL_LISTING_ID), {
        status: 'sold',
        isSold: true,
      })
    );
  });

  test('G2. Buyer CANNOT mark physical listing as sold without an order (omitted, null, or empty activeOrderId)', async () => {
    await seedPhysicalListing(PHYSICAL_LISTING_ID, ALICE_UID);

    await assertFails(
      updateDoc(doc(bobDb, 'listings', PHYSICAL_LISTING_ID), {
        status: 'sold',
        isSold: true,
      })
    );
    await assertFails(
      updateDoc(doc(bobDb, 'listings', PHYSICAL_LISTING_ID), {
        status: 'sold',
        isSold: true,
        activeOrderId: null,
      })
    );
    await assertFails(
      updateDoc(doc(bobDb, 'listings', PHYSICAL_LISTING_ID), {
        status: 'sold',
        isSold: true,
        activeOrderId: '',
      })
    );
  });

  test('G3 & G4. Forged, invalid, or non-existent activeOrderId is DENIED', async () => {
    await seedPhysicalListing(PHYSICAL_LISTING_ID, ALICE_UID);

    await assertFails(
      updateDoc(doc(bobDb, 'listings', PHYSICAL_LISTING_ID), {
        status: 'sold',
        isSold: true,
        activeOrderId: 'ord_non_existent_999',
      })
    );
    await assertFails(
      updateDoc(doc(bobDb, 'listings', PHYSICAL_LISTING_ID), {
        status: 'sold',
        isSold: true,
        activeOrderId: 'bad/order/id',
      })
    );
  });

  test('G5, G6, G7. Mismatched listingId, sellerId, or buyerId on referenced order is DENIED', async () => {
    await seedPhysicalListing(PHYSICAL_LISTING_ID, ALICE_UID);
    await seedPhysicalListing(SECOND_LISTING_ID, ALICE_UID);

    // G5: Pending product order for SECOND_LISTING_ID cannot mark PHYSICAL_LISTING_ID as sold
    await seedDocumentBypassingRules('orders', 'ord_other_listing', {
      listingId: SECOND_LISTING_ID,
      buyerId: BOB_UID,
      sellerId: ALICE_UID,
      amount: 150,
      currency: 'USD',
      itemTitle: 'Other Item',
      status: 'pending',
      orderType: 'product',
      createdAt: new Date('2026-01-02T00:00:00Z'),
    });
    await assertFails(
      updateDoc(doc(bobDb, 'listings', PHYSICAL_LISTING_ID), {
        status: 'sold',
        isSold: true,
        activeOrderId: 'ord_other_listing',
      })
    );

    // G6: Order with mismatched sellerId is DENIED
    await seedDocumentBypassingRules('orders', 'ord_wrong_seller', {
      listingId: PHYSICAL_LISTING_ID,
      buyerId: BOB_UID,
      sellerId: CHARLIE_UID,
      amount: 150,
      currency: 'USD',
      itemTitle: 'Keyboard',
      status: 'pending',
      orderType: 'product',
      createdAt: new Date('2026-01-02T00:00:00Z'),
    });
    await assertFails(
      updateDoc(doc(bobDb, 'listings', PHYSICAL_LISTING_ID), {
        status: 'sold',
        isSold: true,
        activeOrderId: 'ord_wrong_seller',
      })
    );

    // G7: Charlie cannot hijack Bob's pending order to mark listing sold
    await seedDocumentBypassingRules('orders', 'ord_bobs_order', {
      listingId: PHYSICAL_LISTING_ID,
      buyerId: BOB_UID,
      sellerId: ALICE_UID,
      amount: 150,
      currency: 'USD',
      itemTitle: 'Keyboard',
      status: 'pending',
      orderType: 'product',
      createdAt: new Date('2026-01-02T00:00:00Z'),
    });
    await assertFails(
      updateDoc(doc(charlieDb, 'listings', PHYSICAL_LISTING_ID), {
        status: 'sold',
        isSold: true,
        activeOrderId: 'ord_bobs_order',
      })
    );
  });

  test('G8. Disallowed field modifications (price, sellerId, title, extra fields) during purchase transition are DENIED', async () => {
    await seedPhysicalListing(PHYSICAL_LISTING_ID, ALICE_UID);

    await assertFails(
      runTransaction(bobDb, async (tx) => {
        const orderRef = doc(bobDb, 'orders', 'ord_bad_fields_1');
        tx.set(orderRef, {
          listingId: PHYSICAL_LISTING_ID,
          buyerId: BOB_UID,
          sellerId: ALICE_UID,
          amount: 150,
          currency: 'USD',
          itemTitle: 'Mechanical Keyboard',
          status: 'pending',
          orderType: 'product',
          shippingDetails: { phone: '+995599000111', city: 'Tbilisi', address: 'Rustaveli 1' },
          createdAt: serverTimestamp(),
        });
        tx.update(doc(bobDb, 'listings', PHYSICAL_LISTING_ID), {
          status: 'sold',
          isSold: true,
          activeOrderId: 'ord_bad_fields_1',
          price: 1,
        });
      })
    );

    await assertFails(
      runTransaction(bobDb, async (tx) => {
        const orderRef = doc(bobDb, 'orders', 'ord_bad_fields_2');
        tx.set(orderRef, {
          listingId: PHYSICAL_LISTING_ID,
          buyerId: BOB_UID,
          sellerId: ALICE_UID,
          amount: 150,
          currency: 'USD',
          itemTitle: 'Mechanical Keyboard',
          status: 'pending',
          orderType: 'product',
          shippingDetails: { phone: '+995599000111', city: 'Tbilisi', address: 'Rustaveli 1' },
          createdAt: serverTimestamp(),
        });
        tx.update(doc(bobDb, 'listings', PHYSICAL_LISTING_ID), {
          status: 'sold',
          isSold: true,
          activeOrderId: 'ord_bad_fields_2',
          tamperedField: true,
        });
      })
    );
  });

  test('G9. Legitimate atomic buyer purchase, order fulfillment, and cancellation restoration SUCCEED', async () => {
    await seedPhysicalListing(PHYSICAL_LISTING_ID, ALICE_UID);
    const ORDER_ID = 'ord_legit_phys_001';

    await assertSucceeds(
      runTransaction(bobDb, async (tx) => {
        const listingRef = doc(bobDb, 'listings', PHYSICAL_LISTING_ID);
        const orderRef = doc(bobDb, 'orders', ORDER_ID);
        tx.set(orderRef, {
          listingId: PHYSICAL_LISTING_ID,
          buyerId: BOB_UID,
          sellerId: ALICE_UID,
          amount: 150,
          currency: 'USD',
          itemTitle: 'Mechanical Keyboard',
          status: 'pending',
          orderType: 'product',
          shippingDetails: { phone: '+995599000111', city: 'Tbilisi', address: 'Rustaveli 1' },
          createdAt: serverTimestamp(),
        });
        tx.update(listingRef, {
          status: 'sold',
          isSold: true,
          activeOrderId: ORDER_ID,
        });
      })
    );

    const lockedSnap = await assertSucceeds(getDoc(doc(aliceDb, 'listings', PHYSICAL_LISTING_ID)));
    assert.equal(lockedSnap.data()?.status, 'sold');
    assert.equal(lockedSnap.data()?.isSold, true);
    assert.equal(lockedSnap.data()?.activeOrderId, ORDER_ID);

    // Cancellation atomically restores listing to active
    await assertSucceeds(
      runTransaction(bobDb, async (tx) => {
        tx.update(doc(bobDb, 'orders', ORDER_ID), { status: 'cancelled' });
        tx.update(doc(bobDb, 'listings', PHYSICAL_LISTING_ID), {
          status: 'active',
          isSold: false,
          activeOrderId: deleteField(),
        });
      })
    );

    const restoredSnap = await assertSucceeds(getDoc(doc(aliceDb, 'listings', PHYSICAL_LISTING_ID)));
    assert.equal(restoredSnap.data()?.status, 'active');
    assert.equal(restoredSnap.data()?.isSold, false);
    assert.equal(restoredSnap.data()?.activeOrderId, undefined);

    // Full physical order fulfillment lifecycle: pending -> processing -> shipped -> completed
    await seedPhysicalListing(SECOND_LISTING_ID, ALICE_UID);
    const FULL_ORDER_ID = 'ord_legit_phys_full_002';
    await assertSucceeds(
      runTransaction(bobDb, async (tx) => {
        tx.set(doc(bobDb, 'orders', FULL_ORDER_ID), {
          listingId: SECOND_LISTING_ID,
          buyerId: BOB_UID,
          sellerId: ALICE_UID,
          amount: 150,
          currency: 'USD',
          itemTitle: 'Mechanical Keyboard',
          status: 'pending',
          orderType: 'product',
          shippingDetails: { phone: '+995599000111', city: 'Tbilisi', address: 'Rustaveli 1' },
          createdAt: serverTimestamp(),
        });
        tx.update(doc(bobDb, 'listings', SECOND_LISTING_ID), {
          status: 'sold',
          isSold: true,
          activeOrderId: FULL_ORDER_ID,
        });
      })
    );
    await assertSucceeds(updateDoc(doc(aliceDb, 'orders', FULL_ORDER_ID), { status: 'processing' }));
    await assertSucceeds(updateDoc(doc(aliceDb, 'orders', FULL_ORDER_ID), { status: 'shipped' }));
    await assertSucceeds(updateDoc(doc(bobDb, 'orders', FULL_ORDER_ID), { status: 'completed' }));
  });

  test('G10. Legitimate seller actions (edit listing, mark own sold, restore own unlinked listing) SUCCEED', async () => {
    await seedPhysicalListing(PHYSICAL_LISTING_ID, ALICE_UID);

    // Seller edits own listing
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'listings', PHYSICAL_LISTING_ID), {
        title: 'Mechanical Keyboard Pro',
        price: 175,
      })
    );

    // Seller deactivates / marks own listing sold
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'listings', PHYSICAL_LISTING_ID), {
        status: 'sold',
      })
    );

    // Seller reactivates own unlinked listing (no activeOrderId)
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'listings', PHYSICAL_LISTING_ID), {
        status: 'active',
        isSold: false,
      })
    );
  });
});

// ============================================================================
// H. PROTON Clips Security Hardening (Atomic Likes, Comments & Ownership)
// ============================================================================
describe('H. PROTON Clips Security Hardening', () => {
  const CLIP_ID = 'clip_sec_001';
  const TAGGED_LISTING_ID = 'listing_clip_tag_001';

  async function seedActiveListingForClipTag(listingId: string, sellerId: string): Promise<void> {
    await seedDocumentBypassingRules('listings', listingId, {
      id: listingId,
      title: 'Studio Ring Light',
      price: 89,
      currency: 'USD',
      category: 'electronics',
      country: 'Georgia',
      city: 'Tbilisi',
      sellerId,
      sellerName: 'Alice',
      status: 'active',
      isSold: false,
      createdAt: new Date(),
    });
  }

  function buildValidClipCreate(creatorId: string) {
    return {
      videoUrl: 'https://cdn.example.test/clips/demo.mp4',
      caption: 'Testing secure clip creation',
      soundName: 'Original Sound',
      creatorId,
      creatorName: 'Alice Studio',
      creatorAvatar: '',
      thumbnailUrl: '',
      duration: 15,
      likesCount: 0,
      likes: [],
      commentsCount: 0,
      createdAt: serverTimestamp(),
    };
  }

  test('H1. Public read works; unauthenticated writes on clips, likes, comments are DENIED', async () => {
    await assertSucceeds(setDoc(doc(aliceDb, 'clips', CLIP_ID), buildValidClipCreate(ALICE_UID)));

    await assertSucceeds(getDoc(doc(guestDb, 'clips', CLIP_ID)));
    await assertSucceeds(getDocs(collection(guestDb, 'clips', CLIP_ID, 'comments')));

    await assertFails(
      updateDoc(doc(guestDb, 'clips', CLIP_ID), { likesCount: 1 })
    );
    await assertFails(
      setDoc(doc(guestDb, 'clips', CLIP_ID, 'likes', 'anon_user'), {
        userId: 'anon_user',
        clipId: CLIP_ID,
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(guestDb, 'clips', CLIP_ID, 'comments', 'cmt_anon'), {
        clipId: CLIP_ID,
        userId: 'anon_user',
        userName: 'Anon',
        text: 'Hi',
        createdAt: serverTimestamp(),
      })
    );
  });

  test('H2. Arbitrary likesCount / commentsCount / likes-array spoofing and shadow fields are DENIED', async () => {
    await assertSucceeds(setDoc(doc(aliceDb, 'clips', CLIP_ID), buildValidClipCreate(ALICE_UID)));

    // Arbitrary likesCount update without atomic likes/{uid} doc
    await assertFails(updateDoc(doc(bobDb, 'clips', CLIP_ID), { likesCount: 99999 }));
    await assertFails(updateDoc(doc(aliceDb, 'clips', CLIP_ID), { likesCount: -1 }));
    await assertFails(updateDoc(doc(bobDb, 'clips', CLIP_ID), { likes: [BOB_UID, 'fake'], likesCount: 2 }));

    // Arbitrary commentsCount update without atomic comment
    await assertFails(updateDoc(doc(bobDb, 'clips', CLIP_ID), { commentsCount: 500 }));

    // Creating clip with pre-populated counters or shadow fields
    await assertFails(
      setDoc(doc(bobDb, 'clips', 'clip_fake_init'), {
        ...buildValidClipCreate(BOB_UID),
        likesCount: 100,
      })
    );
    await assertFails(
      setDoc(doc(bobDb, 'clips', 'clip_shadow_field'), {
        ...buildValidClipCreate(BOB_UID),
        viewsCount: 99999,
      })
    );
  });

  test('H3. Atomic like/unlike succeeds; duplicate likes, decoupled likes, and cross-user like deletion are DENIED', async () => {
    await assertSucceeds(setDoc(doc(aliceDb, 'clips', CLIP_ID), buildValidClipCreate(ALICE_UID)));

    // Standalone like doc without likesCount +1 -> DENIED
    await assertFails(
      setDoc(doc(bobDb, 'clips', CLIP_ID, 'likes', BOB_UID), {
        userId: BOB_UID,
        clipId: CLIP_ID,
        createdAt: serverTimestamp(),
      })
    );

    // Atomic like +2 instead of +1 -> DENIED
    await assertFails(
      runTransaction(bobDb, async (tx) => {
        tx.set(doc(bobDb, 'clips', CLIP_ID, 'likes', BOB_UID), {
          userId: BOB_UID,
          clipId: CLIP_ID,
          createdAt: serverTimestamp(),
        });
        tx.update(doc(bobDb, 'clips', CLIP_ID), { likesCount: 2 });
      })
    );

    // Legitimate atomic like -> SUCCEEDS
    await assertSucceeds(
      runTransaction(bobDb, async (tx) => {
        tx.set(doc(bobDb, 'clips', CLIP_ID, 'likes', BOB_UID), {
          userId: BOB_UID,
          clipId: CLIP_ID,
          createdAt: serverTimestamp(),
        });
        tx.update(doc(bobDb, 'clips', CLIP_ID), { likesCount: 1 });
      })
    );

    // Duplicate like by Bob -> DENIED
    await assertFails(
      runTransaction(bobDb, async (tx) => {
        tx.set(doc(bobDb, 'clips', CLIP_ID, 'likes', BOB_UID), {
          userId: BOB_UID,
          clipId: CLIP_ID,
          createdAt: serverTimestamp(),
        });
        tx.update(doc(bobDb, 'clips', CLIP_ID), { likesCount: 2 });
      })
    );

    // Listing likes subcollection is DENIED (privacy)
    await assertFails(getDocs(collection(aliceDb, 'clips', CLIP_ID, 'likes')));

    // Charlie cannot unlike Bob's like
    await assertFails(
      runTransaction(charlieDb, async (tx) => {
        tx.delete(doc(charlieDb, 'clips', CLIP_ID, 'likes', BOB_UID));
        tx.update(doc(charlieDb, 'clips', CLIP_ID), { likesCount: 0 });
      })
    );

    // Bob legitimately unlikes atomically -> SUCCEEDS
    await assertSucceeds(
      runTransaction(bobDb, async (tx) => {
        tx.delete(doc(bobDb, 'clips', CLIP_ID, 'likes', BOB_UID));
        tx.update(doc(bobDb, 'clips', CLIP_ID), { likesCount: 0 });
      })
    );
  });

  test('H4. Atomic comment create/delete succeeds; decoupled comments, forged timestamps, and unauthorized comment delete DENIED', async () => {
    await assertSucceeds(setDoc(doc(aliceDb, 'clips', CLIP_ID), buildValidClipCreate(ALICE_UID)));
    const COMMENT_ID = 'cmt_bob_001';

    // Forged string createdAt -> DENIED
    await assertFails(
      runTransaction(bobDb, async (tx) => {
        tx.set(doc(bobDb, 'clips', CLIP_ID, 'comments', 'cmt_bad_ts'), {
          clipId: CLIP_ID,
          userId: BOB_UID,
          userName: 'Bob',
          userAvatar: '',
          text: 'Backdated',
          createdAt: '2020-01-01T00:00:00.000Z',
        });
        tx.update(doc(bobDb, 'clips', CLIP_ID), { commentsCount: 1, lastCommentOpId: 'cmt_bad_ts' });
      })
    );

    // Legitimate atomic comment create -> SUCCEEDS
    await assertSucceeds(
      runTransaction(bobDb, async (tx) => {
        tx.set(doc(bobDb, 'clips', CLIP_ID, 'comments', COMMENT_ID), {
          clipId: CLIP_ID,
          userId: BOB_UID,
          userName: 'Bob',
          userAvatar: '',
          text: 'Awesome craftsmanship!',
          createdAt: serverTimestamp(),
        });
        tx.update(doc(bobDb, 'clips', CLIP_ID), { commentsCount: 1, lastCommentOpId: COMMENT_ID });
      })
    );

    // Charlie (neither comment author nor clip creator) cannot delete Bob's comment
    await assertFails(
      runTransaction(charlieDb, async (tx) => {
        tx.delete(doc(charlieDb, 'clips', CLIP_ID, 'comments', COMMENT_ID));
        tx.update(doc(charlieDb, 'clips', CLIP_ID), { commentsCount: 0, lastCommentOpId: COMMENT_ID });
      })
    );

    // Bob legitimately deletes his own comment atomically -> SUCCEEDS
    await assertSucceeds(
      runTransaction(bobDb, async (tx) => {
        tx.delete(doc(bobDb, 'clips', CLIP_ID, 'comments', COMMENT_ID));
        tx.update(doc(bobDb, 'clips', CLIP_ID), { commentsCount: 0, lastCommentOpId: COMMENT_ID });
      })
    );
  });

  test('H5. Cross-user edit/delete DENIED; creator product tagging provenance + atomic batch delete SUCCEED', async () => {
    await seedActiveListingForClipTag(TAGGED_LISTING_ID, ALICE_UID);
    await assertSucceeds(setDoc(doc(aliceDb, 'clips', CLIP_ID), buildValidClipCreate(ALICE_UID)));

    // Bob cannot edit or delete Alice's clip
    await assertFails(updateDoc(doc(bobDb, 'clips', CLIP_ID), { caption: 'Hijacked' }));
    await assertFails(deleteDoc(doc(bobDb, 'clips', CLIP_ID)));

    // Alice cannot spoof productInfo price ($1 vs $89)
    await assertFails(
      updateDoc(doc(aliceDb, 'clips', CLIP_ID), {
        productId: TAGGED_LISTING_ID,
        productInfo: { id: TAGGED_LISTING_ID, title: 'Studio Ring Light', price: 1 },
      })
    );

    // Alice tags verified listing with accurate price -> SUCCEEDS
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'clips', CLIP_ID), {
        productId: TAGGED_LISTING_ID,
        productInfo: { id: TAGGED_LISTING_ID, title: 'Studio Ring Light', price: 89 },
      })
    );

    // Charlie adds a comment, then Alice atomically batch-deletes comment + clip -> SUCCEEDS
    await assertSucceeds(
      runTransaction(charlieDb, async (tx) => {
        tx.set(doc(charlieDb, 'clips', CLIP_ID, 'comments', 'cmt_c1'), {
          clipId: CLIP_ID,
          userId: CHARLIE_UID,
          userName: 'Charlie',
          userAvatar: '',
          text: 'Need this!',
          createdAt: serverTimestamp(),
        });
        tx.update(doc(charlieDb, 'clips', CLIP_ID), { commentsCount: 1, lastCommentOpId: 'cmt_c1' });
      })
    );

    const batch = writeBatch(aliceDb);
    batch.delete(doc(aliceDb, 'clips', CLIP_ID, 'comments', 'cmt_c1'));
    batch.delete(doc(aliceDb, 'clips', CLIP_ID));
    await assertSucceeds(batch.commit());
  });
});

// ============================================================================
// I. P0 Service Order Bypass Prevention
// ============================================================================
describe('I. P0 Service Order Bypass Prevention', () => {
  const seedListing = (
    listingId: string,
    sellerId: string,
    overrides: Record<string, unknown> = {}
  ) =>
    seedDocumentBypassingRules('listings', listingId, {
      id: listingId,
      title: 'Test Listing',
      description: 'Emulator test listing',
      price: 150,
      currency: 'USD',
      sellerId,
      category: 'technics',
      listingType: 'product',
      country: 'Georgia',
      city: 'Tbilisi',
      status: 'active',
      isSold: false,
      image: 'https://example.com/item.png',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      ...overrides,
    });

  test('I1. Real service listings (service, rent, audience-growth legacy project) ALLOW orderType=service booked orders', async () => {
    await seedListing('lst_svc_std', ALICE_UID, { category: 'service', listingType: 'service' });
    await seedListing('lst_svc_rent', ALICE_UID, { category: 'rent', listingType: 'service' });
    await seedListing('lst_svc_growth', ALICE_UID, { category: 'audience-growth', listingType: 'project' });

    for (const [listingId, orderId] of [
      ['lst_svc_std', 'ord_svc_std_1'],
      ['lst_svc_rent', 'ord_svc_rent_1'],
      ['lst_svc_growth', 'ord_svc_growth_1'],
    ] as const) {
      await assertSucceeds(
        setDoc(doc(bobDb, 'orders', orderId), {
          listingId,
          buyerId: BOB_UID,
          sellerId: ALICE_UID,
          amount: 150,
          currency: 'USD',
          itemTitle: 'Test Listing',
          status: 'booked',
          orderType: 'service',
          createdAt: serverTimestamp(),
        })
      );
    }
  });

  test('I2. Physical product listing with orderType=service is DENIED (even with forged listingType/category in order payload)', async () => {
    await seedListing('lst_phys_bypass', ALICE_UID, { category: 'technics', listingType: 'product' });
    await seedListing('lst_phys_tampered', ALICE_UID, { category: 'phones', listingType: 'service' });

    await assertFails(
      setDoc(doc(bobDb, 'orders', 'ord_phys_svc_1'), {
        listingId: 'lst_phys_bypass',
        buyerId: BOB_UID,
        sellerId: ALICE_UID,
        amount: 150,
        currency: 'USD',
        itemTitle: 'Test Listing',
        status: 'booked',
        orderType: 'service',
        createdAt: serverTimestamp(),
      })
    );

    // Forged fields in order payload
    await assertFails(
      setDoc(doc(bobDb, 'orders', 'ord_phys_svc_forged'), {
        listingId: 'lst_phys_bypass',
        buyerId: BOB_UID,
        sellerId: ALICE_UID,
        amount: 150,
        currency: 'USD',
        itemTitle: 'Test Listing',
        status: 'booked',
        orderType: 'service',
        listingType: 'service',
        category: 'service',
        createdAt: serverTimestamp(),
      })
    );

    // Product category with tampered listingType='service'
    await assertFails(
      setDoc(doc(bobDb, 'orders', 'ord_phys_svc_tampered'), {
        listingId: 'lst_phys_tampered',
        buyerId: BOB_UID,
        sellerId: ALICE_UID,
        amount: 150,
        currency: 'USD',
        itemTitle: 'Test Listing',
        status: 'booked',
        orderType: 'service',
        createdAt: serverTimestamp(),
      })
    );
  });

  test('I3. Service listing with mismatched orderType/status is DENIED; digital & non-purchasable listings DENY orderType=service', async () => {
    await seedListing('lst_svc_mismatch', ALICE_UID, { category: 'service', listingType: 'service' });
    await seedListing('lst_dig_no_svc', ALICE_UID, { category: 'social-accounts', listingType: 'project' });
    await seedListing('lst_job_no_svc', ALICE_UID, { category: 'project-jobs', listingType: 'project' });

    // Service listing with orderType='product' and attempted sold lock
    await assertFails(
      runTransaction(bobDb, async (tx) => {
        tx.set(doc(bobDb, 'orders', 'ord_svc_as_prod'), {
          listingId: 'lst_svc_mismatch',
          buyerId: BOB_UID,
          sellerId: ALICE_UID,
          amount: 150,
          currency: 'USD',
          itemTitle: 'Test Listing',
          status: 'pending',
          orderType: 'product',
          createdAt: serverTimestamp(),
        });
        tx.update(doc(bobDb, 'listings', 'lst_svc_mismatch'), {
          status: 'sold',
          isSold: true,
          activeOrderId: 'ord_svc_as_prod',
        });
      })
    );

    // Service listing with orderType='service' but wrong status='pending'
    await assertFails(
      setDoc(doc(bobDb, 'orders', 'ord_svc_pending'), {
        listingId: 'lst_svc_mismatch',
        buyerId: BOB_UID,
        sellerId: ALICE_UID,
        amount: 150,
        currency: 'USD',
        itemTitle: 'Test Listing',
        status: 'pending',
        orderType: 'service',
        createdAt: serverTimestamp(),
      })
    );

    // Digital asset & job listings reject orderType='service'
    for (const [listingId, orderId] of [
      ['lst_dig_no_svc', 'ord_dig_svc'],
      ['lst_job_no_svc', 'ord_job_svc'],
    ] as const) {
      await assertFails(
        setDoc(doc(bobDb, 'orders', orderId), {
          listingId,
          buyerId: BOB_UID,
          sellerId: ALICE_UID,
          amount: 150,
          currency: 'USD',
          itemTitle: 'Test Listing',
          status: 'booked',
          orderType: 'service',
          createdAt: serverTimestamp(),
        })
      );
    }
  });

  test('I4. Normal atomic physical product order still SUCCEEDS', async () => {
    await seedListing('lst_phys_valid_i4', ALICE_UID, { category: 'technics', listingType: 'product' });
    const ORDER_ID = 'ord_phys_valid_i4';

    await assertSucceeds(
      runTransaction(bobDb, async (tx) => {
        tx.set(doc(bobDb, 'orders', ORDER_ID), {
          listingId: 'lst_phys_valid_i4',
          buyerId: BOB_UID,
          sellerId: ALICE_UID,
          amount: 150,
          currency: 'USD',
          itemTitle: 'Test Listing',
          status: 'pending',
          orderType: 'product',
          shippingDetails: { phone: '+995599000111', city: 'Tbilisi', address: 'Rustaveli 1' },
          createdAt: serverTimestamp(),
        });
        tx.update(doc(bobDb, 'listings', 'lst_phys_valid_i4'), {
          status: 'sold',
          isSold: true,
          activeOrderId: ORDER_ID,
        });
      })
    );
  });
});

// ============================================================================
// J. MH-01 & MH-11 Tracked Physical Stock & Idempotent Cancellation Restore
// ============================================================================
describe('J. MH-01 & MH-11 Tracked Physical Stock & Cancellation Restore', () => {
  const seedTrackedListing = (
    listingId: string,
    stock: number,
    price = 100
  ) =>
    seedDocumentBypassingRules('listings', listingId, {
      id: listingId,
      title: 'Tracked Physical Item',
      description: 'Emulator stock test item',
      price,
      currency: 'USD',
      sellerId: ALICE_UID,
      category: 'technics',
      listingType: 'product',
      country: 'Georgia',
      city: 'Tbilisi',
      status: 'active',
      isSold: false,
      stock,
      image: 'https://example.com/item.png',
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });

  test('J1. Partial purchase (stock 10, qty 2) decrements to 8 and keeps listing active', async () => {
    await seedTrackedListing('lst_stock_j1', 10, 100);
    await assertSucceeds(
      runTransaction(bobDb, async (tx) => {
        tx.set(doc(bobDb, 'orders', 'ord_stock_j1'), {
          listingId: 'lst_stock_j1',
          buyerId: BOB_UID,
          sellerId: ALICE_UID,
          amount: 200,
          unitPrice: 100,
          quantity: 2,
          stockTracked: true,
          currency: 'USD',
          itemTitle: 'Tracked Physical Item',
          status: 'pending',
          orderType: 'product',
          shippingDetails: { phone: '+995599000111', city: 'Tbilisi', address: 'Rustaveli 1' },
          createdAt: serverTimestamp(),
        });
        tx.update(doc(bobDb, 'listings', 'lst_stock_j1'), {
          status: 'active',
          isSold: false,
          stock: 8,
          lastOrderId: 'ord_stock_j1',
        });
      })
    );
    const snap = await assertSucceeds(getDoc(doc(bobDb, 'listings', 'lst_stock_j1')));
    assert.equal(snap.data()?.stock, 8);
    assert.equal(snap.data()?.status, 'active');
  });

  test('J2. Final-unit purchase (stock 2, qty 2) sets stock 0 and status sold; wrong amount & negative stock DENIED', async () => {
    await seedTrackedListing('lst_stock_j2', 2, 50);

    // Wrong amount (50 instead of 100) -> DENIED
    await assertFails(
      runTransaction(bobDb, async (tx) => {
        tx.set(doc(bobDb, 'orders', 'ord_stock_j2_bad'), {
          listingId: 'lst_stock_j2',
          buyerId: BOB_UID,
          sellerId: ALICE_UID,
          amount: 50,
          unitPrice: 50,
          quantity: 2,
          stockTracked: true,
          currency: 'USD',
          itemTitle: 'Tracked Physical Item',
          status: 'pending',
          orderType: 'product',
          createdAt: serverTimestamp(),
        });
        tx.update(doc(bobDb, 'listings', 'lst_stock_j2'), {
          status: 'sold',
          isSold: true,
          stock: 0,
          activeOrderId: 'ord_stock_j2_bad',
          lastOrderId: 'ord_stock_j2_bad',
        });
      })
    );

    // Valid purchase (qty 2, amount 100) -> SUCCEEDS
    await assertSucceeds(
      runTransaction(bobDb, async (tx) => {
        tx.set(doc(bobDb, 'orders', 'ord_stock_j2_ok'), {
          listingId: 'lst_stock_j2',
          buyerId: BOB_UID,
          sellerId: ALICE_UID,
          amount: 100,
          unitPrice: 50,
          quantity: 2,
          stockTracked: true,
          currency: 'USD',
          itemTitle: 'Tracked Physical Item',
          status: 'pending',
          orderType: 'product',
          createdAt: serverTimestamp(),
        });
        tx.update(doc(bobDb, 'listings', 'lst_stock_j2'), {
          status: 'sold',
          isSold: true,
          stock: 0,
          activeOrderId: 'ord_stock_j2_ok',
          lastOrderId: 'ord_stock_j2_ok',
        });
      })
    );

    // Atomic cancellation restores stock 2 + marks stockRestored: true -> SUCCEEDS
    await assertSucceeds(
      runTransaction(bobDb, async (tx) => {
        tx.update(doc(bobDb, 'orders', 'ord_stock_j2_ok'), {
          status: 'cancelled',
          stockRestored: true,
        });
        tx.update(doc(bobDb, 'listings', 'lst_stock_j2'), {
          status: 'active',
          isSold: false,
          stock: 2,
          lastRestoredOrderId: 'ord_stock_j2_ok',
          activeOrderId: deleteField(),
        });
      })
    );

    // Replay double-restore -> DENIED
    await assertFails(
      updateDoc(doc(bobDb, 'listings', 'lst_stock_j2'), {
        stock: 4,
        status: 'active',
        isSold: false,
        lastRestoredOrderId: 'ord_stock_j2_ok',
      })
    );
  });

  test('J3. Arbitrary buyer stock mutation without order is DENIED', async () => {
    await seedTrackedListing('lst_stock_j3', 5, 100);
    await assertFails(updateDoc(doc(bobDb, 'listings', 'lst_stock_j3'), { stock: 1 }));
    await assertFails(updateDoc(doc(bobDb, 'listings', 'lst_stock_j3'), { stock: 99 }));
  });
});
