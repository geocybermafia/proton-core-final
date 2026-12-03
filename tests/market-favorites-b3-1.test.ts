import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FIRESTORE_IN_MAX_VALUES,
  chunkFavoriteIds,
  computeFavoritesBadgeCount,
  fetchFavoriteListingsByIds,
  isFavoriteListingAvailable,
  isFavoriteListingInactive,
  normalizeFavoriteIds,
} from '../src/lib/marketFavorites.js';
import { Listing } from '../src/types.js';

function makeListing(overrides: Partial<Listing> & { id: string }): Listing {
  return {
    title: `Listing ${overrides.id}`,
    description: `Description for ${overrides.id}`,
    price: 100,
    currency: 'USD',
    sellerId: 'seller-1',
    sellerName: 'Seller One',
    category: 'technics',
    location: 'Tbilisi, Georgia',
    country: 'GE',
    city: 'Tbilisi',
    createdAt: 1700000000000,
    status: 'active',
    ...overrides,
  };
}

function buildCatalog(count: number): Map<string, Listing> {
  const catalog = new Map<string, Listing>();
  for (let i = 1; i <= count; i++) {
    const id = `listing-${String(i).padStart(3, '0')}`;
    catalog.set(
      id,
      makeListing({
        id,
        title: `Item ${i}`,
        price: i * 10,
        createdAt: 1700000000000 + (count - i) * 1000,
      })
    );
  }
  return catalog;
}

function createMockChunkFetcher(catalog: Map<string, Listing>) {
  const chunkCalls: string[][] = [];
  const fetchChunk = async (chunkIds: string[]): Promise<Listing[]> => {
    assert.ok(
      chunkIds.length > 0 && chunkIds.length <= FIRESTORE_IN_MAX_VALUES,
      `Chunk size ${chunkIds.length} must respect Firestore limit <= ${FIRESTORE_IN_MAX_VALUES}`
    );
    chunkCalls.push([...chunkIds]);
    const results: Listing[] = [];
    for (const id of chunkIds) {
      const found = catalog.get(id);
      if (found) results.push(found);
    }
    return results;
  };
  return { fetchChunk, chunkCalls };
}

