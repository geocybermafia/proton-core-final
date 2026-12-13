/**
 * PROTON MarketHub — B-1.2 Seller Ratings Aggregation & Cached Batch Loader
 *
 * Replaces the unreliable global `seller_reviews` `limit(20)` listener (no `orderBy`)
 * with deterministic, bounded, seller-scoped `where('sellerId', 'in', chunk)` batch loading.
 *
 * Key properties:
 * - Uses Firestore's built-in single-field index on `sellerId` (zero composite indexes required).
 * - Deduplicates seller IDs across listings so multiple listings by the same seller trigger 0 extra reads.
 * - Caches resolved seller IDs in memory (including sellers with 0 reviews) and deduplicates in-flight requests.
 * - Does NOT cache failed chunks, allowing transient errors to recover on retry/navigation.
 * - Drops invalid/out-of-range ratings instead of fabricating default scores.
 */

/** Firestore `in` query operator maximum comparison values per query. */
export const SELLER_RATINGS_IN_CHUNK_SIZE = 30;

/**
 * Per-chunk read safety cap to prevent unbounded document downloads when a chunk
 * includes a high-volume seller.
 */
export const SELLER_REVIEWS_CHUNK_READ_LIMIT = 300;

export interface SellerRatingSummary {
  avg: number;
  count: number;
}

export interface SellerReviewRecord {
  id?: string;
  sellerId?: unknown;
  rating?: unknown;
  [key: string]: unknown;
}

/**
 * Accepts only finite numeric ratings within Firestore's valid `[1, 5]` range.
 * Returns `null` for missing, non-numeric, NaN, infinite, or out-of-range values.
 */
export function normalizeValidSellerRatingValue(rating: unknown): number | null {
  if (typeof rating !== 'number' || !Number.isFinite(rating)) return null;
  if (rating < 1 || rating > 5) return null;
  return rating;
}

/**
 * Normalizes a sellerId for safe Firestore `in` queries and map indexing.
 * Rejects non-strings, empty strings, path-invalid strings containing `/`, and synthetic guest IDs.
 */
export function normalizeSellerId(rawId: unknown): string | null {
  if (typeof rawId !== 'string') return null;
  const trimmed = rawId.trim();
  if (!trimmed || trimmed.includes('/') || trimmed === 'guest-seller') return null;
  return trimmed;
}

/**
 * Extracts deduplicated, sorted valid seller IDs for deterministic batching and stable React effect keys.
 */
export function extractUniqueSellerIds(rawIds: Iterable<unknown>): string[] {
  const unique = new Set<string>();
  for (const raw of rawIds) {
    const id = normalizeSellerId(raw);
    if (id) unique.add(id);
  }
  return Array.from(unique).sort();
}

/**
 * Splits deduplicated seller IDs into Firestore `in`-safe chunks (1..30).
 */
export function chunkSellerIds(
  sellerIds: readonly string[],
  chunkSize: number = SELLER_RATINGS_IN_CHUNK_SIZE
): string[][] {
  const normalized = extractUniqueSellerIds(sellerIds);
  if (normalized.length === 0) return [];

  const safeSize = Math.max(
    1,
    Math.min(SELLER_RATINGS_IN_CHUNK_SIZE, Math.floor(chunkSize))
  );
  const chunks: string[][] = [];
  for (let i = 0; i < normalized.length; i += safeSize) {
    chunks.push(normalized.slice(i, i + safeSize));
  }
  return chunks;
}

/**
 * Pure aggregation of seller review records into `{ avg, count }` per `sellerId`.
 * - Deduplicates by non-empty `id` when present.
 * - Ignores records with invalid `sellerId` or invalid `rating` (never invents default scores).
 * - Omits sellers with zero valid reviews.
 */
export function aggregateSellerRatings(
  reviews: Iterable<SellerReviewRecord>
): Record<string, SellerRatingSummary> {
  const sums: Record<string, number> = {};
  const counts: Record<string, number> = {};
  const seenReviewIds = new Set<string>();

  for (const review of reviews) {
    if (!review || typeof review !== 'object') continue;
    const sellerId = normalizeSellerId(review.sellerId);
    if (!sellerId) continue;

    if (typeof review.id === 'string' && review.id.trim()) {
      const reviewKey = `${sellerId}::${review.id.trim()}`;
      if (seenReviewIds.has(reviewKey)) continue;
      seenReviewIds.add(reviewKey);
    }

    const rating = normalizeValidSellerRatingValue(review.rating);
    if (rating === null) continue;

    sums[sellerId] = (sums[sellerId] ?? 0) + rating;
    counts[sellerId] = (counts[sellerId] ?? 0) + 1;
  }

  const result: Record<string, SellerRatingSummary> = {};
  for (const sellerId of Object.keys(counts)) {
    const count = counts[sellerId];
    if (count > 0) {
      result[sellerId] = {
        avg: sums[sellerId] / count,
        count,
      };
    }
  }
  return result;
}

