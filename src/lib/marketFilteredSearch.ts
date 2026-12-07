import { Listing } from '../types';
import {
  isListingSold,
  isPhysicalListing,
  isProjectListing,
  isServiceListing,
} from './listingClassification';

export const FILTERED_SEARCH_PAGE_SIZE = 24;
export const SCAN_BATCH_SIZE = 60;
export const MAX_DOCS_SCANNED_PER_ACTION = 300;
export const PREFIX_SEARCH_TOTAL_READ_CAP = 120;
export const PREFIX_SEARCH_PER_QUERY_MAX = 25;

export const FILTER_BUDGET_PAUSED_NOTICE_KA =
  'შემოწმებულია ბოლო 300 განცხადება. დააჭირე Load More-ს ძიების გასაგრძელებლად.';
export const FILTER_BUDGET_PAUSED_NOTICE_EN =
  'Scanned the latest 300 listings. Click Load More to continue searching.';

const FILTER_EXCHANGE_RATES: Record<string, number> = {
  USD: 1,
  EUR: 0.92,
  GEL: 2.70,
  GBP: 0.79,
  JPY: 156.4,
  CNY: 7.24,
};

const INACTIVE_LISTING_STATUSES = new Set([
  'inactive',
  'deleted',
  'draft',
  'archived',
  'expired',
]);

export function isRealBrowseListingDoc(listing: any): listing is Listing {
  if (!listing || !listing.id) return false;
  if (
    listing.isDemo === true ||
    listing.isSeed === true ||
    listing.isMock === true
  ) {
    return false;
  }
  return true;
}

export function isInactiveBrowseListingDoc(
  listing?: {
    status?: string | null;
    isDeleted?: boolean | null;
    isActive?: boolean | null;
  } | null
): boolean {
  if (!listing) return true;
  if (listing.isDeleted === true || listing.isActive === false) return true;
  const normalizedStatus =
    typeof listing.status === 'string'
      ? listing.status.trim().toLowerCase()
      : '';
  return INACTIVE_LISTING_STATUSES.has(normalizedStatus);
}

export function isListingPriceUnspecified(
  listing?: { priceUnspecified?: unknown } | null
): boolean {
  return listing?.priceUnspecified === true;
}

export function matchesPriceRangeFilter(
  listing: { priceUnspecified?: unknown } | null | undefined,
  convertedPrice: number,
  parsedMinPrice: number | null,
  parsedMaxPrice: number | null
): boolean {
  if (parsedMinPrice === null && parsedMaxPrice === null) {
    return true;
  }
  if (isListingPriceUnspecified(listing)) {
    return false;
  }
  if (parsedMinPrice !== null && convertedPrice < parsedMinPrice) {
    return false;
  }
  if (parsedMaxPrice !== null && convertedPrice > parsedMaxPrice) {
    return false;
  }
  return true;
}

export function compareListingsByPrice(
  a: { listing?: { priceUnspecified?: unknown } | null; convertedPrice: number; createdTime?: number },
  b: { listing?: { priceUnspecified?: unknown } | null; convertedPrice: number; createdTime?: number },
  direction: 'asc' | 'desc'
): number {
  const aUnspecified = isListingPriceUnspecified(a.listing);
  const bUnspecified = isListingPriceUnspecified(b.listing);
  if (aUnspecified !== bUnspecified) {
    return aUnspecified ? 1 : -1;
  }
  if (aUnspecified && bUnspecified) {
    return (b.createdTime ?? 0) - (a.createdTime ?? 0);
  }
  const priceDiff =
    direction === 'asc'
      ? a.convertedPrice - b.convertedPrice
      : b.convertedPrice - a.convertedPrice;
  if (priceDiff !== 0) {
    return priceDiff;
  }
  return (b.createdTime ?? 0) - (a.createdTime ?? 0);
}

function normalizePriceVal(price: unknown): number {
  if (typeof price === 'number') {
    return Number.isFinite(price) && price >= 0 ? price : 0;
  }
  if (typeof price === 'string') {
    const trimmed = price.trim();
    if (!trimmed) return 0;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }
  return 0;
}

