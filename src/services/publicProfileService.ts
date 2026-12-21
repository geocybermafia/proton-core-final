import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { ProfessionKey, PublicProfile } from '../types';
import {
  PublicHandleValidationError,
  PublicProfileWriteInput,
  sanitizePublicExternalUrl,
  sanitizePublicProfileInput,
  validatePublicHandle,
} from '../lib/publicProfile';

export const PUBLIC_PROFILES_COLLECTION = 'public_profiles';
export const USERNAMES_COLLECTION = 'usernames';

export interface PublicProfileLinkSummary {
  uid: string;
  handle: string;
  displayName: string;
  avatarUrl: string;
  professionKey: ProfessionKey;
}

export interface HandleAvailabilityResult {
  available: boolean;
  normalized: string;
  reason?: PublicHandleValidationError | 'taken' | 'owned_by_self';
}

export interface PublicProfileListingSummary {
  id: string;
  sellerId: string;
  title: string;
  description?: string;
  price?: number;
  currency?: string;
  priceUnspecified?: boolean;
  isNegotiable?: boolean;
  category?: string;
  listingType?: string;
  status?: string;
  images?: string[];
  image?: string;
  imageUrl?: string;
  location?: string;
  createdAt?: any;
}

export interface PublicProfileReviewSummary {
  id: string;
  sellerId: string;
  buyerId?: string;
  buyerName?: string;
  buyerAvatar?: string;
  orderId?: string;
  listingId?: string;
  listingTitle?: string;
  rating: number;
  text?: string;
  comment?: string;
  createdAt?: any;
}

const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Resolves the primary safe cover image for a listing, supporting `images[]`,
 * legacy/MarketHub single-image `image`, and `imageUrl`.
 */
export function getPublicProfileListingCoverImage(
  listing: Pick<PublicProfileListingSummary, 'images' | 'image' | 'imageUrl'>
): string {
  if (Array.isArray(listing.images)) {
    for (const img of listing.images) {
      const safe = sanitizePublicExternalUrl(img, 2000);
      if (safe) return safe;
    }
  }
  const fromImage = sanitizePublicExternalUrl(listing.image, 2000);
  if (fromImage) return fromImage;
  return sanitizePublicExternalUrl(listing.imageUrl, 2000);
}

/**
 * Resolves review body text supporting MarketHub's `text` field and legacy `comment`.
 */
export function getPublicProfileReviewText(
  review: Pick<PublicProfileReviewSummary, 'text' | 'comment'>
): string {
  if (typeof review.text === 'string' && review.text.trim()) {
    return review.text.trim();
  }
  if (typeof review.comment === 'string' && review.comment.trim()) {
    return review.comment.trim();
  }
  return '';
}

function toPublicProfileLinkSummary(
  uid: string,
  data: Partial<PublicProfile> | null | undefined
): PublicProfileLinkSummary | null {
  if (!data || data.isPublished !== true) {
    return null;
  }
  const handleCheck = typeof data.handle === 'string' ? validatePublicHandle(data.handle) : null;
  if (!handleCheck || !handleCheck.valid) {
    return null;
  }
  const displayName =
    typeof data.displayName === 'string' && data.displayName.trim()
      ? data.displayName.trim().slice(0, 100)
      : handleCheck.normalized;

  return {
    uid,
    handle: handleCheck.normalized,
    displayName,
    avatarUrl: sanitizePublicExternalUrl(data.avatarUrl, 2000),
    professionKey: (data.professionKey || 'other') as ProfessionKey,
  };
}

/**
 * Factory creating a cached, in-flight-deduplicated `public_profiles/{uid}` summary loader.
 * Firestore rules forbid `list` queries on `public_profiles`, so lookups are strictly single-doc `get`.
 * `permission-denied` (expected for guests querying missing or unpublished profiles) is cached as `null`.
 * Transient network errors are NOT cached so subsequent clicks can retry.
 */