/**
 * Computes seller rating summaries from a `sellerId -> reviews[]` bucket map,
 * enforcing strict isolation so records belonging to another `sellerId` cannot contaminate a bucket.
 */
export function aggregateSellerRatingsFromBuckets(
  buckets: Record<string, readonly SellerReviewRecord[]>
): Record<string, SellerRatingSummary> {
  const scopedReviews: SellerReviewRecord[] = [];
  for (const [bucketKey, list] of Object.entries(buckets)) {
    const normalizedBucketId = normalizeSellerId(bucketKey);
    if (!normalizedBucketId || !Array.isArray(list)) continue;
    for (const review of list) {
      if (!review || typeof review !== 'object') continue;
      const reviewSellerId = normalizeSellerId(review.sellerId);
      if (reviewSellerId !== normalizedBucketId) continue;
      scopedReviews.push(review);
    }
  }
  return aggregateSellerRatings(scopedReviews);
}

export interface SellerReviewsBatchLoadResult<TRecord extends SellerReviewRecord = SellerReviewRecord> {
  loadedSellerIds: string[];
  reviewsBySeller: Record<string, TRecord[]>;
  queriesExecuted: number;
  hadErrors: boolean;
  truncatedChunks: number;
  truncatedSellerIds: string[];
}

export interface SellerReviewsBatchLoader<TRecord extends SellerReviewRecord = SellerReviewRecord> {
  fetchMissing: (sellerIds: readonly string[]) => Promise<SellerReviewsBatchLoadResult<TRecord>>;
  markResolved: (sellerId: string) => void;
  invalidate: (sellerId?: string) => void;
  getResolvedCount: () => number;
}

function getReviewCreatedAtMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof (value as any)?.toMillis === 'function') {
    const ms = (value as any).toMillis();
    return typeof ms === 'number' && Number.isFinite(ms) ? ms : 0;
  }
  if (typeof (value as any)?.seconds === 'number' && Number.isFinite((value as any).seconds)) {
    return (value as any).seconds * 1000;
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Deterministically sorts seller review records newest-first by `createdAt`.
 */
export function sortSellerReviewsByCreatedAtDesc<TRecord extends SellerReviewRecord>(
  reviews: readonly TRecord[]
): TRecord[] {
  return [...reviews].sort(
    (a, b) => getReviewCreatedAtMillis((b as any)?.createdAt) - getReviewCreatedAtMillis((a as any)?.createdAt)
  );
}

function bucketChunkDocsForSeller<TRecord extends SellerReviewRecord>(
  docs: readonly TRecord[],
  targetSellerIds: ReadonlySet<string>
): Record<string, TRecord[]> {
  const chunkBuckets: Record<string, TRecord[]> = {};
  const seenInChunk = new Set<string>();
  for (const sellerId of targetSellerIds) {
    chunkBuckets[sellerId] = [];
  }

  for (const docItem of docs) {
    if (!docItem || typeof docItem !== 'object') continue;
    const sId = normalizeSellerId(docItem.sellerId);
    if (!sId || !targetSellerIds.has(sId)) continue;
    if (typeof docItem.id === 'string' && docItem.id.trim()) {
      const key = `${sId}::${docItem.id.trim()}`;
      if (seenInChunk.has(key)) continue;
      seenInChunk.add(key);
    }
    chunkBuckets[sId].push(docItem);
  }
  return chunkBuckets;
}

/**
 * Creates a session-scoped, in-flight-deduplicated batch loader for `seller_reviews`.
 * Each call to `fetchMissing` queries ONLY uncached, non-in-flight `sellerId`s in bounded `in` chunks.
 * If a multi-seller chunk hits `chunkLimit`, it falls back to per-seller queries so one high-volume
 * seller cannot starve other sellers in the same chunk. Failed sellers are never cached as resolved.
 */
export function createSellerReviewsBatchLoader<TRecord extends SellerReviewRecord = SellerReviewRecord>(
  fetchChunk: (chunkSellerIds: string[], limitCount: number) => Promise<TRecord[]>,
  options?: {
    chunkSize?: number;
    chunkLimit?: number;
  }
): SellerReviewsBatchLoader<TRecord> {
  const chunkSize = Math.max(
    1,
    Math.min(SELLER_RATINGS_IN_CHUNK_SIZE, Math.floor(options?.chunkSize ?? SELLER_RATINGS_IN_CHUNK_SIZE))
  );
  const chunkLimit = Math.max(1, Math.floor(options?.chunkLimit ?? SELLER_REVIEWS_CHUNK_READ_LIMIT));

  const resolvedIds = new Set<string>();
  const inFlightIds = new Set<string>();

  const fetchMissing = async (
    sellerIds: readonly string[]
  ): Promise<SellerReviewsBatchLoadResult<TRecord>> => {
    const uniqueRequested = extractUniqueSellerIds(sellerIds);
    const missing = uniqueRequested.filter(
      (id) => !resolvedIds.has(id) && !inFlightIds.has(id)
    );

    if (missing.length === 0) {
      return {
        loadedSellerIds: [],
        reviewsBySeller: {},
        queriesExecuted: 0,
        hadErrors: false,
        truncatedChunks: 0,
        truncatedSellerIds: [],
      };
    }

    const chunks = chunkSellerIds(missing, chunkSize);
    for (const id of missing) {
      inFlightIds.add(id);
    }

    const reviewsBySeller: Record<string, TRecord[]> = {};
    const loadedSellerIds: string[] = [];
    const truncatedSellerIdSet = new Set<string>();
    let queriesExecuted = chunks.length;
    let hadErrors = false;
    let truncatedChunks = 0;

    try {
      await Promise.all(
        chunks.map(async (chunk) => {
          const chunkSet = new Set(chunk);
          try {
            const docs = await fetchChunk(chunk, chunkLimit);

            if (docs.length >= chunkLimit && chunk.length > 1) {
              // Isolate each seller in a truncated multi-seller chunk so a high-volume seller
              // cannot silently truncate or zero-out sibling sellers.
              await Promise.all(
                chunk.map(async (sellerId) => {
                  queriesExecuted += 1;
                  try {
                    const singleDocs = await fetchChunk([sellerId], chunkLimit);
                    if (singleDocs.length >= chunkLimit) {
                      truncatedChunks += 1;
                      truncatedSellerIdSet.add(sellerId);
                    }
                    const singleBuckets = bucketChunkDocsForSeller(singleDocs, new Set([sellerId]));
                    reviewsBySeller[sellerId] = singleBuckets[sellerId] ?? [];
                    loadedSellerIds.push(sellerId);
                    resolvedIds.add(sellerId);
                  } catch {
                    hadErrors = true;
                  }
                })
              );
              return;
            }

            if (docs.length >= chunkLimit) {
              truncatedChunks += 1;
              for (const sellerId of chunk) {
                truncatedSellerIdSet.add(sellerId);
              }
            }

            const chunkBuckets = bucketChunkDocsForSeller(docs, chunkSet);
            for (const sellerId of chunk) {
              reviewsBySeller[sellerId] = chunkBuckets[sellerId];
              loadedSellerIds.push(sellerId);
              resolvedIds.add(sellerId);
            }
          } catch {
            hadErrors = true;
          } finally {
            for (const sellerId of chunk) {
              inFlightIds.delete(sellerId);
            }
          }
        })
      );
    } finally {
      for (const id of missing) {
        inFlightIds.delete(id);
      }
    }

    return {
      loadedSellerIds,
      reviewsBySeller,
      queriesExecuted,
      hadErrors,
      truncatedChunks,
      truncatedSellerIds: Array.from(truncatedSellerIdSet).sort(),
    };
  };

  return {
    fetchMissing,
    markResolved: (rawSellerId: string) => {
      const normalized = normalizeSellerId(rawSellerId);
      if (normalized) {
        resolvedIds.add(normalized);
      }
    },
    invalidate: (rawSellerId?: string) => {
      if (rawSellerId === undefined) {
        resolvedIds.clear();
        return;
      }
      const normalized = normalizeSellerId(rawSellerId);
      if (normalized) {
        resolvedIds.delete(normalized);
      }
    },
    getResolvedCount: () => resolvedIds.size,
  };
}
