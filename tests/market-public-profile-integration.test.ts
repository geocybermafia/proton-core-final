import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  computePublicProfileReviewStats,
  createPublicProfileSummaryLoader,
  getPublicProfileListingCoverImage,
  getPublicProfileReviewText,
} from '../src/services/publicProfileService';

// NOTE: These are unit and static security/regression tests.
// They do NOT replace real Firebase Firestore Rules Emulator testing
// (which requires Java JDK/JRE + @firebase/rules-unit-testing).

// ============================================================================
// 1. Public profile summary lookup: caching, deduplication & error handling
// ============================================================================
test('createPublicProfileSummaryLoader caches published profile summary on repeat calls', async () => {
  let fetchCount = 0;
  const loader = createPublicProfileSummaryLoader(async (uid) => {
    fetchCount += 1;
    return {
      uid,
      handle: 'Nino_Studio',
      displayName: 'Nino Beridze',
      avatarUrl: 'https://cdn.example.com/nino.jpg',
      professionKey: 'designer',
      isPublished: true,
      // Private/extra fields should not be leaked into summary
      bio: 'Should not be returned in summary',
      contacts: { email: 'nino@example.com' },
    };
  });

  const first = await loader.getByUid('seller_123');
  const second = await loader.getByUid('seller_123');

  assert.equal(fetchCount, 1);
  assert.equal(loader.getCacheSize(), 1);
  assert.deepEqual(first, {
    uid: 'seller_123',
    handle: 'nino_studio',
    displayName: 'Nino Beridze',
    avatarUrl: 'https://cdn.example.com/nino.jpg',
    professionKey: 'designer',
  });
  assert.deepEqual(second, first);
  assert.equal('bio' in (first as any), false);
  assert.equal('contacts' in (first as any), false);
});

test('createPublicProfileSummaryLoader deduplicates simultaneous in-flight requests', async () => {
  let fetchCount = 0;
  let resolveFetch!: (val: any) => void;

  const loader = createPublicProfileSummaryLoader(async () => {
    fetchCount += 1;
    return new Promise((resolve) => {
      resolveFetch = resolve;
    });
  });

  const p1 = loader.getByUid('seller_abc');
  const p2 = loader.getByUid('seller_abc');
  const p3 = loader.getByUid('seller_abc');

  assert.equal(fetchCount, 1);

  resolveFetch({
    uid: 'seller_abc',
    handle: 'giorgi_dev',
    displayName: 'Giorgi',
    avatarUrl: '',
    professionKey: 'developer',
    isPublished: true,
  });

  const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
  assert.equal(fetchCount, 1);
  assert.equal(r1?.handle, 'giorgi_dev');
  assert.deepEqual(r2, r1);
  assert.deepEqual(r3, r1);
});

test('createPublicProfileSummaryLoader handles permission-denied silently and caches null', async () => {
  let fetchCount = 0;
  const loader = createPublicProfileSummaryLoader(async () => {
    fetchCount += 1;
    const err = new Error('Missing or insufficient permissions.');
    (err as any).code = 'permission-denied';
    throw err;
  });

  const first = await loader.getByUid('seller_no_profile');
  const second = await loader.getByUid('seller_no_profile');

  assert.equal(first, null);
  assert.equal(second, null);
  assert.equal(fetchCount, 1, 'permission-denied should be cached as null for the session');
});

test('createPublicProfileSummaryLoader does not permanently cache transient network errors', async () => {
  let fetchCount = 0;
  const loader = createPublicProfileSummaryLoader(async () => {
    fetchCount += 1;
    if (fetchCount === 1) {
      const err = new Error('Service unavailable');
      (err as any).code = 'unavailable';
      throw err;
    }
    return {
      handle: 'recovered_user',
      displayName: 'Recovered',
      avatarUrl: '',
      professionKey: 'other',
      isPublished: true,
    };
  });

  const first = await loader.getByUid('seller_retry');
  const second = await loader.getByUid('seller_retry');

  assert.equal(first, null);
  assert.equal(second?.handle, 'recovered_user');
  assert.equal(fetchCount, 2);
});

test('createPublicProfileSummaryLoader returns null for unpublished, missing, reserved, or invalid handles', async () => {
  const loader = createPublicProfileSummaryLoader(async (uid) => {
    if (uid === 'draft_seller') {
      return { handle: 'draft_user', displayName: 'Draft', isPublished: false };
    }
    if (uid === 'missing_seller') {
      return null;
    }
    if (uid === 'reserved_seller') {
      return { handle: 'admin', displayName: 'Admin', isPublished: true };
    }
    if (uid === 'dotted_seller') {
      return { handle: 'bad.handle', displayName: 'Bad', isPublished: true };
    }
    if (uid === 'xss_avatar_seller') {
      return {
        handle: 'safe_user',
        displayName: 'Safe',
        avatarUrl: 'javascript:alert(1)',
        isPublished: true,
      };
    }
    return null;
  });

  assert.equal(await loader.getByUid('draft_seller'), null);
  assert.equal(await loader.getByUid('missing_seller'), null);
  assert.equal(await loader.getByUid('reserved_seller'), null);
  assert.equal(await loader.getByUid('dotted_seller'), null);
  assert.equal(await loader.getByUid('guest-seller'), null);
  assert.equal(await loader.getByUid(''), null);
  assert.equal(await loader.getByUid('../escape'), null);

  const safe = await loader.getByUid('xss_avatar_seller');
  assert.equal(safe?.handle, 'safe_user');
  assert.equal(safe?.avatarUrl, '');
});

