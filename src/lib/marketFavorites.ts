import { Listing } from '../types';
import { isListingSold } from './listingClassification';

/**
 * Firestore `in` query operator supports up to 30 comparison values per query.
 */
export const FIRESTORE_IN_MAX_VALUES = 30;

export const FAVORITES_STORAGE_KEY = 'proton_market_favorites';

const INACTIVE_FAVORITE_STATUSES = new Set([
  'inactive',
  'deleted',
  'draft',
  'archived',
  'expired',
]);

export const isRealFavoriteListing = (listing: any): listing is Listing => {
  if (!listing || !listing.id) return false;
  if (
    listing.isDemo === true ||
    listing.isSeed === true ||
    listing.isMock === true
  ) {
    return false;
  }
  return true;
};

export const isFavoriteListingInactive = (
  listing?: {
    status?: string | null;
    isDeleted?: boolean | null;
    isActive?: boolean | null;
  } | null
): boolean => {
  if (!listing) return true;
  if (listing.isDeleted === true || listing.isActive === false) return true;
  const normalizedStatus =
    typeof listing.status === 'string'
      ? listing.status.trim().toLowerCase()
      : '';
  return INACTIVE_FAVORITE_STATUSES.has(normalizedStatus);
};

export const isFavoriteListingAvailable = (listing?: Listing | null): boolean => {
  if (!isRealFavoriteListing(listing)) return false;
  if (isListingSold(listing)) return false;
  if (isFavoriteListingInactive(listing)) return false;
  return true;
};

const parseCreatedAtMs = (dateVal: any): number => {
  if (!dateVal) return 0;
  try {
    if (typeof dateVal === 'number') {
      return Number.isFinite(dateVal) ? dateVal : 0;
    }
    if (typeof dateVal === 'object') {
      if (typeof dateVal.toDate === 'function') {
        const d = dateVal.toDate();
        return d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : 0;
      }
      if (typeof dateVal.seconds === 'number') {
        return (
          dateVal.seconds * 1000 +
          (dateVal.nanoseconds ? Math.floor(dateVal.nanoseconds / 1_000_000) : 0)
        );
      }
    }
    const ms = new Date(dateVal).getTime();
    return Number.isNaN(ms) ? 0 : ms;
  } catch {
    return 0;
  }
};

/**
 * Normalizes and deduplicates raw favorite IDs from localStorage or state.
 * Rejects non-strings, empty strings, and collection-path invalid IDs containing '/'.
 */
export const normalizeFavoriteIds = (rawIds: unknown): string[] => {
  if (!Array.isArray(rawIds)) return [];
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const raw of rawIds) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.includes('/')) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
  }

  return normalized;
};

/**
 * Splits deduplicated favorite IDs into Firestore `in` query chunks.
 */
export const chunkFavoriteIds = (
  ids: readonly string[],
  chunkSize: number = FIRESTORE_IN_MAX_VALUES
): string[][] => {
  const normalized = normalizeFavoriteIds(ids);
  if (normalized.length === 0) return [];

  const safeChunkSize = Math.max(
    1,
    Math.min(FIRESTORE_IN_MAX_VALUES, Math.floor(chunkSize))
  );
  const chunks: string[][] = [];
  for (let i = 0; i < normalized.length; i += safeChunkSize) {
    chunks.push(normalized.slice(i, i + safeChunkSize));
  }
  return chunks;
};

export interface FavoriteListingsQueryResult {
  listings: Listing[];
  docsById: Record<string, Listing>;
  existingIds: string[];
  missingIds: string[];
  preservedFavoriteIds: string[];
  activeBadgeCount: number;
  hadErrors: boolean;
  chunksQueried: number;
}

/**
 * Fetches favorite listings directly by document ID using chunked queries.
 * - Executes 0 queries when `favoriteIds` is empty.
 * - Deduplicates results by `listing.id`.
 * - Marks IDs from succeeded chunks that were not returned as `missingIds` (deleted/missing).
 * - Preserves sold and inactive listing IDs in `preservedFavoriteIds` while excluding them from `activeBadgeCount`.
 * - Never marks IDs from errored chunks as missing.
 */
export async function fetchFavoriteListingsByIds(params: {
  favoriteIds: readonly string[];
  fetchChunk: (chunkIds: string[]) => Promise<Listing[]>;
  chunkSize?: number;
}): Promise<FavoriteListingsQueryResult> {
  const normalizedIds = normalizeFavoriteIds(params.favoriteIds);
  if (normalizedIds.length === 0) {
    return {
      listings: [],
      docsById: {},
      existingIds: [],
      missingIds: [],
      preservedFavoriteIds: [],
      activeBadgeCount: 0,
      hadErrors: false,
      chunksQueried: 0,
    };
  }

  const chunks = chunkFavoriteIds(normalizedIds, params.chunkSize);
  const docMap = new Map<string, Listing>();
  const missingSet = new Set<string>();
  let hadErrors = false;

  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const docs = await params.fetchChunk(chunk);
        const returnedRealIds = new Set<string>();
        for (const item of docs) {
          if (!isRealFavoriteListing(item)) continue;
          returnedRealIds.add(item.id);
          if (!docMap.has(item.id)) {
            docMap.set(item.id, item);
          }
        }
        for (const requestedId of chunk) {
          if (!returnedRealIds.has(requestedId)) {
            missingSet.add(requestedId);
          }
        }
      } catch {
        hadErrors = true;
      }
    })
  );

  const listings = Array.from(docMap.values()).sort(
    (a, b) => parseCreatedAtMs(b.createdAt) - parseCreatedAtMs(a.createdAt)
  );

  const docsById: Record<string, Listing> = {};
  let activeBadgeCount = 0;
  for (const item of listings) {
    docsById[item.id] = item;
    if (isFavoriteListingAvailable(item)) {
      activeBadgeCount++;
    }
  }

  const preservedFavoriteIds = normalizedIds.filter((id) => !missingSet.has(id));

  return {
    listings,
    docsById,
    existingIds: listings.map((l) => l.id),
    missingIds: Array.from(missingSet),
    preservedFavoriteIds,
    activeBadgeCount,
    hadErrors,
    chunksQueried: chunks.length,
  };
}

/**
 * Computes the accurate Favorites badge count from resolved Firestore docs:
 * - Excludes deleted/missing IDs.
 * - Excludes sold and inactive listings (while their IDs remain preserved in `favoriteIds`).
 * - Falls back to in-memory `fallbackListingsById` when freshly toggled before sync.
 */
export function computeFavoritesBadgeCount(params: {
  favoriteIds: readonly string[];
  resolvedDocsById: Record<string, Listing>;
  missingIds?: ReadonlySet<string>;
  hasCompletedResolution: boolean;
  fallbackListingsById?: ReadonlyMap<string, Listing>;
}): number {
  const normalized = normalizeFavoriteIds(params.favoriteIds);
  if (normalized.length === 0) return 0;

  let count = 0;
  for (const id of normalized) {
    if (params.missingIds?.has(id)) continue;
    const doc = params.resolvedDocsById[id] ?? params.fallbackListingsById?.get(id);
    if (doc) {
      if (isFavoriteListingAvailable(doc)) {
        count++;
      }
    } else if (!params.hasCompletedResolution) {
      count++;
    }
  }
  return count;
}