function convertCurrencyAmount(price: number, from: string, to: string): number {
  const normFrom = (from || 'USD').trim().toUpperCase();
  const normTo = (to || 'USD').trim().toUpperCase();
  if (normFrom === normTo) return price;
  const inUSD = price / (FILTER_EXCHANGE_RATES[normFrom] || 1);
  return inUSD * (FILTER_EXCHANGE_RATES[normTo] || 1);
}

function roundDisplayPrice(amount: number, currency?: string): number {
  if (!Number.isFinite(amount) || amount < 0) return 0;
  const code = (currency || 'USD').trim().toUpperCase();
  if (code === 'JPY') {
    return Math.round(amount);
  }
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function buildTitlePrefixVariants(rawSearch: string): string[] {
  const cleanTerm = typeof rawSearch === 'string' ? rawSearch.trim() : '';
  if (!cleanTerm) return [];
  const lowerTerm = cleanTerm.toLowerCase();
  const capTerm = cleanTerm.charAt(0).toUpperCase() + cleanTerm.slice(1);
  const upperTerm = cleanTerm.toUpperCase();
  return Array.from(new Set([cleanTerm, lowerTerm, capTerm, upperTerm])).filter(Boolean);
}

export function computeBoundedPrefixQueryLimit(
  prefixQueryCount: number,
  totalPrefixCap: number = PREFIX_SEARCH_TOTAL_READ_CAP,
  perQueryMax: number = PREFIX_SEARCH_PER_QUERY_MAX
): number {
  const safeCount = Math.max(1, Math.floor(prefixQueryCount));
  const safeCap = Math.max(1, Math.floor(totalPrefixCap));
  const safeMax = Math.max(1, Math.floor(perQueryMax));
  return Math.max(1, Math.min(safeMax, Math.floor(safeCap / safeCount)));
}

export interface BrowseFilterCriteria {
  search: string;
  activeCategory: string;
  activeCountry: string;
  activeCity: string;
  activeListingType: 'all' | 'product' | 'service' | 'project';
  parsedMinPrice: number | null;
  parsedMaxPrice: number | null;
  displayCurrency: string;
  precomputedConvertedPrice?: number;
}

export function matchesBrowseFilterCriteria(
  listing: Listing,
  criteria: BrowseFilterCriteria
): boolean {
  if (!isRealBrowseListingDoc(listing)) return false;
  if (isListingSold(listing) || isInactiveBrowseListingDoc(listing)) return false;

  if (criteria.activeListingType !== 'all') {
    if (criteria.activeListingType === 'service') {
      if (!isServiceListing(listing)) return false;
    } else if (criteria.activeListingType === 'project') {
      if (!isProjectListing(listing)) return false;
    } else {
      if (!isPhysicalListing(listing)) return false;
    }
  }

  if (criteria.activeCategory !== 'all' && listing.category !== criteria.activeCategory) {
    return false;
  }

  if (criteria.activeCountry !== 'GLOBAL' && listing.country !== criteria.activeCountry) {
    return false;
  }

  const activeCityLower = criteria.activeCity.trim().toLowerCase();
  if (
    activeCityLower &&
    (!listing.city || !listing.city.toLowerCase().includes(activeCityLower))
  ) {
    return false;
  }

  if (criteria.parsedMinPrice !== null || criteria.parsedMaxPrice !== null) {
    if (isListingPriceUnspecified(listing)) {
      return false;
    }
    const convertedPrice =
      criteria.precomputedConvertedPrice !== undefined
        ? criteria.precomputedConvertedPrice
        : roundDisplayPrice(
            convertCurrencyAmount(
              normalizePriceVal(listing.price),
              listing.currency || 'USD',
              criteria.displayCurrency
            ),
            criteria.displayCurrency
          );

    if (
      !matchesPriceRangeFilter(
        listing,
        convertedPrice,
        criteria.parsedMinPrice,
        criteria.parsedMaxPrice
      )
    ) {
      return false;
    }
  }

  const searchLower = criteria.search.trim().toLowerCase();
  if (searchLower) {
    const matchesAttribute = listing.attributes
      ? Object.values(listing.attributes).some(
          (val) =>
            typeof val !== 'boolean' &&
            val !== null &&
            val !== undefined &&
            String(val).toLowerCase().includes(searchLower)
        )
      : false;
    const titleEn = (listing as { titleEn?: string }).titleEn;
    const matchesSearch =
      (Boolean(listing.title) && listing.title.toLowerCase().includes(searchLower)) ||
      (Boolean(listing.titleGe) && listing.titleGe!.toLowerCase().includes(searchLower)) ||
      (Boolean(titleEn) && titleEn!.toLowerCase().includes(searchLower)) ||
      (Boolean(listing.description) && listing.description.toLowerCase().includes(searchLower)) ||
      (Boolean(listing.descriptionGe) &&
        listing.descriptionGe!.toLowerCase().includes(searchLower)) ||
      (Boolean(listing.sellerName) && listing.sellerName!.toLowerCase().includes(searchLower)) ||
      (Boolean(listing.city) && listing.city!.toLowerCase().includes(searchLower)) ||
      (Boolean(listing.country) && listing.country!.toLowerCase().includes(searchLower)) ||
      matchesAttribute;
    if (!matchesSearch) return false;
  }

  return true;
}

export interface CursorBatchFetchParams<TCursor> {
  cursor: TCursor | null;
  limitCount: number;
}

export interface CursorBatchDoc<TCursor> {
  listing: Listing;
  snapshot: TCursor;
}

export interface CursorBatchFetchResult<TCursor> {
  docs: Array<CursorBatchDoc<TCursor>>;
  rawCount: number;
  lastSnapshot: TCursor | null;
}

export interface PrefixSearchFetchResult {
  docs: Listing[];
  rawCount: number;
}

export interface FilteredScanState<TCursor> {
  cursor: TCursor | null;
  seenIds: Set<string>;
  exhausted: boolean;
  budgetPaused: boolean;
}

export function createInitialFilteredScanState<TCursor>(): FilteredScanState<TCursor> {
  return {
    cursor: null,
    seenIds: new Set<string>(),
    exhausted: false,
    budgetPaused: false,
  };
}

export interface FilteredScanActionParams<TCursor> {
  state: FilteredScanState<TCursor>;
  targetNewMatches: number;
  batchSize?: number;
  maxDocsScanned?: number;
  runPrefixSearch?: (budget: number) => Promise<PrefixSearchFetchResult>;
  fetchBatch: (params: CursorBatchFetchParams<TCursor>) => Promise<CursorBatchFetchResult<TCursor>>;
  matchesListing: (listing: Listing) => boolean;
  isStale?: () => boolean;
}

export interface FilteredScanActionResult<TCursor> {
  items: Listing[];
  matchedCount: number;
  totalDocsScanned: number;
  prefixDocsRead: number;
  cursorDocsScanned: number;
  nextState: FilteredScanState<TCursor>;
  abortedAsStale: boolean;
  hadError: boolean;
  error?: unknown;
}

/**
 * Bounded cursor-based scanner for MarketHub search & secondary filters (B-3.2).
 *
 * Guarantees:
 * - Total Firestore documents read per action (prefix hits + cursor batches) NEVER exceeds `maxDocsScanned` (default 300).
 * - Cursor advances strictly to the last raw Firestore snapshot read, never to a filtered match.
 * - Deduplicates results across prefix queries and cursor batches via `seenIds`.
 * - Distinguishes catalog exhaustion (`exhausted`) from per-action budget pause (`budgetPaused`).
 */
export async function scanFilteredListingsAction<TCursor>(
  params: FilteredScanActionParams<TCursor>
): Promise<FilteredScanActionResult<TCursor>> {
  const batchSize = Math.max(1, params.batchSize ?? SCAN_BATCH_SIZE);
  const maxDocsScanned = Math.max(1, params.maxDocsScanned ?? MAX_DOCS_SCANNED_PER_ACTION);
  const targetNewMatches = Math.max(1, params.targetNewMatches);
  const isStale = params.isStale ?? (() => false);

  const nextSeenIds = new Set<string>(params.state.seenIds);
  let cursor = params.state.cursor;
  let exhausted = params.state.exhausted;
  let budgetPaused = false;

  const discoveredItems: Listing[] = [];
  let matchedCount = 0;
  let prefixDocsRead = 0;
  let cursorDocsScanned = 0;

  if (isStale()) {
    return {
      items: [],
      matchedCount: 0,
      totalDocsScanned: 0,
      prefixDocsRead: 0,
      cursorDocsScanned: 0,
      nextState: {
        cursor,
        seenIds: nextSeenIds,
        exhausted,
        budgetPaused: params.state.budgetPaused,
      },
      abortedAsStale: true,
      hadError: false,
    };
  }

  try {
    if (params.runPrefixSearch) {
      const prefixResult = await params.runPrefixSearch(maxDocsScanned);
      if (isStale()) {
        return {
          items: [],
          matchedCount: 0,
          totalDocsScanned: 0,
          prefixDocsRead: 0,
          cursorDocsScanned: 0,
          nextState: {
            cursor,
            seenIds: nextSeenIds,
            exhausted,
            budgetPaused: params.state.budgetPaused,
          },
          abortedAsStale: true,
          hadError: false,
        };
      }

      const safePrefixRaw = Math.max(
        0,
        Number.isFinite(prefixResult.rawCount)
          ? prefixResult.rawCount
          : prefixResult.docs.length
      );
      prefixDocsRead = safePrefixRaw;

      for (const doc of prefixResult.docs) {
        if (!doc?.id || nextSeenIds.has(doc.id)) continue;
        nextSeenIds.add(doc.id);
        if (params.matchesListing(doc)) {
          discoveredItems.push(doc);
          matchedCount += 1;
        }
      }
    }

    while (!exhausted && matchedCount < targetNewMatches) {
      const totalSoFar = prefixDocsRead + cursorDocsScanned;
      const remainingBudget = maxDocsScanned - totalSoFar;
      if (remainingBudget <= 0) {
        budgetPaused = true;
        break;
      }

      const limitCount = Math.min(batchSize, remainingBudget);
      const batch = await params.fetchBatch({ cursor, limitCount });

      if (isStale()) {
        return {
          items: [],
          matchedCount: 0,
          totalDocsScanned: prefixDocsRead + cursorDocsScanned,
          prefixDocsRead,
          cursorDocsScanned,
          nextState: {
            cursor: params.state.cursor,
            seenIds: new Set<string>(params.state.seenIds),
            exhausted: params.state.exhausted,
            budgetPaused: params.state.budgetPaused,
          },
          abortedAsStale: true,
          hadError: false,
        };
      }

      const rawCount = Math.max(
        0,
        Number.isFinite(batch.rawCount) ? batch.rawCount : batch.docs.length
      );
      cursorDocsScanned += rawCount;

      if (batch.lastSnapshot !== null && batch.lastSnapshot !== undefined) {
        cursor = batch.lastSnapshot;
      } else if (batch.docs.length > 0) {
        cursor = batch.docs[batch.docs.length - 1].snapshot;
      }

      for (const entry of batch.docs) {
        const listing = entry.listing;
        if (!listing?.id || nextSeenIds.has(listing.id)) continue;
        nextSeenIds.add(listing.id);
        if (params.matchesListing(listing)) {
          discoveredItems.push(listing);
          matchedCount += 1;
        }
      }

      if (rawCount < limitCount) {
        exhausted = true;
        budgetPaused = false;
        break;
      }

      if (prefixDocsRead + cursorDocsScanned >= maxDocsScanned) {
        if (matchedCount < targetNewMatches) {
          budgetPaused = true;
        }
        break;
      }
    }

    if (!exhausted && prefixDocsRead + cursorDocsScanned >= maxDocsScanned && matchedCount < targetNewMatches) {
      budgetPaused = true;
    }

    return {
      items: discoveredItems,
      matchedCount,
      totalDocsScanned: prefixDocsRead + cursorDocsScanned,
      prefixDocsRead,
      cursorDocsScanned,
      nextState: {
        cursor,
        seenIds: nextSeenIds,
        exhausted,
        budgetPaused,
      },
      abortedAsStale: false,
      hadError: false,
    };
  } catch (error) {
    return {
      items: discoveredItems,
      matchedCount,
      totalDocsScanned: prefixDocsRead + cursorDocsScanned,
      prefixDocsRead,
      cursorDocsScanned,
      nextState: {
        cursor,
        seenIds: nextSeenIds,
        exhausted: false,
        budgetPaused: false,
      },
      abortedAsStale: false,
      hadError: true,
      error,
    };
  }
}