export function createPublicProfileSummaryLoader(
  fetchRawProfile: (uid: string) => Promise<Partial<PublicProfile> | null>
) {
  const cache = new Map<string, PublicProfileLinkSummary | null>();
  const inFlight = new Map<string, Promise<PublicProfileLinkSummary | null>>();

  const getByUid = async (rawUid: string): Promise<PublicProfileLinkSummary | null> => {
    const uid = typeof rawUid === 'string' ? rawUid.trim() : '';
    if (!uid || uid === 'guest-seller' || !VALID_UID_REGEX.test(uid)) {
      return null;
    }

    if (cache.has(uid)) {
      return cache.get(uid) ?? null;
    }

    const existingPromise = inFlight.get(uid);
    if (existingPromise) {
      return existingPromise;
    }

    const promise = (async (): Promise<PublicProfileLinkSummary | null> => {
      try {
        const raw = await fetchRawProfile(uid);
        const summary = toPublicProfileLinkSummary(uid, raw);
        cache.set(uid, summary);
        return summary;
      } catch (err) {
        const code = getFirestoreErrorCode(err);
        if (code === 'permission-denied') {
          // Expected for guests/non-owners when profile is missing (resource == null) or unpublished
          cache.set(uid, null);
          return null;
        }
        return null;
      } finally {
        inFlight.delete(uid);
      }
    })();

    inFlight.set(uid, promise);
    return promise;
  };

  return {
    getByUid,
    invalidate: (uid?: string) => {
      if (uid) {
        cache.delete(uid);
        inFlight.delete(uid);
      } else {
        cache.clear();
        inFlight.clear();
      }
    },
    getCacheSize: () => cache.size,
  };
}

const defaultSummaryLoader = createPublicProfileSummaryLoader(async (uid: string) => {
  const snap = await getDoc(doc(db, PUBLIC_PROFILES_COLLECTION, uid));
  if (!snap.exists()) return null;
  return snap.data() as Partial<PublicProfile>;
});

/**
 * Lazily reads `public_profiles/{uid}` directly (1 doc get, no list query),
 * returning only minimal link fields for published profiles.
 * Cached in-memory for the session and deduplicated across concurrent callers.
 */
export function getPublicProfileSummaryByUid(
  uid: string
): Promise<PublicProfileLinkSummary | null> {
  return defaultSummaryLoader.getByUid(uid);
}

const summaryInvalidationListeners = new Set<(uid?: string) => void>();

function notifySummaryInvalidation(uid?: string): void {
  for (const listener of summaryInvalidationListeners) {
    try {
      listener(uid);
    } catch {
      // Listener errors should never break cache invalidation
    }
  }
}

export function subscribePublicProfileSummaryInvalidation(
  listener: (uid?: string) => void
): () => void {
  summaryInvalidationListeners.add(listener);
  return () => {
    summaryInvalidationListeners.delete(listener);
  };
}

export function clearPublicProfileSummaryCache(uid?: string): void {
  defaultSummaryLoader.invalidate(uid);
  notifySummaryInvalidation(uid);
}

function getFirestoreErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as any).code === 'string') {
    return (err as any).code;
  }
  return '';
}

