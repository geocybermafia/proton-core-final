import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Listing } from '../src/types';
import {
  compareListingsByPrice,
  isListingPriceUnspecified,
  matchesBrowseFilterCriteria,
  matchesPriceRangeFilter,
  type BrowseFilterCriteria,
} from '../src/lib/marketFilteredSearch';

function makeListing(overrides: Partial<Listing> = {}): Listing {
  return {
    id: overrides.id ?? 'list-1',
    title: overrides.title ?? 'Sample Listing',
    titleGe: overrides.titleGe ?? 'სატესტო განცხადება',
    description: overrides.description ?? 'Description',
    price: overrides.price ?? 100,
    currency: overrides.currency ?? 'GEL',
    sellerId: overrides.sellerId ?? 'seller-1',
    sellerName: overrides.sellerName ?? 'Seller',
    category: overrides.category ?? 'technics',
    location: overrides.location ?? 'Tbilisi, GEO',
    country: overrides.country ?? 'GEO',
    city: overrides.city ?? 'Tbilisi',
    image: overrides.image ?? '',
    images: overrides.images ?? [],
    status: overrides.status ?? 'active',
    listingType: overrides.listingType ?? 'product',
    createdAt: overrides.createdAt ?? 1_700_000_000_000,
    ...overrides,
  };
}

function baseCriteria(overrides: Partial<BrowseFilterCriteria> = {}): BrowseFilterCriteria {
  return {
    search: '',
    activeCategory: 'all',
    activeCountry: 'GLOBAL',
    activeCity: '',
    activeListingType: 'all',
    parsedMinPrice: null,
    parsedMaxPrice: null,
    displayCurrency: 'GEL',
    ...overrides,
  };
}

