import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MarketListingCard, type MarketListingCardProps } from '../src/components/market-hub/MarketListingCard';
import type { Listing } from '../src/types';

const baseTheme = {
  card: 'bg-proton-card',
  input: 'bg-proton-bg',
  accent: 'text-proton-accent',
  accentBg: 'bg-proton-accent',
  border: 'border-proton-border',
  muted: 'text-proton-muted',
  text: 'text-proton-text',
  subtext: 'text-proton-text/80',
  tagMuted: 'text-proton-muted/75',
  cardAlt: 'bg-proton-bg/70',
  badgeBg: 'bg-proton-accent/15',
  bgHover: 'hover:bg-proton-accent/10',
  overlay: 'bg-proton-card/95',
};

const baseListing: Listing = {
  id: 'listing-card-test-1',
  title: 'Custom Brand Logo',
  titleGe: 'ბრენდის ლოგოს დიზაინი',
  description: 'Professional vector logo design.',
  price: 150,
  currency: 'USD',
  sellerId: 'seller-123',
  sellerName: 'Nino Studio',
  category: 'design',
  listingType: 'service',
  country: 'GEO',
  city: 'Tbilisi',
  location: 'Tbilisi, Georgia',
  image: 'https://example.com/logo.png',
  images: ['https://example.com/logo.png'],
  status: 'active',
  createdAt: Date.now() - 1000 * 60 * 60 * 24 * 60,
};

const mockTranslations = {
  market: {
    price: 'Price',
    edit_listing: 'Edit',
    categories: {},
  },
};

function renderCard(overrides: Partial<MarketListingCardProps> = {}): string {
  const props: MarketListingCardProps = {
    listing: baseListing,
    idx: 0,
    user: null,
    isAdmin: false,
    language: 'ka',
    t: mockTranslations,
    currentTheme: baseTheme,
    priceMap: new Map([[baseListing.id, 150]]),
    convertPrice: (price) => price,
    displayCurrency: 'USD',
    isFavorite: false,
    toggleFavorite: () => {},
    sellerRating: undefined,
    onSelectListing: () => {},
    onSelectVendor: () => {},
    onStartEdit: () => {},
    onDeleteListing: () => {},
    ...overrides,
  };
  return renderToStaticMarkup(React.createElement(MarketListingCard, props));
}

describe('MarketListingCard — Seller Rating Badge Display', () => {
  test('1. Does NOT render "ახალი" / "New" or rating block when sellerRating is undefined', () => {
    const htmlKa = renderCard({ language: 'ka', sellerRating: undefined });
    assert.equal(htmlKa.includes('data-testid="card-seller-rating"'), false);
    assert.equal(htmlKa.includes('ახალი'), false);

    const htmlEn = renderCard({ language: 'en', sellerRating: undefined });
    assert.equal(htmlEn.includes('data-testid="card-seller-rating"'), false);
    assert.equal(/>New</i.test(htmlEn), false);
  });

  test('2. Does NOT render "ახალი" / "New" or rating block when sellerRating.count === 0', () => {
    const htmlZeroKa = renderCard({ language: 'ka', sellerRating: { avg: 0, count: 0 } });
    assert.equal(htmlZeroKa.includes('data-testid="card-seller-rating"'), false);
    assert.equal(htmlZeroKa.includes('ახალი'), false);

    const htmlZeroEn = renderCard({ language: 'en', sellerRating: { avg: 5, count: 0 } });
    assert.equal(htmlZeroEn.includes('data-testid="card-seller-rating"'), false);
    assert.equal(/>New</i.test(htmlZeroEn), false);
  });

  test('3. Does NOT render rating block for invalid/non-finite sellerRating values', () => {
    for (const badRating of [
      { avg: Number.NaN, count: 3 },
      { avg: 4.5, count: Number.NaN },
      { avg: 0, count: 2 },
      { avg: -1, count: 2 },
      { avg: 4.8, count: -1 },
    ]) {
      const html = renderCard({ language: 'ka', sellerRating: badRating });
      assert.equal(html.includes('data-testid="card-seller-rating"'), false);
      assert.equal(html.includes('ახალი'), false);
    }
  });

  test('4. Renders average rating and review count when genuine sellerRating exists', () => {
    const html = renderCard({ language: 'ka', sellerRating: { avg: 4.85, count: 7 } });
    assert.equal(html.includes('data-testid="card-seller-rating"'), true);
    assert.equal(html.includes('4.9'), true);
    assert.equal(html.includes('(7)'), true);
    assert.equal(html.includes('ახალი'), false);
  });

  test('5. Preserves core card elements and actions across active, favorite, owner, and sold states', () => {
    const htmlActive = renderCard({
      language: 'ka',
      isFavorite: true,
      user: { uid: 'seller-123' },
      sellerRating: undefined,
    });
    assert.ok(htmlActive.includes('ბრენდის ლოგოს დიზაინი'));
    assert.ok(htmlActive.includes('Nino Studio'));
    assert.ok(htmlActive.includes('Tbilisi'));
    assert.ok(htmlActive.includes('USD'));
    assert.ok(htmlActive.includes('aria-pressed="true"'));
    assert.ok(htmlActive.includes('aria-haspopup="menu"'));
    assert.ok(htmlActive.includes('დეტალების ნახვა'));

    const htmlSold = renderCard({
      language: 'ka',
      listing: { ...baseListing, status: 'sold', isSold: true },
      sellerRating: { avg: 5, count: 1 },
    });
    assert.ok(htmlSold.includes('გაყიდულია'));
    assert.ok(htmlSold.includes('data-testid="card-seller-rating"'));
    assert.ok(htmlSold.includes('5.0'));
    assert.ok(htmlSold.includes('(1)'));
  });

  test('6. Source check: MarketListingCard has no "ახალი" fallback and ListingDetailsModal remains untouched', () => {
    const cardSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/market-hub/MarketListingCard.tsx'),
      'utf8'
    );
    assert.equal(cardSrc.includes("'ახალი'"), false);
    assert.equal(cardSrc.includes('"ახალი"'), false);

    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/market-hub/ListingDetailsModal.tsx'),
      'utf8'
    );
    assert.equal(modalSrc.includes("'ახალი გამყიდველი'"), true);
  });
});
