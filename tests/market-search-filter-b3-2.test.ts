import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FILTER_BUDGET_PAUSED_NOTICE_EN,
  FILTER_BUDGET_PAUSED_NOTICE_KA,
  FILTERED_SEARCH_PAGE_SIZE,
  MAX_DOCS_SCANNED_PER_ACTION,
  PREFIX_SEARCH_TOTAL_READ_CAP,
  SCAN_BATCH_SIZE,
  buildTitlePrefixVariants,
  computeBoundedPrefixQueryLimit,
  createInitialFilteredScanState,
  matchesBrowseFilterCriteria,
  scanFilteredListingsAction,
  type CursorBatchFetchParams,
  type CursorBatchFetchResult,
} from '../src/lib/marketFilteredSearch.js';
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
    country: 'GEO',
    city: 'Tbilisi',
    createdAt: 1700000000000,
    status: 'active',
    listingType: 'product',
    ...overrides,
  };
}

interface MockSnap {
  index: number;
  id: string;
}

function createOrderedCatalogBatchFetcher(catalog: Listing[]) {
  const calls: Array<{ afterIndex: number | null; limitCount: number }> = [];
  const fetchBatch = async ({
    cursor,
    limitCount,
  }: CursorBatchFetchParams<MockSnap>): Promise<CursorBatchFetchResult<MockSnap>> => {
    const startIdx = cursor ? cursor.index + 1 : 0;
    calls.push({ afterIndex: cursor ? cursor.index : null, limitCount });
    const slice = catalog.slice(startIdx, startIdx + limitCount);
    const docs = slice.map((listing, offset) => ({
      listing,
      snapshot: { index: startIdx + offset, id: listing.id },
    }));
    const lastSnapshot = docs.length > 0 ? docs[docs.length - 1].snapshot : null;
    return {
      docs,
      rawCount: slice.length,
      lastSnapshot,
    };
  };
  return { fetchBatch, calls };
}

