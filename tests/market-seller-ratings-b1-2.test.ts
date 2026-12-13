import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  SELLER_RATINGS_IN_CHUNK_SIZE,
  SELLER_REVIEWS_CHUNK_READ_LIMIT,
  aggregateSellerRatings,
  aggregateSellerRatingsFromBuckets,
  chunkSellerIds,
  createSellerReviewsBatchLoader,
  extractUniqueSellerIds,
  normalizeValidSellerRatingValue,
  sortSellerReviewsByCreatedAtDesc,
  type SellerReviewRecord,
} from '../src/lib/marketSellerRatings';
import { MarketListingCard } from '../src/components/market-hub/MarketListingCard';
import { VendorReviewsModal } from '../src/components/market-hub/VendorReviewsModal';
import type { Listing } from '../src/types';

describe('PROTON MarketHub — B-1.2 Seller Ratings Aggregation & Batch Loader', () => {
  test('1. Groups reviews accurately across multiple sellers, including beyond 20 global reviews', () => {
    const reviews: SellerReviewRecord[] = [];
    // 25 reviews for seller_a (would have pushed seller_b and seller_c completely out of old limit(20))
    for (let i = 0; i < 25; i++) {
      reviews.push({ id: `rev_a_${i}`, sellerId: 'seller_a', rating: 5 });
    }
    reviews.push({ id: 'rev_b_1', sellerId: 'seller_b', rating: 4 });
    reviews.push({ id: 'rev_b_2', sellerId: 'seller_b', rating: 2 });
    reviews.push({ id: 'rev_c_1', sellerId: 'seller_c', rating: 3 });

    const ratings = aggregateSellerRatings(reviews);
    assert.deepEqual(ratings.seller_a, { avg: 5, count: 25 });
    assert.deepEqual(ratings.seller_b, { avg: 3, count: 2 });
    assert.deepEqual(ratings.seller_c, { avg: 3, count: 1 });
    assert.equal(ratings.seller_none, undefined);
  });

  test('2. Calculates exact average score for multiple reviews of a single seller', () => {
    const ratings = aggregateSellerRatings([
      { id: 'r1', sellerId: 's1', rating: 5 },
      { id: 'r2', sellerId: 's1', rating: 4 },
      { id: 'r3', sellerId: 's1', rating: 5 },
      { id: 'r4', sellerId: 's1', rating: 4 },
      { id: 'r5', sellerId: 's1', rating: 3 },
    ]);
    assert.equal(ratings.s1.count, 5);
    assert.equal(ratings.s1.avg, 4.2);
  });

  test('3. Counts reviews accurately and deduplicates duplicate review IDs', () => {
    const ratings = aggregateSellerRatings([
      { id: 'rev_100', sellerId: 's1', rating: 5 },
      { id: 'rev_100', sellerId: 's1', rating: 5 },
      { id: 'rev_101', sellerId: 's1', rating: 3 },
    ]);
    assert.deepEqual(ratings.s1, { avg: 4, count: 2 });
  });

  test('4. Omits sellers with no reviews (no synthetic rating entry)', () => {
    const ratings = aggregateSellerRatingsFromBuckets({
      seller_empty: [],
      seller_with_review: [{ id: 'r1', sellerId: 'seller_with_review', rating: 4 }],
    });
    assert.equal('seller_empty' in ratings, false);
    assert.deepEqual(ratings.seller_with_review, { avg: 4, count: 1 });
  });

  test('5. Ignores invalid/out-of-range ratings instead of fabricating default 5 stars', () => {
    for (const bad of [undefined, null, '5', '', true, Number.NaN, Infinity, -Infinity, 0, -1, 0.99, 5.01, 6]) {
      assert.equal(normalizeValidSellerRatingValue(bad), null);
    }

    const ratings = aggregateSellerRatings([
      { id: 'bad1', sellerId: 's1', rating: undefined },
      { id: 'bad2', sellerId: 's1', rating: '5' },
      { id: 'bad3', sellerId: 's1', rating: Number.NaN },
      { id: 'bad4', sellerId: 's1', rating: 0 },
      { id: 'bad5', sellerId: 's1', rating: 6 },
      { id: 'good1', sellerId: 's1', rating: 4 },
      { id: 'onlybad', sellerId: 's2', rating: null },
    ]);
    assert.deepEqual(ratings.s1, { avg: 4, count: 1 });
    assert.equal(ratings.s2, undefined);
  });

  test('6. Enforces strict seller isolation across buckets and rejects cross-seller contamination', () => {
    const ratings = aggregateSellerRatingsFromBuckets({
      seller_alpha: [
        { id: 'r1', sellerId: 'seller_alpha', rating: 5 },
        // Misplaced review belonging to seller_beta must NOT bleed into seller_alpha
        { id: 'r2', sellerId: 'seller_beta', rating: 1 },
      ],
      seller_beta: [{ id: 'r3', sellerId: 'seller_beta', rating: 4 }],
    });
    assert.deepEqual(ratings.seller_alpha, { avg: 5, count: 1 });
    assert.deepEqual(ratings.seller_beta, { avg: 4, count: 1 });
  });

  test('7. MarketListingCard renders aggregated sellerRating accurately and omits when absent', () => {
    const ratings = aggregateSellerRatings([
      { id: 'r1', sellerId: 'seller_rated', rating: 5 },
      { id: 'r2', sellerId: 'seller_rated', rating: 4 },
      { id: 'r3', sellerId: 'seller_rated', rating: 5 },
    ]);

    const theme = {
      card: '',
      input: '',
      accent: '',
      accentBg: '',
      border: '',
      muted: '',
      text: '',
      subtext: '',
      tagMuted: '',
      cardAlt: '',
      badgeBg: '',
      bgHover: '',
      overlay: '',
    };
    const makeListing = (sellerId: string): Listing => ({
      id: `lst_${sellerId}`,
      title: 'Web App Audit',
      description: 'Detailed audit',
      price: 200,
      currency: 'USD',
      sellerId,
      sellerName: 'Vendor',
      category: 'development',
      listingType: 'service',
      country: 'GEO',
      city: 'Tbilisi',
      location: 'Tbilisi',
      image: 'https://example.com/a.png',
      images: ['https://example.com/a.png'],
      status: 'active',
      createdAt: Date.now(),
    });

    const commonProps = {
      idx: 0,
      user: null,
      language: 'ka',
      t: { market: { price: 'ფასი', edit_listing: 'რედაქტირება', categories: {} } },
      currentTheme: theme,
      priceMap: new Map<string, number>(),
      convertPrice: (p: number) => p,
      displayCurrency: 'USD',
      isFavorite: false,
      toggleFavorite: () => {},
      onSelectListing: () => {},
      onSelectVendor: () => {},
      onStartEdit: () => {},
      onDeleteListing: () => {},
    };

    const htmlRated = renderToStaticMarkup(
      React.createElement(MarketListingCard, {
        ...commonProps,
        listing: makeListing('seller_rated'),
        sellerRating: ratings.seller_rated,
      })
    );
    assert.ok(htmlRated.includes('data-testid="card-seller-rating"'));
    assert.ok(htmlRated.includes('4.7'));
    assert.ok(htmlRated.includes('(3)'));

    const htmlUnrated = renderToStaticMarkup(
      React.createElement(MarketListingCard, {
        ...commonProps,
        listing: makeListing('seller_unrated'),
        sellerRating: ratings.seller_unrated,
      })
    );
    assert.equal(htmlUnrated.includes('data-testid="card-seller-rating"'), false);
    assert.equal(htmlUnrated.includes('ახალი'), false);
  });

  test('8. Batch loader minimizes Firestore queries: deduplicates listings, caches resolved IDs, dedupes in-flight, chunks >30, and retries failed chunks', async () => {
    const executedChunks: Array<{ ids: string[]; limit: number }> = [];
    const loader = createSellerReviewsBatchLoader(async (chunkIds, limitCount) => {
      executedChunks.push({ ids: chunkIds, limit: limitCount });
      return [
        { id: 'r1', sellerId: 'seller_1', rating: 5 },
        { id: 'r2', sellerId: 'seller_1', rating: 4 },
        // Unrequested seller returned unexpectedly must be ignored
        { id: 'r_rogue', sellerId: 'seller_rogue', rating: 1 },
      ];
    });

    // 24 listings belonging to only 4 unique sellers (+ invalid/guest IDs ignored)
    const listingSellerIds = [
      ...Array(8).fill('seller_1'),
      ...Array(6).fill('seller_2'),
      ...Array(5).fill('seller_3'),
      ...Array(5).fill('seller_4'),
      'guest-seller',
      '',
      'bad/id',
    ];
    const first = await loader.fetchMissing(listingSellerIds);
    assert.equal(first.queriesExecuted, 1, '24 listings from 4 sellers must execute exactly 1 query');
    assert.deepEqual(executedChunks[0].ids, ['seller_1', 'seller_2', 'seller_3', 'seller_4']);
    assert.equal(executedChunks[0].limit, SELLER_REVIEWS_CHUNK_READ_LIMIT);
    assert.equal(first.reviewsBySeller.seller_1.length, 2);
    assert.equal(first.reviewsBySeller.seller_2.length, 0);
    assert.equal(first.reviewsBySeller.seller_rogue, undefined);

    // Repeat call for same sellers (including zero-review sellers) -> 0 queries!
    const repeat = await loader.fetchMissing(['seller_1', 'seller_2', 'seller_3', 'seller_4']);
    assert.equal(repeat.queriesExecuted, 0);
    assert.equal(executedChunks.length, 1);

    // Adding 2 new sellers alongside already-cached ones -> queries ONLY the 2 new sellers
    const incremental = await loader.fetchMissing(['seller_1', 'seller_5', 'seller_2', 'seller_6']);
    assert.equal(incremental.queriesExecuted, 1);
    assert.deepEqual(executedChunks[1].ids, ['seller_5', 'seller_6']);

    // markResolved skips redundant query for a seller already fetched via VendorReviewsModal
    loader.markResolved('seller_7');
    const marked = await loader.fetchMissing(['seller_7']);
    assert.equal(marked.queriesExecuted, 0);

    // Concurrent in-flight deduplication
    let release!: () => void;
    const gate = new Promise<void>((res) => {
      release = res;
    });
    let concurrentCalls = 0;
    const concurrentLoader = createSellerReviewsBatchLoader(async () => {
      concurrentCalls += 1;
      await gate;
      return [{ id: 'rc1', sellerId: 's_a', rating: 5 }];
    });
    const p1 = concurrentLoader.fetchMissing(['s_a', 's_b']);
    const p2 = concurrentLoader.fetchMissing(['s_a', 's_b']);
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(concurrentCalls, 1);
    assert.equal(r1.queriesExecuted, 1);
    assert.equal(r2.queriesExecuted, 0);

    // Chunking strictly respects Firestore `in` max of 30
    const manySellers = Array.from({ length: 65 }, (_, i) => `s_${String(i).padStart(2, '0')}`);
    const chunks = chunkSellerIds(manySellers);
    assert.equal(chunks.length, 3);
    assert.deepEqual(
      chunks.map((c) => c.length),
      [SELLER_RATINGS_IN_CHUNK_SIZE, SELLER_RATINGS_IN_CHUNK_SIZE, 5]
    );
    assert.deepEqual(extractUniqueSellerIds(['b', 'a', 'b']), ['a', 'b']);

    // Failed chunk is NOT cached, allowing retry
    let failOnce = true;
    const retryLoader = createSellerReviewsBatchLoader(async () => {
      if (failOnce) {
        failOnce = false;
        throw new Error('transient network error');
      }
      return [{ id: 'rr1', sellerId: 's_retry', rating: 4 }];
    });
    const failedRes = await retryLoader.fetchMissing(['s_retry']);
    assert.equal(failedRes.hadErrors, true);
    assert.equal(retryLoader.getResolvedCount(), 0);
    const okRes = await retryLoader.fetchMissing(['s_retry']);
    assert.equal(okRes.hadErrors, false);
    assert.equal(okRes.reviewsBySeller.s_retry.length, 1);
    assert.equal(retryLoader.getResolvedCount(), 1);

    // Reports truncatedChunks when chunk hits read safety cap
    const cappedLoader = createSellerReviewsBatchLoader(
      async () => [
        { id: 'c1', sellerId: 's_big', rating: 5 },
        { id: 'c2', sellerId: 's_big', rating: 4 },
      ],
      { chunkLimit: 2 }
    );
    const cappedRes = await cappedLoader.fetchMissing(['s_big']);
    assert.equal(cappedRes.truncatedChunks, 1);
  });

  test('9. MarketHub.tsx removes global limit(20) seller_reviews query and enforces cache, truncation, listingId, edit, and ownerStats invariants', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/MarketHub.tsx'),
      'utf8'
    );
    assert.equal(
      src.includes("query(collection(db, 'seller_reviews'), limit(20))"),
      false,
      'Legacy arbitrary global limit(20) seller_reviews query must be removed'
    );
    assert.ok(src.includes('createSellerReviewsBatchLoader'));
    assert.ok(src.includes("where('sellerId', 'in', chunkIds)"));
    assert.ok(src.includes('aggregateSellerRatingsFromBuckets'));
    assert.ok(src.includes('normalizeValidSellerRatingValue'));
    assert.ok(src.includes('sellerRatingsLoaderRef.current?.invalidate()'));
    assert.ok(src.includes('result.truncatedChunks > 0'));
    assert.ok(src.includes('result.truncatedSellerIds'));
    assert.ok(src.includes("orderBy('createdAt', 'desc')"));
    assert.equal(
      src.includes('sellerRatingsLoaderRef.current?.markResolved(vendorId)'),
      false,
      'Modal 50-doc snapshot must NOT mark seller permanently resolved in batch loader'
    );
    assert.equal(
      src.includes("listingId: targetOrder.listingId || ''"),
      false,
      'Must guard invalid/empty listingId before calling Firestore instead of submitting empty string'
    );
    assert.ok(src.includes('handleUpdateReview'));
    assert.ok(src.includes("viewMode === 'browse' ||"));
  });

  test('10. Multi-seller truncated chunk isolates sellers individually so high-volume seller cannot starve siblings', async () => {
    const queryCalls: string[][] = [];
    const loader = createSellerReviewsBatchLoader(
      async (chunkIds) => {
        queryCalls.push(chunkIds);
        if (chunkIds.length > 1) {
          // Simulate hitting chunkLimit (3) solely with seller_heavy docs
          return [
            { id: 'h1', sellerId: 'seller_heavy', rating: 5 },
            { id: 'h2', sellerId: 'seller_heavy', rating: 5 },
            { id: 'h3', sellerId: 'seller_heavy', rating: 5 },
          ];
        }
        if (chunkIds[0] === 'seller_heavy') {
          return [
            { id: 'h1', sellerId: 'seller_heavy', rating: 5 },
            { id: 'h2', sellerId: 'seller_heavy', rating: 4 },
            { id: 'h3', sellerId: 'seller_heavy', rating: 5 },
          ];
        }
        if (chunkIds[0] === 'seller_sibling') {
          return [{ id: 's1', sellerId: 'seller_sibling', rating: 4 }];
        }
        return [];
      },
      { chunkLimit: 3 }
    );

    const res = await loader.fetchMissing(['seller_heavy', 'seller_sibling']);
    assert.equal(res.queriesExecuted, 3, '1 multi-seller query + 2 isolated per-seller queries');
    assert.equal(res.truncatedChunks, 1);
    assert.deepEqual(res.truncatedSellerIds, ['seller_heavy']);
    assert.equal(res.reviewsBySeller.seller_heavy.length, 3);
    assert.equal(res.reviewsBySeller.seller_sibling.length, 1);
    assert.deepEqual(queryCalls[0], ['seller_heavy', 'seller_sibling']);
  });

  test('11. sortSellerReviewsByCreatedAtDesc sorts Firestore timestamps, numeric ms, and missing dates newest-first', () => {
    const sorted = sortSellerReviewsByCreatedAtDesc([
      { id: 'oldest', sellerId: 's1', rating: 3, createdAt: { seconds: 100 } },
      { id: 'missing', sellerId: 's1', rating: 2 },
      { id: 'newest', sellerId: 's1', rating: 5, createdAt: { toMillis: () => 500_000 } },
      { id: 'middle', sellerId: 's1', rating: 4, createdAt: 250_000 },
    ]);
    assert.deepEqual(
      sorted.map((r) => r.id),
      ['newest', 'middle', 'oldest', 'missing']
    );
  });

  test('12. VendorReviewsModal renders inline Edit control only for review author and displays aggregate vs latest caption', () => {
    const theme = {
      card: '',
      input: '',
      accent: '',
      accentBg: '',
      border: '',
      muted: '',
      text: '',
      subtext: '',
      tagMuted: '',
      cardAlt: '',
      badgeBg: '',
      bgHover: '',
      overlay: '',
    };
    const html = renderToStaticMarkup(
      React.createElement(VendorReviewsModal, {
        selectedVendor: { id: 'seller_1', name: 'Nika Shop' },
        onClose: () => {},
        language: 'en',
        currentTheme: theme,
        user: { uid: 'buyer_author' },
        sellerRatings: { seller_1: { avg: 4.5, count: 65 } },
        selectedVendorRatingBreakdown: { counts: { 5: 40, 4: 20, 3: 5, 2: 0, 1: 0 }, total: 65 },
        selectedVendorReviews: [
          { id: 'rev_own', sellerId: 'seller_1', buyerId: 'buyer_author', buyerName: 'Me', rating: 5, text: 'Great!' },
          { id: 'rev_other', sellerId: 'seller_1', buyerId: 'buyer_other', buyerName: 'Other', rating: 4, text: 'Nice' },
        ],
        vendorBuyerOrderKeys: new Set(),
        onDeleteReview: () => {},
        onUpdateReview: async () => ({ ok: true }),
        isRatingTruncated: true,
        reviewRating: 5,
        onChangeReviewRating: () => {},
        reviewText: '',
        onChangeReviewText: () => {},
        onSubmitReview: () => {},
        isSubmittingReview: false,
      })
    );

    const editMatches = html.match(/aria-label="Edit review"/g) || [];
    assert.equal(editMatches.length, 1, 'Only the author own review renders the Edit button');
    assert.ok(html.includes('65+'));
    assert.ok(html.includes('Latest 2 of 65+'));
  });
});