function toTimestampMillis(value: any): number {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Checks whether a handle is valid, non-reserved, and unclaimed in `usernames/{handle}`.
 */
export async function checkHandleAvailability(
  rawHandle: string,
  currentUid?: string | null
): Promise<HandleAvailabilityResult> {
  const validation = validatePublicHandle(rawHandle);
  if (!validation.valid) {
    return {
      available: false,
      normalized: validation.normalized,
      reason: validation.error,
    };
  }

  try {
    const snap = await getDoc(doc(db, USERNAMES_COLLECTION, validation.normalized));
    if (!snap.exists()) {
      return { available: true, normalized: validation.normalized };
    }

    const data = snap.data() as { uid?: string } | undefined;
    if (currentUid && data?.uid === currentUid) {
      return {
        available: true,
        normalized: validation.normalized,
        reason: 'owned_by_self',
      };
    }

    return {
      available: false,
      normalized: validation.normalized,
      reason: 'taken',
    };
  } catch (err) {
    // Under PP-02 rules, signed-in non-owners receive permission-denied when reading an existing handle doc
    if (currentUid && getFirestoreErrorCode(err) === 'permission-denied') {
      return {
        available: false,
        normalized: validation.normalized,
        reason: 'taken',
      };
    }
    throw err;
  }
}

export interface PublicProfileServerLookupResult {
  profile: PublicProfile;
  /** Present when resolved via the server lookup (where profile.uid is intentionally empty). */
  serverExtras: {
    listings: PublicProfileListingSummary[];
    listingsError: boolean;
    reviews: PublicProfileReviewSummary[];
    reviewStats: PublicProfileReviewStats;
    reviewsError: boolean;
  } | null;
}

/**
 * Resolves a public profile via the server-side `/api/public-profile/:handle` endpoint
 * so clients never read `usernames/{handle}` directly and UIDs are never exposed.
 * If not found (404) and `currentUid` is signed in, checks the owner's own
 * `public_profiles/{currentUid}` so draft previews continue working at `/u/:handle`.
 */
export async function fetchPublicProfileByHandle(
  rawHandle: string,
  currentUid?: string | null
): Promise<PublicProfileServerLookupResult | null> {
  const validation = validatePublicHandle(rawHandle);
  if (!validation.valid) {
    return null;
  }

  const response = await fetch(
    `/api/public-profile/${encodeURIComponent(validation.normalized)}`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
    }
  );

  if (response.status === 404) {
    if (currentUid) {
      try {
        const ownProfile = await getMyPublicProfile(currentUid);
        if (ownProfile && ownProfile.handle === validation.normalized) {
          return { profile: ownProfile, serverExtras: null };
        }
      } catch (err) {
        if (getFirestoreErrorCode(err) !== 'permission-denied') {
          throw err;
        }
      }
    }
    return null;
  }

  if (!response.ok) {
    throw new Error(`Public profile lookup failed (${response.status})`);
  }

  const payload = (await response.json()) as {
    profile?: Partial<PublicProfile>;
    listings?: PublicProfileListingSummary[];
    listingsError?: boolean;
    reviews?: PublicProfileReviewSummary[];
    reviewStats?: PublicProfileReviewStats;
    reviewsError?: boolean;
  };

  if (!payload?.profile || payload.profile.isPublished !== true || payload.profile.handle !== validation.normalized) {
    return null;
  }

  const safeProfile: PublicProfile = {
    ...(payload.profile as PublicProfile),
    uid: '',
  };

  return {
    profile: safeProfile,
    serverExtras: {
      listings: Array.isArray(payload.listings) ? payload.listings : [],
      listingsError: Boolean(payload.listingsError),
      reviews: Array.isArray(payload.reviews) ? payload.reviews : [],
      reviewStats: payload.reviewStats ?? { count: 0, average: 0, isTruncated: false },
      reviewsError: Boolean(payload.reviewsError),
    },
  };
}

/**
 * Public resolution returning only `PublicProfile | null` (no UID exposed for published profiles).
 * Gracefully returns `null` when handle is invalid, missing, or unpublished.
 */
export async function getPublicProfileByHandle(
  rawHandle: string,
  currentUid?: string | null
): Promise<PublicProfile | null> {
  const result = await fetchPublicProfileByHandle(rawHandle, currentUid);
  return result?.profile ?? null;
}

/**
 * Reads the authenticated owner's own `public_profiles/{uid}` document.
 * Firestore rules allow `resource == null` for owners, so missing profile returns `null`.
 */
export async function getMyPublicProfile(uid: string): Promise<PublicProfile | null> {
  if (!uid || typeof uid !== 'string') return null;
  const snap = await getDoc(doc(db, PUBLIC_PROFILES_COLLECTION, uid));
  if (!snap.exists()) return null;
  return { ...(snap.data() as PublicProfile), uid: snap.id };
}

/**
 * Atomically creates or updates `public_profiles/{uid}` and keeps `usernames/{handle}`
 * strictly 1:1 synchronized inside a single Firestore transaction.
 * Does NOT touch `users/{uid}`.
 */