describe('PROTON MarketHub — B-3.2 Search & Secondary Filters Cursor Pagination', () => {
  it('1. exposes exact B-3.2 pagination and budget constants', () => {
    assert.equal(FILTERED_SEARCH_PAGE_SIZE, 24);
    assert.equal(SCAN_BATCH_SIZE, 60);
    assert.equal(MAX_DOCS_SCANNED_PER_ACTION, 300);
    assert.equal(PREFIX_SEARCH_TOTAL_READ_CAP, 120);
  });

  it('2. builds unique title prefix variants without empties', () => {
    assert.deepEqual(buildTitlePrefixVariants('   '), []);
    assert.deepEqual(
      buildTitlePrefixVariants('  macBook '),
      ['macBook', 'macbook', 'MacBook', 'MACBOOK']
    );
    assert.deepEqual(buildTitlePrefixVariants('ტელეფონი'), [
      'ტელეფონი',
      'Ტელეფონი',
      'ᲢᲔᲚᲔᲤᲝᲜᲘ',
    ]);
  });

  it('3. computes bounded prefix limits so total worst-case prefix reads <= cap (< 300)', () => {
    for (let queryCount = 1; queryCount <= 12; queryCount++) {
      const perQuery = computeBoundedPrefixQueryLimit(queryCount);
      assert.ok(perQuery >= 1);
      assert.ok(
        perQuery * queryCount <= PREFIX_SEARCH_TOTAL_READ_CAP,
        `queryCount=${queryCount}, perQuery=${perQuery} exceeds cap ${PREFIX_SEARCH_TOTAL_READ_CAP}`
      );
      assert.ok(perQuery * queryCount < MAX_DOCS_SCANNED_PER_ACTION);
    }
  });

  it('4. filters inactive/demo/sold docs, type, category, country, city, FX price, and bilingual search accurately', () => {
    const baseCriteria = {
      search: '',
      activeCategory: 'all',
      activeCountry: 'GLOBAL',
      activeCity: '',
      activeListingType: 'all' as const,
      parsedMinPrice: null,
      parsedMaxPrice: null,
      displayCurrency: 'USD',
    };

    assert.equal(
      matchesBrowseFilterCriteria(makeListing({ id: 'l-demo', isDemo: true } as any), baseCriteria),
      false
    );
    assert.equal(
      matchesBrowseFilterCriteria(makeListing({ id: 'l-sold', status: 'sold' }), baseCriteria),
      false
    );
    assert.equal(
      matchesBrowseFilterCriteria(makeListing({ id: 'l-del', status: 'deleted' as any }), baseCriteria),
      false
    );
    assert.equal(
      matchesBrowseFilterCriteria(makeListing({ id: 'l-act' }), baseCriteria),
      true
    );

    // FX price conversion: 270 GEL == 100 USD
    const gelItem = makeListing({ id: 'l-gel', price: 270, currency: 'GEL' });
    assert.equal(
      matchesBrowseFilterCriteria(gelItem, {
        ...baseCriteria,
        parsedMinPrice: 95,
        parsedMaxPrice: 105,
        displayCurrency: 'USD',
      }),
      true
    );
    assert.equal(
      matchesBrowseFilterCriteria(gelItem, {
        ...baseCriteria,
        parsedMinPrice: 120,
        parsedMaxPrice: null,
        displayCurrency: 'USD',
      }),
      false
    );

    // Bilingual + attribute search + city substring + category + country + type
    const geoLaptop = makeListing({
      id: 'l-geo',
      title: 'Workstation',
      titleGe: 'სამუშაო სადგური',
      city: 'Batumi',
      country: 'GEO',
      category: 'technics',
      listingType: 'product',
      attributes: { gpu: 'RTX 4090', featured: true },
    });
    assert.equal(
      matchesBrowseFilterCriteria(geoLaptop, {
        ...baseCriteria,
        search: 'rtx 4090',
        activeCategory: 'technics',
        activeCountry: 'GEO',
        activeCity: 'batu',
        activeListingType: 'product',
      }),
      true
    );
    assert.equal(
      matchesBrowseFilterCriteria(geoLaptop, {
        ...baseCriteria,
        search: 'true', // boolean attribute ignored
      }),
      false
    );
  });

  it('5. discovers matching listings past the 200th catalog document (old limit(200) bypass)', async () => {
    // 260 docs total; matches exist only at indices 215..244 (30 matches, all beyond index 200)
    const catalog: Listing[] = Array.from({ length: 260 }, (_, idx) =>
      makeListing({
        id: `doc-${idx}`,
        city: idx >= 215 && idx <= 244 ? 'Batumi' : 'Tbilisi',
        createdAt: 1700000000000 - idx * 1000,
      })
    );

    const { fetchBatch, calls } = createOrderedCatalogBatchFetcher(catalog);
    const result = await scanFilteredListingsAction({
      state: createInitialFilteredScanState<MockSnap>(),
      targetNewMatches: FILTERED_SEARCH_PAGE_SIZE,
      fetchBatch,
      matchesListing: (l) => l.city === 'Batumi',
    });

    assert.equal(result.hadError, false);
    assert.equal(result.abortedAsStale, false);
    assert.equal(result.matchedCount, 25);
    assert.equal(result.items.length, 25);
    assert.equal(result.items[0].id, 'doc-215');
    assert.equal(result.items[24].id, 'doc-239');
    // Batches: 60 + 60 + 60 + 60 = 240 docs read -> processes all docs in batch 4 (doc-215..doc-239)
    assert.equal(calls.length, 4);
    assert.equal(result.totalDocsScanned, 240);
    assert.equal(result.nextState.cursor?.id, 'doc-239');
    assert.equal(result.nextState.exhausted, false);
    assert.equal(result.nextState.budgetPaused, false);
  });

  it('6. deduplicates prefix hits and cursor hits without double-counting matchedCount', async () => {
    const catalog: Listing[] = [
      makeListing({ id: 'p-1', title: 'Solar Inverter' }),
      makeListing({ id: 'p-2', title: 'Wind Turbine' }),
      makeListing({ id: 'p-3', title: 'Solar Battery' }),
      makeListing({ id: 'p-4', title: 'Solar Controller' }),
    ];
    const { fetchBatch } = createOrderedCatalogBatchFetcher(catalog);

    const result = await scanFilteredListingsAction({
      state: createInitialFilteredScanState<MockSnap>(),
      targetNewMatches: 24,
      runPrefixSearch: async () => ({
        docs: [catalog[0], catalog[2]], // p-1, p-3 already returned by prefix
        rawCount: 2,
      }),
      fetchBatch,
      matchesListing: (l) => l.title.toLowerCase().includes('solar'),
    });

    assert.deepEqual(
      result.items.map((i) => i.id),
      ['p-1', 'p-3', 'p-4']
    );
    assert.equal(result.matchedCount, 3);
    assert.equal(result.prefixDocsRead, 2);
    assert.equal(result.cursorDocsScanned, 4);
    assert.equal(result.totalDocsScanned, 6);
    assert.equal(result.nextState.exhausted, true);
  });

  it('7. enforces strict 300-doc total per-action budget INCLUDING prefix query reads', async () => {
    // 500 non-matching docs in cursor catalog, plus prefix search read 120 raw docs (1 match)
    const catalog: Listing[] = Array.from({ length: 500 }, (_, idx) =>
      makeListing({ id: `cat-${idx}`, title: 'Other', description: 'Unrelated' })
    );
    const { fetchBatch, calls } = createOrderedCatalogBatchFetcher(catalog);

    const result = await scanFilteredListingsAction({
      state: createInitialFilteredScanState<MockSnap>(),
      targetNewMatches: 24,
      runPrefixSearch: async () => ({
        docs: [makeListing({ id: 'prefix-match', title: 'CNC Router' })],
        rawCount: 120,
      }),
      fetchBatch,
      matchesListing: (l) => l.title.includes('CNC'),
    });

    // Remaining cursor budget MUST be 300 - 120 = 180 (exactly 3 batches of 60)
    assert.equal(result.prefixDocsRead, 120);
    assert.equal(result.cursorDocsScanned, 180);
    assert.equal(result.totalDocsScanned, 300);
    assert.equal(calls.length, 3);
    assert.equal(result.nextState.budgetPaused, true);
    assert.equal(result.nextState.exhausted, false);
    assert.equal(result.nextState.cursor?.id, 'cat-179');
  });

  it('8. clamps final cursor batch limit when remaining budget is smaller than SCAN_BATCH_SIZE (60)', async () => {
    const catalog: Listing[] = Array.from({ length: 400 }, (_, idx) =>
      makeListing({ id: `row-${idx}`, title: 'Noise' })
    );
    const { fetchBatch, calls } = createOrderedCatalogBatchFetcher(catalog);

    const result = await scanFilteredListingsAction({
      state: createInitialFilteredScanState<MockSnap>(),
      targetNewMatches: 24,
      runPrefixSearch: async () => ({
        docs: [],
        rawCount: 20, // remaining = 280 -> batches: 60, 60, 60, 60, 40
      }),
      fetchBatch,
      matchesListing: (l) => l.title === 'Target',
    });

    assert.deepEqual(
      calls.map((c) => c.limitCount),
      [60, 60, 60, 60, 40]
    );
    assert.equal(result.totalDocsScanned, 300);
    assert.equal(result.nextState.budgetPaused, true);
    assert.equal(result.nextState.exhausted, false);
    assert.equal(result.nextState.cursor?.id, 'row-279');
  });

  it('9. pauses at 300 docs with !exhausted & resumes via Load More to discover docs beyond 300', async () => {
    // 340 docs total; sparse matches at 10, 50, then 305..320
    const catalog: Listing[] = Array.from({ length: 340 }, (_, idx) =>
      makeListing({
        id: `item-${idx}`,
        city: idx === 10 || idx === 50 || (idx >= 305 && idx <= 320) ? 'Kutaisi' : 'Rustavi',
      })
    );
    const { fetchBatch } = createOrderedCatalogBatchFetcher(catalog);

    // Action 1: scans 300 docs, finds 2 matches, hits budget ceiling while catalog still has docs
    const page1 = await scanFilteredListingsAction({
      state: createInitialFilteredScanState<MockSnap>(),
      targetNewMatches: 24,
      fetchBatch,
      matchesListing: (l) => l.city === 'Kutaisi',
    });

    assert.deepEqual(page1.items.map((i) => i.id), ['item-10', 'item-50']);
    assert.equal(page1.totalDocsScanned, 300);
    assert.equal(page1.nextState.budgetPaused, true);
    assert.equal(page1.nextState.exhausted, false);
    assert.equal(page1.nextState.cursor?.id, 'item-299');

    // Action 2 (Load More): resumes strictly from item-299 -> reads remaining 40 docs (< 60) -> exhausted
    const page2 = await scanFilteredListingsAction({
      state: page1.nextState,
      targetNewMatches: 24,
      fetchBatch,
      matchesListing: (l) => l.city === 'Kutaisi',
    });

    assert.equal(page2.items.length, 16);
    assert.equal(page2.items[0].id, 'item-305');
    assert.equal(page2.items[15].id, 'item-320');
    assert.equal(page2.totalDocsScanned, 40);
    assert.equal(page2.nextState.exhausted, true);
    assert.equal(page2.nextState.budgetPaused, false);
  });

  it('10. distinguishes 0 matches in first 300 docs (!exhausted, budgetPaused) from true empty catalog', async () => {
    const catalog: Listing[] = Array.from({ length: 350 }, (_, idx) =>
      makeListing({
        id: `d-${idx}`,
        city: idx === 315 ? 'Telavi' : 'Tbilisi',
      })
    );
    const { fetchBatch } = createOrderedCatalogBatchFetcher(catalog);

    const firstTry = await scanFilteredListingsAction({
      state: createInitialFilteredScanState<MockSnap>(),
      targetNewMatches: 24,
      fetchBatch,
      matchesListing: (l) => l.city === 'Telavi',
    });

    assert.equal(firstTry.items.length, 0);
    assert.equal(firstTry.totalDocsScanned, 300);
    assert.equal(firstTry.nextState.budgetPaused, true);
    assert.equal(firstTry.nextState.exhausted, false);

    // Load More finds item at index 315
    const secondTry = await scanFilteredListingsAction({
      state: firstTry.nextState,
      targetNewMatches: 24,
      fetchBatch,
      matchesListing: (l) => l.city === 'Telavi',
    });

    assert.deepEqual(secondTry.items.map((i) => i.id), ['d-315']);
    assert.equal(secondTry.nextState.exhausted, true);
    assert.equal(secondTry.nextState.budgetPaused, false);
  });

  it('11. advances cursor to LAST RAW SNAPSHOT read, never to the last matched document', async () => {
    // 60 docs in batch 1: only index 3 matches; indices 4..59 do not match.
    // Batch 2 has match at index 62.
    const catalog: Listing[] = Array.from({ length: 80 }, (_, idx) =>
      makeListing({
        id: `raw-${idx}`,
        city: idx === 3 || idx === 62 ? 'Zugdidi' : 'Other',
      })
    );
    const { fetchBatch, calls } = createOrderedCatalogBatchFetcher(catalog);

    const first = await scanFilteredListingsAction({
      state: createInitialFilteredScanState<MockSnap>(),
      targetNewMatches: 1, // stops after batch 1 because match #1 found
      fetchBatch,
      matchesListing: (l) => l.city === 'Zugdidi',
    });

    assert.equal(first.items.length, 1);
    assert.equal(first.nextState.cursor?.id, 'raw-59'); // last RAW snapshot of batch 1, NOT raw-3!

    const second = await scanFilteredListingsAction({
      state: first.nextState,
      targetNewMatches: 1,
      fetchBatch,
      matchesListing: (l) => l.city === 'Zugdidi',
    });

    assert.equal(calls[1].afterIndex, 59); // started right after raw-59, never re-reading raw-4..59
    assert.deepEqual(second.items.map((i) => i.id), ['raw-62']);
  });

  it('12. stops scanning immediately when targetNewMatches is met without pausing budget', async () => {
    const catalog: Listing[] = Array.from({ length: 200 }, (_, idx) =>
      makeListing({ id: `match-${idx}`, category: 'phones' })
    );
    const { fetchBatch, calls } = createOrderedCatalogBatchFetcher(catalog);

    const res = await scanFilteredListingsAction({
      state: createInitialFilteredScanState<MockSnap>(),
      targetNewMatches: 24,
      fetchBatch,
      matchesListing: (l) => l.category === 'phones',
    });

    assert.equal(calls.length, 1);
    assert.equal(res.totalDocsScanned, 60);
    assert.equal(res.items.length, 60);
    assert.equal(res.nextState.budgetPaused, false);
    assert.equal(res.nextState.exhausted, false);
  });

  it('13. preserves previous valid cursor when trailing batch is empty', async () => {
    const catalog: Listing[] = Array.from({ length: 60 }, (_, idx) =>
      makeListing({ id: `exact-${idx}`, city: idx === 0 ? 'Gori' : 'Poti' })
    );
    const { fetchBatch } = createOrderedCatalogBatchFetcher(catalog);

    const res = await scanFilteredListingsAction({
      state: createInitialFilteredScanState<MockSnap>(),
      targetNewMatches: 24,
      fetchBatch,
      matchesListing: (l) => l.city === 'Gori',
    });

    // Batch 1 returned 60 (== limitCount), Batch 2 returned 0 (< 60 -> exhausted)
    assert.equal(res.nextState.exhausted, true);
    assert.equal(res.nextState.budgetPaused, false);
    assert.equal(res.nextState.cursor?.id, 'exact-59');
  });

  it('14. cancels cleanly when isStale flips mid-scan without overwriting caller state', async () => {
    const catalog: Listing[] = Array.from({ length: 180 }, (_, idx) =>
      makeListing({ id: `stale-${idx}`, city: 'Other' })
    );
    let batchCount = 0;
    let stale = false;
    const { fetchBatch } = createOrderedCatalogBatchFetcher(catalog);
    const initialState = createInitialFilteredScanState<MockSnap>();

    const res = await scanFilteredListingsAction({
      state: initialState,
      targetNewMatches: 24,
      fetchBatch: async (params) => {
        batchCount += 1;
        const out = await fetchBatch(params);
        if (batchCount === 1) {
          stale = true; // Simulate filter change while batch 1 was in-flight
        }
        return out;
      },
      matchesListing: (l) => l.city === 'Batumi',
      isStale: () => stale,
    });

    assert.equal(batchCount, 1);
    assert.equal(res.abortedAsStale, true);
    assert.equal(res.nextState.cursor, null);
    assert.equal(res.nextState.exhausted, false);
  });

  it('15. surfaces batch query failure explicitly without marking exhausted or silently falling back', async () => {
    const catalog: Listing[] = Array.from({ length: 120 }, (_, idx) =>
      makeListing({ id: `err-${idx}`, city: idx === 5 ? 'Batumi' : 'Other' })
    );
    let batchCount = 0;
    const { fetchBatch } = createOrderedCatalogBatchFetcher(catalog);

    const res = await scanFilteredListingsAction({
      state: createInitialFilteredScanState<MockSnap>(),
      targetNewMatches: 24,
      fetchBatch: async (params) => {
        batchCount += 1;
        if (batchCount === 2) {
          throw new Error('Missing Firestore composite index');
        }
        return fetchBatch(params);
      },
      matchesListing: (l) => l.city === 'Batumi',
    });

    assert.equal(res.hadError, true);
    assert.equal(res.nextState.exhausted, false);
    assert.equal(res.nextState.cursor?.id, 'err-59');
    assert.deepEqual(res.items.map((i) => i.id), ['err-5']);
  });

  it('16. verifies MarketHub.tsx wires B-3.2 cursor pagination, Georgian budget notice, and category-only Load More', () => {
    const marketHubSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/MarketHub.tsx'),
      'utf8'
    );

    assert.ok(marketHubSrc.includes('scanFilteredListingsAction'));
    assert.ok(marketHubSrc.includes('filterCursorDocRef'));
    assert.ok(marketHubSrc.includes('filterExhaustedRef'));
    assert.ok(marketHubSrc.includes('filterScanBudgetPausedRef'));
    assert.ok(marketHubSrc.includes('filterSeenIdsRef'));
    assert.ok(marketHubSrc.includes("where('category', '==', activeCategory)"));
    assert.ok(marketHubSrc.includes("where('country', '==', activeCountry)"));
    assert.ok(marketHubSrc.includes("orderBy('createdAt', 'desc')"));
    assert.ok(marketHubSrc.includes('FILTER_BUDGET_PAUSED_NOTICE_KA'));
    assert.equal(
      FILTER_BUDGET_PAUSED_NOTICE_KA,
      'შემოწმებულია ბოლო 300 განცხადება. დააჭირე Load More-ს ძიების გასაგრძელებლად.'
    );
    assert.ok(FILTER_BUDGET_PAUSED_NOTICE_EN.includes('300'));
    assert.ok(marketHubSrc.includes('filter-scan-budget-notice'));
    assert.ok(marketHubSrc.includes('filter-scan-budget-empty-notice'));
  });

  it('17. verifies B-3.1 Favorites, B-2 deep-linking, B-1 shipment tracking, and B-3.3 my-listings are preserved', () => {
    const marketHubSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/MarketHub.tsx'),
      'utf8'
    );
    const favoritesSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/marketFavorites.ts'),
      'utf8'
    );
    const indexesSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'firestore.indexes.json'),
      'utf8'
    );

    // B-3.1 preserved
    assert.ok(marketHubSrc.includes('fetchFavoriteListingsByIds'));
    assert.ok(marketHubSrc.includes('activeFavoritesSessionRef'));
    assert.ok(favoritesSrc.includes('FIRESTORE_IN_MAX_VALUES = 30'));

    // B-2 preserved
    assert.ok(marketHubSrc.includes("params.get('listingId')"));
    assert.ok(marketHubSrc.includes('popstate'));

    // B-1 preserved
    assert.ok(marketHubSrc.includes('setExpandedOrderId(order.id);'));

    // B-3.3 preserved: my-listings remains outside B-3.2 browse cursor scanner & UI Load More remains browse-only
    assert.ok(marketHubSrc.includes("qScoped = query(coll, where('sellerId', '==', user.uid), limit(200))"));
    assert.ok(marketHubSrc.includes("!loading && !isSearchingBackend && viewMode === 'browse' && displayedListings.length > 0"));

    // firestore.indexes.json contains required listings indexes
    const parsedIndexes = JSON.parse(indexesSrc);
    const listingIndexes = parsedIndexes.indexes.filter(
      (idx: any) => idx.collectionGroup === 'listings'
    );
    assert.equal(listingIndexes.length, 4);
  });
});
