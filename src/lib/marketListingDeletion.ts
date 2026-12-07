/**
 * PROTON MarketHub — B-2.1 Listing Deletion State Consistency Helpers
 *
 * Pure, referentially stable helpers used strictly AFTER Firestore `deleteDoc`
 * succeeds to prevent ghost listings in `listings`, `appendedListingsRef`,
 * `page1DocsRef`, and `selectedListing` (without optimistic mutation).
 */

export function removeListingById<T extends { id: string }>(
  items: T[],
  deletedId: string
): T[] {
  const cleanId = typeof deletedId === 'string' ? deletedId.trim() : '';
  if (!cleanId || !items.some((item) => item.id === cleanId)) {
    return items;
  }
  return items.filter((item) => item.id !== cleanId);
}

export function clearSelectedListingIfDeleted<T extends { id: string }>(
  selected: T | null,
  deletedId: string
): T | null {
  const cleanId = typeof deletedId === 'string' ? deletedId.trim() : '';
  if (!cleanId || !selected) return selected;
  return selected.id === cleanId ? null : selected;
}

export interface ListingDeletionUiState<T extends { id: string }> {
  listings: T[];
  appendedListings: T[];
  page1Docs: T[];
  selectedListing: T | null;
}

/**
 * Applies a confirmed deletion across all MarketHub listing display states.
 * Idempotent: repeating with an already-removed ID returns the same object reference.
 */
export function applyDeletedListingToState<T extends { id: string }>(
  state: ListingDeletionUiState<T>,
  deletedId: string
): ListingDeletionUiState<T> {
  const nextListings = removeListingById(state.listings, deletedId);
  const nextAppended = removeListingById(state.appendedListings, deletedId);
  const nextPage1 = removeListingById(state.page1Docs, deletedId);
  const nextSelected = clearSelectedListingIfDeleted(state.selectedListing, deletedId);

  if (
    nextListings === state.listings &&
    nextAppended === state.appendedListings &&
    nextPage1 === state.page1Docs &&
    nextSelected === state.selectedListing
  ) {
    return state;
  }

  return {
    listings: nextListings,
    appendedListings: nextAppended,
    page1Docs: nextPage1,
    selectedListing: nextSelected,
  };
}