// ============================================================================
// 2. Data compatibility: review.text / comment & listing.image / images / imageUrl
// ============================================================================
test('getPublicProfileReviewText supports MarketHub text and legacy comment', () => {
  assert.equal(getPublicProfileReviewText({ text: '  Great designer!  ' }), 'Great designer!');
  assert.equal(getPublicProfileReviewText({ comment: '  Legacy comment  ' }), 'Legacy comment');
  assert.equal(
    getPublicProfileReviewText({ text: 'Primary text', comment: 'Older comment' }),
    'Primary text'
  );
  assert.equal(getPublicProfileReviewText({ text: '   ', comment: 'Fallback comment' }), 'Fallback comment');
  assert.equal(getPublicProfileReviewText({}), '');
});

test('getPublicProfileListingCoverImage supports images[], single image, and imageUrl safely', () => {
  assert.equal(
    getPublicProfileListingCoverImage({
      images: ['https://cdn.example.com/1.jpg'],
      image: 'https://cdn.example.com/2.jpg',
      imageUrl: 'https://cdn.example.com/3.jpg',
    }),
    'https://cdn.example.com/1.jpg'
  );
  assert.equal(
    getPublicProfileListingCoverImage({
      images: [],
      image: 'https://cdn.example.com/single.jpg',
    }),
    'https://cdn.example.com/single.jpg'
  );
  assert.equal(
    getPublicProfileListingCoverImage({
      imageUrl: 'https://cdn.example.com/legacy.jpg',
    }),
    'https://cdn.example.com/legacy.jpg'
  );
  assert.equal(
    getPublicProfileListingCoverImage({
      images: ['javascript:alert(1)'],
      image: 'https://cdn.example.com/safe.jpg',
    }),
    'https://cdn.example.com/safe.jpg'
  );
  assert.equal(
    getPublicProfileListingCoverImage({
      image: 'data:text/html,<script>alert(1)</script>',
    }),
    ''
  );
});

// ============================================================================
// 3. Static integration, security & review regression checks
// ============================================================================
test('MarketHub integration preserves lazy lookup (no per-card fetch, no list query, no users read)', () => {
  const cardSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/market-hub/MarketListingCard.tsx'),
    'utf8'
  );
  const serviceSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/publicProfileService.ts'),
    'utf8'
  );
  const detailsSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/market-hub/ListingDetailsModal.tsx'),
    'utf8'
  );
  const reviewsSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/market-hub/VendorReviewsModal.tsx'),
    'utf8'
  );

  // MarketListingCard must NOT eagerly fetch public profiles
  assert.equal(cardSource.includes('getPublicProfileSummaryByUid'), false);
  assert.equal(cardSource.includes('public_profiles'), false);

  // Service must NOT attempt batch `in` query on public_profiles (forbidden by rules)
  assert.equal(/where\s*\(\s*['"]uid['"]\s*,\s*['"]in['"]/.test(serviceSource), false);

  // ListingDetailsModal preserves Reviews click + adds View Public Profile
  assert.equal(detailsSource.includes('onSelectVendor'), true);
  assert.equal(detailsSource.includes('onOpenPublicProfile'), true);

  // VendorReviewsModal preserves review list, submit form, delete action + adds Open Public Profile & edit support
  assert.equal(reviewsSource.includes('onSubmitReview'), true);
  assert.equal(reviewsSource.includes('onDeleteReview'), true);
  assert.equal(reviewsSource.includes('onUpdateReview'), true);
  assert.equal(reviewsSource.includes('selectedVendorRatingBreakdown'), true);
  assert.equal(reviewsSource.includes('onOpenPublicProfile'), true);
});

test('computePublicProfileReviewStats divides strictly across valid [1,5] ratings and tracks truncation separately from 24-item page', () => {
  const stats = computePublicProfileReviewStats(
    [
      { rating: 5 },
      { rating: 4 },
      { rating: 0 }, // invalid: must be ignored from both sum & denominator
      { rating: Number.NaN }, // invalid
      { rating: 6 }, // invalid
      { rating: undefined as any }, // invalid
    ],
    { isTruncated: false }
  );
  assert.deepEqual(stats, { count: 2, average: 4.5, isTruncated: false });

  const manyReviews = Array.from({ length: 42 }, (_, idx) => ({
    rating: idx % 2 === 0 ? 5 : 4,
  }));
  const fullStats = computePublicProfileReviewStats(manyReviews, { isTruncated: false });
  assert.equal(fullStats.count, 42);
  assert.equal(fullStats.average, 4.5);
  assert.equal(fullStats.isTruncated, false);

  const cappedStats = computePublicProfileReviewStats(manyReviews, { isTruncated: true });
  assert.equal(cappedStats.count, 42);
  assert.equal(cappedStats.isTruncated, true);

  const viewSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/public-profile/PublicProfileView.tsx'),
    'utf8'
  );
  assert.equal(viewSource.includes('fetchPublicProfileReviewsWithStats'), true);
  assert.equal(viewSource.includes('computePublicProfileReviewStats'), true);
});