describe('PROTON MarketHub — B-3.1 Favorites System Correction', () => {
  it('1 & 2. retrieves favorites at positions 30, 55, and 250 directly regardless of 24/200 browse caps', async () => {
    const catalog = buildCatalog(260);
    const { fetchChunk, chunkCalls } = createMockChunkFetcher(catalog);

    // Positions 30, 55, and 250 are all outside the first 24 browse docs (and 250 is > 200)
    const savedIds = ['listing-030', 'listing-055', 'listing-250'];
    const result = await fetchFavoriteListingsByIds({
      favoriteIds: savedIds,
      fetchChunk,
    });

    assert.equal(chunkCalls.length, 1);
    assert.deepEqual(chunkCalls[0], savedIds);
    assert.deepEqual(
      result.listings.map((l) => l.id).sort(),
      ['listing-030', 'listing-055', 'listing-250']
    );
    assert.equal(result.activeBadgeCount, 3);
    assert.deepEqual(result.missingIds, []);
    assert.equal(result.hadErrors, false);
  });

  it('3. loads 35+ favorites cleanly across multiple Firestore documentId() chunks without duplicates', async () => {
    const catalog = buildCatalog(80);
    const { fetchChunk, chunkCalls } = createMockChunkFetcher(catalog);

    // 42 favorites + duplicate entries -> requires 2 chunks (30 + 12)
    const favoriteIds: string[] = [];
    for (let i = 1; i <= 42; i++) {
      favoriteIds.push(`listing-${String(i + 25).padStart(3, '0')}`);
    }
    favoriteIds.push('listing-030', 'listing-055'); // intentional duplicates

    const result = await fetchFavoriteListingsByIds({
      favoriteIds,
      fetchChunk,
    });

    assert.equal(chunkCalls.length, 2);
    assert.equal(chunkCalls[0].length, 30);
    assert.equal(chunkCalls[1].length, 12);
    assert.equal(result.chunksQueried, 2);
    assert.equal(result.listings.length, 42);
    assert.equal(new Set(result.listings.map((l) => l.id)).size, 42);
    assert.equal(result.activeBadgeCount, 42);
  });

  it('4 & 5. cold load with empty favorites performs zero Firestore queries; non-empty resolves directly', async () => {
    const catalog = buildCatalog(40);
    const { fetchChunk, chunkCalls } = createMockChunkFetcher(catalog);

    const emptyResult = await fetchFavoriteListingsByIds({
      favoriteIds: [],
      fetchChunk,
    });

    assert.equal(chunkCalls.length, 0);
    assert.equal(emptyResult.chunksQueried, 0);
    assert.deepEqual(emptyResult.listings, []);
    assert.equal(emptyResult.activeBadgeCount, 0);

    // Malformed / invalid IDs only -> also 0 Firestore reads
    const invalidOnly = await fetchFavoriteListingsByIds({
      favoriteIds: ['', '   ', 'bad/path/id'],
      fetchChunk,
    });
    assert.equal(chunkCalls.length, 0);
    assert.equal(invalidOnly.chunksQueried, 0);

    // Non-empty cold load resolves deep ID immediately without browse pagination
    const coldLoad = await fetchFavoriteListingsByIds({
      favoriteIds: ['listing-038'],
      fetchChunk,
    });
    assert.equal(chunkCalls.length, 1);
    assert.equal(coldLoad.listings.length, 1);
    assert.equal(coldLoad.listings[0].id, 'listing-038');
  });

  it('6. reconciles deleted/missing documents while never deleting IDs when a chunk fails', async () => {
    const catalog = buildCatalog(40);
    const { fetchChunk } = createMockChunkFetcher(catalog);

    const res = await fetchFavoriteListingsByIds({
      favoriteIds: ['listing-001', 'deleted-999', 'listing-035', 'missing-404'],
      fetchChunk,
    });

    assert.deepEqual(res.missingIds.sort(), ['deleted-999', 'missing-404']);
    assert.deepEqual(res.preservedFavoriteIds, ['listing-001', 'listing-035']);
    assert.equal(res.activeBadgeCount, 2);
    assert.equal(res.hadErrors, false);

    // Transient Firestore error on chunk 2 must preserve chunk 2 IDs safely
    const partialErrorFetch = async (chunkIds: string[]): Promise<Listing[]> => {
      if (chunkIds.includes('listing-035')) {
        throw new Error('Transient Firestore network error');
      }
      return chunkIds.map((id) => catalog.get(id)).filter(Boolean) as Listing[];
    };

    const errIds = Array.from({ length: 35 }, (_, idx) =>
      `listing-${String(idx + 1).padStart(3, '0')}`
    );
    const errRes = await fetchFavoriteListingsByIds({
      favoriteIds: errIds,
      fetchChunk: partialErrorFetch,
    });

    assert.equal(errRes.hadErrors, true);
    assert.equal(errRes.missingIds.length, 0);
    assert.equal(errRes.preservedFavoriteIds.length, 35);
  });

  it('7. preserves sold & inactive favorite IDs in saved list while excluding them from active badge & browse visibility', async () => {
    const catalog = new Map<string, Listing>([
      ['active-1', makeListing({ id: 'active-1', status: 'active' })],
      ['reserved-1', makeListing({ id: 'reserved-1', status: 'reserved' })],
      ['sold-status', makeListing({ id: 'sold-status', status: 'sold' })],
      ['sold-flag', makeListing({ id: 'sold-flag', status: 'active', isSold: true })],
      ['inactive-1', makeListing({ id: 'inactive-1', status: 'inactive' })],
      ['draft-1', makeListing({ id: 'draft-1', status: 'draft' })],
    ]);
    const { fetchChunk } = createMockChunkFetcher(catalog);

    const res = await fetchFavoriteListingsByIds({
      favoriteIds: [
        'active-1',
        'reserved-1',
        'sold-status',
        'sold-flag',
        'inactive-1',
        'draft-1',
        'deleted-doc',
      ],
      fetchChunk,
    });

    // Only deleted-doc is reconciled out; sold & inactive IDs are preserved
    assert.deepEqual(res.missingIds, ['deleted-doc']);
    assert.deepEqual(res.preservedFavoriteIds, [
      'active-1',
      'reserved-1',
      'sold-status',
      'sold-flag',
      'inactive-1',
      'draft-1',
    ]);

    // Badge counts only active/available favorites (active-1 and reserved-1)
    assert.equal(res.activeBadgeCount, 2);

    assert.equal(isFavoriteListingAvailable(catalog.get('active-1')), true);
    assert.equal(isFavoriteListingAvailable(catalog.get('reserved-1')), true);
    assert.equal(isFavoriteListingAvailable(catalog.get('sold-status')), false);
    assert.equal(isFavoriteListingAvailable(catalog.get('sold-flag')), false);
    assert.equal(isFavoriteListingInactive(catalog.get('inactive-1')), true);
    assert.equal(isFavoriteListingAvailable(catalog.get('inactive-1')), false);
    assert.equal(isFavoriteListingAvailable(catalog.get('draft-1')), false);

    // computeFavoritesBadgeCount stays exact reactively
    const badgeCount = computeFavoritesBadgeCount({
      favoriteIds: res.preservedFavoriteIds,
      resolvedDocsById: res.docsById,
      missingIds: new Set(res.missingIds),
      hasCompletedResolution: true,
    });
    assert.equal(badgeCount, 2);
  });

  it('8, 9 & 10. normalizeFavoriteIds and chunkFavoriteIds prevent duplicates and enforce Firestore limits', () => {
    const raw = ['a', 'b', 'a', '', null, 123, 'bad/id', ' c ', 'c'];
    assert.deepEqual(normalizeFavoriteIds(raw), ['a', 'b', 'c']);

    const forty = Array.from({ length: 40 }, (_, i) => `id-${i}`);
    const chunks = chunkFavoriteIds(forty);
    assert.deepEqual(
      chunks.map((c) => c.length),
      [30, 10]
    );
  });

  it('11. rapid concurrent async favorite requests keep newest ordering and discard stale responses', async () => {
    const slowFirst = new Promise<Listing[]>((resolve) =>
      setTimeout(() => resolve([makeListing({ id: 'stale-item', createdAt: 1 })]), 40)
    );
    const fastSecond = Promise.resolve([makeListing({ id: 'fresh-item', createdAt: 2 })]);

    let seq = 0;
    let appliedIds: string[] = [];

    const runRequest = async (loader: () => Promise<Listing[]>) => {
      const mySeq = ++seq;
      const res = await fetchFavoriteListingsByIds({
        favoriteIds: ['req'],
        fetchChunk: loader,
      });
      if (mySeq !== seq) return; // stale guard matches MarketHub listingQuerySeqRef
      appliedIds = res.listings.map((l) => l.id);
    };

    const p1 = runRequest(() => slowFirst);
    const p2 = runRequest(() => fastSecond);
    await Promise.all([p1, p2]);

    assert.deepEqual(appliedIds, ['fresh-item']);
  });

  it('12. MarketHub.tsx wires dedicated documentId() Favorites branch, badge count, race guards, and leaves B-1/B-2/B-3.2/B-3.3 intact', () => {
    const marketHubPath = path.resolve(process.cwd(), 'src/components/MarketHub.tsx');
    const src = fs.readFileSync(marketHubPath, 'utf8');

    // Dedicated Favorites retrieval & documentId() chunking
    assert.match(src, /\bdocumentId\b/);
    assert.match(src, /where\(documentId\(\),\s*'in',\s*chunkIds\)/);
    assert.match(src, /fetchFavoriteListingsByIds/);
    assert.match(src, /isFavoritesBrowseMode\s*=\s*viewMode\s*===\s*'browse'\s*&&\s*showOnlyFavorites/);

    // Favorites badge uses computed active count rather than raw favorites.length
    assert.match(src, /favoritesBadgeCount/);
    assert.match(src, /data-testid="header-favorites-count-badge"/);
    assert.doesNotMatch(src, /\{favorites\.length > 0 &&/);

    // Race protection & dataset separation
    assert.match(src, /listingQuerySeqRef/);
    assert.match(src, /activeFavoritesSessionRef/);

    // Confirm B-3.2 filtered limit(200) and B-3.3 Load More guard (viewMode === 'browse') were NOT altered prematurely
    assert.match(src, /limit\(200\)/);
    assert.match(src, /viewMode === 'browse' && displayedListings\.length > 0/);
  });
});