describe('PROTON MarketHub — MED-01 Price Filtering & Sorting for priceUnspecified', () => {
  it('1. isListingPriceUnspecified returns true strictly when priceUnspecified === true', () => {
    assert.equal(isListingPriceUnspecified({ priceUnspecified: true }), true);
    assert.equal(isListingPriceUnspecified({ priceUnspecified: false }), false);
    assert.equal(isListingPriceUnspecified({ priceUnspecified: undefined }), false);
    assert.equal(isListingPriceUnspecified({ priceUnspecified: 'true' }), false);
    assert.equal(isListingPriceUnspecified({}), false);
    assert.equal(isListingPriceUnspecified(null), false);
    assert.equal(isListingPriceUnspecified(undefined), false);
  });

  it('2. keeps priceUnspecified, real zero (0), and positive listings when no price filter is active', () => {
    const unspecified = makeListing({ id: 'u1', price: 0, priceUnspecified: true, isNegotiable: true });
    const realZero = makeListing({ id: 'z1', price: 0, priceUnspecified: false, category: 'project-jobs', listingType: 'project' });
    const positive = makeListing({ id: 'p1', price: 250, priceUnspecified: false });

    const criteria = baseCriteria();
    assert.equal(matchesBrowseFilterCriteria(unspecified, criteria), true);
    assert.equal(matchesBrowseFilterCriteria(realZero, criteria), true);
    assert.equal(matchesBrowseFilterCriteria(positive, criteria), true);
  });

  it('3. excludes priceUnspecified: true when maxPrice is set (e.g. 500 GEL) while keeping real 0 GEL', () => {
    const unspecified = makeListing({ id: 'u1', price: 0, priceUnspecified: true, isNegotiable: true });
    const realZeroExplicit = makeListing({ id: 'z1', price: 0, priceUnspecified: false, category: 'project-jobs', listingType: 'project' });
    const realZeroLegacy = makeListing({ id: 'z2', price: 0, category: 'collaboration', listingType: 'project' });
    const inRange = makeListing({ id: 'p1', price: 500, priceUnspecified: false });
    const aboveRange = makeListing({ id: 'p2', price: 501, priceUnspecified: false });

    const criteria = baseCriteria({ parsedMaxPrice: 500 });
    assert.equal(matchesBrowseFilterCriteria(unspecified, criteria), false);
    assert.equal(matchesBrowseFilterCriteria(realZeroExplicit, criteria), true);
    assert.equal(matchesBrowseFilterCriteria(realZeroLegacy, criteria), true);
    assert.equal(matchesBrowseFilterCriteria(inRange, criteria), true);
    assert.equal(matchesBrowseFilterCriteria(aboveRange, criteria), false);
  });

  it('4. excludes priceUnspecified: true when minPrice is 0 (or minPrice=0, maxPrice=0) while keeping real 0', () => {
    const unspecified = makeListing({ id: 'u1', price: 0, priceUnspecified: true });
    const realZero = makeListing({ id: 'z1', price: 0, priceUnspecified: false });
    const positive = makeListing({ id: 'p1', price: 100, priceUnspecified: false });

    assert.equal(matchesBrowseFilterCriteria(unspecified, baseCriteria({ parsedMinPrice: 0 })), false);
    assert.equal(matchesBrowseFilterCriteria(realZero, baseCriteria({ parsedMinPrice: 0 })), true);
    assert.equal(matchesBrowseFilterCriteria(positive, baseCriteria({ parsedMinPrice: 0 })), true);

    assert.equal(matchesBrowseFilterCriteria(unspecified, baseCriteria({ parsedMinPrice: 0, parsedMaxPrice: 0 })), false);
    assert.equal(matchesBrowseFilterCriteria(realZero, baseCriteria({ parsedMinPrice: 0, parsedMaxPrice: 0 })), true);
    assert.equal(matchesBrowseFilterCriteria(positive, baseCriteria({ parsedMinPrice: 0, parsedMaxPrice: 0 })), false);
  });

  it('5. excludes priceUnspecified: true even if legacy document carries a non-zero numeric price', () => {
    const legacyUnspecified = makeListing({ id: 'u-legacy', price: 200, priceUnspecified: true });
    assert.equal(matchesPriceRangeFilter(legacyUnspecified, 200, 100, 500), false);
    assert.equal(
      matchesBrowseFilterCriteria(
        legacyUnspecified,
        baseCriteria({ parsedMinPrice: 100, parsedMaxPrice: 500, precomputedConvertedPrice: 200 })
      ),
      false
    );
  });

  it('6. handles currency conversion alongside priceUnspecified exclusion', () => {
    const unspecifiedUsd = makeListing({ id: 'u-usd', price: 0, currency: 'USD', priceUnspecified: true });
    const pricedUsd = makeListing({ id: 'p-usd', price: 100, currency: 'USD', priceUnspecified: false }); // 270 GEL at 2.70
    const criteria = baseCriteria({ parsedMinPrice: 250, parsedMaxPrice: 300, displayCurrency: 'GEL' });

    assert.equal(matchesBrowseFilterCriteria(unspecifiedUsd, criteria), false);
    assert.equal(matchesBrowseFilterCriteria(pricedUsd, criteria), true);
  });

  it('7. compareListingsByPrice (asc) keeps real 0 first and places priceUnspecified at the very end (newest first)', () => {
    const items = [
      { id: 'u-old', listing: { priceUnspecified: true }, convertedPrice: 0, createdTime: 100 },
      { id: 'p-200', listing: { priceUnspecified: false }, convertedPrice: 200, createdTime: 50 },
      { id: 'u-new', listing: { priceUnspecified: true }, convertedPrice: 0, createdTime: 300 },
      { id: 'z-0', listing: { priceUnspecified: false }, convertedPrice: 0, createdTime: 10 },
      { id: 'p-50-old', listing: { priceUnspecified: false }, convertedPrice: 50, createdTime: 20 },
      { id: 'p-50-new', listing: { priceUnspecified: false }, convertedPrice: 50, createdTime: 80 },
      { id: 'u-nonzero', listing: { priceUnspecified: true }, convertedPrice: 15, createdTime: 200 },
    ];

    const sorted = [...items].sort((a, b) => compareListingsByPrice(a, b, 'asc'));
    assert.deepEqual(
      sorted.map((x) => x.id),
      ['z-0', 'p-50-new', 'p-50-old', 'p-200', 'u-new', 'u-nonzero', 'u-old']
    );
  });

  it('8. compareListingsByPrice (desc) orders high -> low -> real 0 and places priceUnspecified at the very end (newest first)', () => {
    const items = [
      { id: 'u-old', listing: { priceUnspecified: true }, convertedPrice: 0, createdTime: 100 },
      { id: 'z-0', listing: { priceUnspecified: false }, convertedPrice: 0, createdTime: 10 },
      { id: 'p-50', listing: { priceUnspecified: false }, convertedPrice: 50, createdTime: 40 },
      { id: 'u-high-legacy', listing: { priceUnspecified: true }, convertedPrice: 9999, createdTime: 250 },
      { id: 'p-200', listing: { priceUnspecified: false }, convertedPrice: 200, createdTime: 50 },
    ];

    const sorted = [...items].sort((a, b) => compareListingsByPrice(a, b, 'desc'));
    assert.deepEqual(
      sorted.map((x) => x.id),
      ['p-200', 'p-50', 'z-0', 'u-high-legacy', 'u-old']
    );
  });

  it('9. MarketHub.tsx uses shared matchesPriceRangeFilter and compareListingsByPrice helpers in filteredListings', () => {
    const marketHubPath = path.resolve(process.cwd(), 'src/components/MarketHub.tsx');
    const src = fs.readFileSync(marketHubPath, 'utf8');

    assert.ok(src.includes('matchesPriceRangeFilter(l, convertedPrice, parsedMinPrice, parsedMaxPrice)'));
    assert.ok(src.includes('compareListingsByPrice('));
    assert.ok(src.includes("'asc'"));
    assert.ok(src.includes("'desc'"));
  });
});
