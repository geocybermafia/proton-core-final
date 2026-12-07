import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyDeletedListingToState,
  clearSelectedListingIfDeleted,
  removeListingById,
  type ListingDeletionUiState,
} from '../src/lib/marketListingDeletion';

interface TestListing {
  id: string;
  title: string;
}

const makeListing = (id: string, title = `Listing ${id}`): TestListing => ({ id, title });

async function runDeleteFlow(params: {
  state: ListingDeletionUiState<TestListing>;
  id: string;
  deleteFromFirestore: (id: string) => Promise<void>;
}): Promise<{ ok: boolean; state: ListingDeletionUiState<TestListing>; error?: string }> {
  try {
    await params.deleteFromFirestore(params.id);
    return {
      ok: true,
      state: applyDeletedListingToState(params.state, params.id),
    };
  } catch (err: any) {
    return {
      ok: false,
      state: params.state,
      error: err?.message || 'delete failed',
    };
  }
}

describe('PROTON MarketHub — B-2.1 Listing Deletion State Consistency', () => {
  test('1. Removes deleted listing from listings state after successful Firestore deletion', async () => {
    const a = makeListing('lst_1');
    const b = makeListing('lst_2');
    const initial: ListingDeletionUiState<TestListing> = {
      listings: [a, b],
      appendedListings: [],
      page1Docs: [a, b],
      selectedListing: null,
    };

    const res = await runDeleteFlow({
      state: initial,
      id: 'lst_1',
      deleteFromFirestore: async () => {},
    });

    assert.equal(res.ok, true);
    assert.deepEqual(res.state.listings.map((l) => l.id), ['lst_2']);
    assert.deepEqual(res.state.page1Docs.map((l) => l.id), ['lst_2']);
  });

  test('2. Removes deleted listing from appendedListingsRef so page-1 snapshot merge cannot resurrect it', async () => {
    const p1 = makeListing('lst_p1');
    const p2a = makeListing('lst_p2a');
    const p2b = makeListing('lst_p2b');
    const initial: ListingDeletionUiState<TestListing> = {
      listings: [p1, p2a, p2b],
      appendedListings: [p2a, p2b],
      page1Docs: [p1],
      selectedListing: null,
    };

    const res = await runDeleteFlow({
      state: initial,
      id: 'lst_p2a',
      deleteFromFirestore: async () => {},
    });

    assert.equal(res.ok, true);
    assert.deepEqual(res.state.appendedListings.map((l) => l.id), ['lst_p2b']);
    assert.deepEqual(res.state.listings.map((l) => l.id), ['lst_p1', 'lst_p2b']);
  });

  test('3. Closes details modal (clears selectedListing) when deleted listing is currently selected', () => {
    const target = makeListing('lst_open');
    const other = makeListing('lst_other');
    const state: ListingDeletionUiState<TestListing> = {
      listings: [target, other],
      appendedListings: [],
      page1Docs: [target, other],
      selectedListing: target,
    };

    const next = applyDeletedListingToState(state, 'lst_open');
    assert.equal(next.selectedListing, null);
    assert.deepEqual(next.listings, [other]);

    // Deleting a different listing must keep an unrelated open modal intact
    const keepModal = clearSelectedListingIfDeleted(other, 'lst_open');
    assert.equal(keepModal, other);
  });

  test('4. Leaves all other listings completely untouched and preserves immutability', () => {
    const a = makeListing('lst_a', 'Keep A');
    const b = makeListing('lst_b', 'Delete B');
    const c = makeListing('lst_c', 'Keep C');
    const originalList = [a, b, c];

    const next = removeListingById(originalList, 'lst_b');
    assert.equal(next.length, 2);
    assert.strictEqual(next[0], a);
    assert.strictEqual(next[1], c);
    // Original array not mutated in place
    assert.equal(originalList.length, 3);
  });

  test('5. Preserves listing across ALL states when Firestore deletion fails (no optimistic removal)', async () => {
    const a = makeListing('lst_keep');
    const b = makeListing('lst_fail');
    const initial: ListingDeletionUiState<TestListing> = {
      listings: [a, b],
      appendedListings: [b],
      page1Docs: [a],
      selectedListing: b,
    };

    const res = await runDeleteFlow({
      state: initial,
      id: 'lst_fail',
      deleteFromFirestore: async () => {
        throw new Error('permission-denied');
      },
    });

    assert.equal(res.ok, false);
    assert.equal(res.error, 'permission-denied');
    assert.strictEqual(res.state, initial);
    assert.deepEqual(res.state.listings.map((l) => l.id), ['lst_keep', 'lst_fail']);
    assert.deepEqual(res.state.appendedListings.map((l) => l.id), ['lst_fail']);
    assert.strictEqual(res.state.selectedListing, b);
  });

  test('6. Repeated deletion attempt is idempotent and returns identical state references', () => {
    const a = makeListing('lst_a');
    const b = makeListing('lst_b');
    const initial: ListingDeletionUiState<TestListing> = {
      listings: [a, b],
      appendedListings: [b],
      page1Docs: [a],
      selectedListing: b,
    };

    const afterFirst = applyDeletedListingToState(initial, 'lst_b');
    const afterSecond = applyDeletedListingToState(afterFirst, 'lst_b');
    const afterEmpty = applyDeletedListingToState(afterFirst, '   ');

    assert.strictEqual(afterSecond, afterFirst);
    assert.strictEqual(afterEmpty, afterFirst);
    assert.deepEqual(afterSecond.listings, [a]);
    assert.deepEqual(afterSecond.appendedListings, []);
    assert.equal(afterSecond.selectedListing, null);
  });

  test('7. Source guard: MarketHub.tsx updates states strictly AFTER await deleteDoc(listingDocRef)', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/MarketHub.tsx'),
      'utf8'
    );
    const deleteIdx = src.indexOf('await deleteDoc(listingDocRef);');
    assert.ok(deleteIdx > 0, 'await deleteDoc(listingDocRef) must exist in executeDeleteListing');

    const fnStart = src.lastIndexOf('const executeDeleteListing', deleteIdx);
    const catchIdx = src.indexOf('} catch (error) {', deleteIdx);
    assert.ok(fnStart > 0 && catchIdx > deleteIdx);

    const beforeDelete = src.slice(fnStart, deleteIdx);
    const afterDelete = src.slice(deleteIdx, catchIdx);

    // Must NOT optimistically remove before deleteDoc resolves
    assert.equal(beforeDelete.includes('setListings('), false);
    assert.equal(beforeDelete.includes('setSelectedListing('), false);
    assert.equal(beforeDelete.includes('appendedListingsRef.current ='), false);

    // Must remove from all display states after deleteDoc resolves
    assert.ok(afterDelete.includes('appendedListingsRef.current = removeListingById(appendedListingsRef.current, id);'));
    assert.ok(afterDelete.includes('page1DocsRef.current = removeListingById(page1DocsRef.current, id);'));
    assert.ok(afterDelete.includes('setListings((prev) => removeListingById(prev, id));'));
    assert.ok(afterDelete.includes('setSelectedListing((prev) => clearSelectedListingIfDeleted(prev, id));'));
  });
});