export async function saveMyPublicProfile(
  uid: string,
  rawInput: PublicProfileWriteInput
): Promise<PublicProfile> {
  if (!uid || typeof uid !== 'string') {
    throw new Error('Authentication required');
  }

  const sanitized = sanitizePublicProfileInput(rawInput);
  const profileRef = doc(db, PUBLIC_PROFILES_COLLECTION, uid);
  const targetHandleRef = doc(db, USERNAMES_COLLECTION, sanitized.handle);

  await runTransaction(db, async (tx) => {
    const existingProfileSnap = await tx.get(profileRef);
    const existingProfile = existingProfileSnap.exists()
      ? (existingProfileSnap.data() as PublicProfile)
      : null;

    const previousHandle = existingProfile?.handle || null;
    const isHandleChanging = previousHandle !== sanitized.handle;

    if (isHandleChanging) {
      let targetHandleSnap;
      try {
        targetHandleSnap = await tx.get(targetHandleRef);
      } catch (err) {
        // Under PP-02 rules, reading another user's existing usernames/{handle} doc throws permission-denied
        if (getFirestoreErrorCode(err) === 'permission-denied') {
          const conflictErr = new Error('Handle is already taken');
          (conflictErr as any).code = 'already-exists';
          throw conflictErr;
        }
        throw err;
      }
      if (targetHandleSnap.exists()) {
        const ownerUid = (targetHandleSnap.data() as { uid?: string } | undefined)?.uid;
        if (ownerUid !== uid) {
          const conflictErr = new Error('Handle is already taken');
          (conflictErr as any).code = 'already-exists';
          throw conflictErr;
        }
      }
    }

    const now = serverTimestamp();

    if (!existingProfile) {
      tx.set(targetHandleRef, {
        uid,
        createdAt: now,
        updatedAt: now,
      });
      tx.set(profileRef, {
        uid,
        ...sanitized,
        createdAt: now,
        updatedAt: now,
      });
      return;
    }

    if (isHandleChanging) {
      if (previousHandle) {
        tx.delete(doc(db, USERNAMES_COLLECTION, previousHandle));
      }
      tx.set(targetHandleRef, {
        uid,
        createdAt: now,
        updatedAt: now,
      });
    }

    tx.set(profileRef, {
      uid,
      ...sanitized,
      createdAt: existingProfile.createdAt,
      updatedAt: now,
    });
  });

  clearPublicProfileSummaryCache(uid);
  const saved = await getMyPublicProfile(uid);
  if (!saved) {
    return { uid, ...sanitized };
  }
  return saved;
}

/**
 * Atomically deletes `public_profiles/{uid}` and releases `usernames/{handle}`.
 * Does NOT touch `users/{uid}`.
 */
export async function deleteMyPublicProfile(uid: string): Promise<void> {
  if (!uid || typeof uid !== 'string') {
    throw new Error('Authentication required');
  }

  const profileRef = doc(db, PUBLIC_PROFILES_COLLECTION, uid);

  await runTransaction(db, async (tx) => {
    const profileSnap = await tx.get(profileRef);
    if (!profileSnap.exists()) return;

    const handle = (profileSnap.data() as Partial<PublicProfile> | undefined)?.handle;
    if (typeof handle === 'string' && handle.trim()) {
      tx.delete(doc(db, USERNAMES_COLLECTION, handle));
    }
    tx.delete(profileRef);
  });
  clearPublicProfileSummaryCache(uid);
}

/**
 * Fetches active listings for a public profile.
 * Uses composite index `(sellerId ASC, status ASC, createdAt DESC)` when available,
 * and falls back gracefully on `failed-precondition` until the index exists in Production.
 */
export async function fetchPublicProfileListings(
  sellerId: string,
  maxCount = 50
): Promise<PublicProfileListingSummary[]> {
  if (!sellerId) return [];
  const safeLimit = Math.max(1, Math.min(maxCount, 50));
  const listingsCol = collection(db, 'listings');

  try {
    const indexedQuery = query(
      listingsCol,
      where('sellerId', '==', sellerId),
      where('status', '==', 'active'),
      orderBy('createdAt', 'desc'),
      limit(safeLimit)
    );
    const snap = await getDocs(indexedQuery);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<PublicProfileListingSummary, 'id'>),
    }));
  } catch (err) {
    if (getFirestoreErrorCode(err) !== 'failed-precondition') {
      throw err;
    }

    const fallbackQuery = query(
      listingsCol,
      where('sellerId', '==', sellerId),
      limit(safeLimit)
    );
    const snap = await getDocs(fallbackQuery);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PublicProfileListingSummary, 'id'>),
      }))
      .filter((item) => !item.status || item.status === 'active')
      .sort((a, b) => toTimestampMillis(b.createdAt) - toTimestampMillis(a.createdAt));
  }
}

export interface PublicProfileReviewStats {
  count: number;
  average: number;
  isTruncated: boolean;
}

export interface PublicProfileReviewsWithStatsResult {
  reviews: PublicProfileReviewSummary[];
  stats: PublicProfileReviewStats;
}

/**
 * Computes seller review average strictly across valid numeric ratings in `[1, 5]`
 * (`sum / validRatings.length`), without inflating count with invalid/missing ratings.
 */
export function computePublicProfileReviewStats(
  reviews: ReadonlyArray<Pick<PublicProfileReviewSummary, 'rating'>>,
  options?: { isTruncated?: boolean }
): PublicProfileReviewStats {
  if (!Array.isArray(reviews) || reviews.length === 0) {
    return { count: 0, average: 0, isTruncated: Boolean(options?.isTruncated) };
  }
  let sum = 0;
  let validCount = 0;
  for (const r of reviews) {
    const valid =
      typeof r?.rating === 'number' && Number.isFinite(r.rating) && r.rating >= 1 && r.rating <= 5
        ? r.rating
        : null;
    if (valid !== null) {
      sum += valid;
      validCount += 1;
    }
  }
  if (validCount === 0) {
    return { count: 0, average: 0, isTruncated: Boolean(options?.isTruncated) };
  }
  return {
    count: validCount,
    average: Math.round((sum / validCount) * 10) / 10,
    isTruncated: Boolean(options?.isTruncated),
  };
}

/**
 * Fetches seller reviews for a public profile up to `maxCount` (capped at 300).
 * Uses composite index `(sellerId ASC, createdAt DESC)` when available,
 * and falls back gracefully on `failed-precondition` until the index exists in Production.
 */
export async function fetchPublicProfileReviews(
  sellerId: string,
  maxCount = 50
): Promise<PublicProfileReviewSummary[]> {
  if (!sellerId) return [];
  const safeLimit = Math.max(1, Math.min(maxCount, 300));
  const reviewsCol = collection(db, 'seller_reviews');

  try {
    const indexedQuery = query(
      reviewsCol,
      where('sellerId', '==', sellerId),
      orderBy('createdAt', 'desc'),
      limit(safeLimit)
    );
    const snap = await getDocs(indexedQuery);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<PublicProfileReviewSummary, 'id'>),
    }));
  } catch (err) {
    if (getFirestoreErrorCode(err) !== 'failed-precondition') {
      throw err;
    }

    const fallbackQuery = query(
      reviewsCol,
      where('sellerId', '==', sellerId),
      limit(safeLimit)
    );
    const snap = await getDocs(fallbackQuery);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PublicProfileReviewSummary, 'id'>),
      }))
      .sort((a, b) => toTimestampMillis(b.createdAt) - toTimestampMillis(a.createdAt));
  }
}

/**
 * Loads displayed reviews (capped at `displayLimit`, default 24) together with
 * accurate aggregate stats computed across up to `aggregateLimit` (default 300) reviews
 * so UI never reports the display page size `24` as the total review count.
 */
export async function fetchPublicProfileReviewsWithStats(
  sellerId: string,
  displayLimit = 24,
  aggregateLimit = 300
): Promise<PublicProfileReviewsWithStatsResult> {
  const safeDisplayLimit = Math.max(1, Math.min(displayLimit, 50));
  const safeAggregateLimit = Math.max(safeDisplayLimit, Math.min(aggregateLimit, 300));
  const allReviews = await fetchPublicProfileReviews(sellerId, safeAggregateLimit);
  const isTruncated = allReviews.length >= safeAggregateLimit;
  return {
    reviews: allReviews.slice(0, safeDisplayLimit),
    stats: computePublicProfileReviewStats(allReviews, { isTruncated }),
  };
}
