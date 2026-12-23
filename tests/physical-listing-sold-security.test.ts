import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// ============================================================================
// P0 SECURITY VERIFICATION: Physical Listing Sold Status & Order Provenance
// ============================================================================
// 1. Static contract checks directly against `firestore.rules`.
// 2. Deterministic rule-engine evaluator mirroring `firestore.rules` listings
//    & orders rules across all 10 attack & regression scenarios.
// Note: Static/unit simulation does NOT replace live Firestore Emulator runs
// (see tests/firestore-rules.emulator.test.ts when Java/Emulator is available).

interface RuleAuth {
  uid: string;
}

type ListingDoc = Record<string, any>;
type OrderDoc = Record<string, any>;

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');

const isValidId = (id: unknown): boolean =>
  typeof id === 'string' && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);

const getStr = (data: Record<string, any>, key: string, defVal: string): string =>
  key in data && typeof data[key] === 'string' ? data[key] : defVal;

const isUniqueDigitalAssetListingData = (data: Record<string, any>): boolean =>
  ['social-accounts', 'youtube-channels', 'digital-projects', 'digital'].includes(
    getStr(data, 'category', '')
  ) || getStr(data, 'listingType', '') === 'digital';

const isNonPurchasableListing = (data: Record<string, any>): boolean =>
  ['project-jobs', 'collaboration'].includes(getStr(data, 'category', '')) ||
  ['job', 'collaboration'].includes(getStr(data, 'listingType', ''));

const isZeroOrEmptyPriceEligibleListing = (data: Record<string, any>): boolean =>
  isNonPurchasableListing(data) || ('isNegotiable' in data && data.isNegotiable === true);

const isValidListingShape = (data: Record<string, any>): boolean =>
  getStr(data, 'title', '').length <= 200 &&
  'price' in data &&
  typeof data.price === 'number' &&
  (isZeroOrEmptyPriceEligibleListing(data) ? data.price >= 0 : data.price > 0) &&
  (!('priceUnspecified' in data) || typeof data.priceUnspecified === 'boolean') &&
  getStr(data, 'category', '').length <= 50 &&
  getStr(data, 'country', '').length <= 50 &&
  getStr(data, 'city', '').length <= 50 &&
  ['active', 'reserved', 'sold'].includes(getStr(data, 'status', 'active')) &&
  getStr(data, 'description', '').length <= 5000 &&
  getStr(data, 'image', '').length <= 2000000;

function computeAffectedKeys(existing: Record<string, any>, incoming: Record<string, any>): string[] {
  const keys = new Set([...Object.keys(existing), ...Object.keys(incoming)]);
  const changed: string[] = [];
  for (const key of keys) {
    const inOld = key in existing;
    const inNew = key in incoming;
    if (inOld !== inNew || JSON.stringify(existing[key]) !== JSON.stringify(incoming[key])) {
      changed.push(key);
    }
  }
  return changed;
}

function hasOnlyKeys(list: string[], allowed: string[]): boolean {
  return list.every((k) => allowed.includes(k));
}

/**
 * Mirrors `match /listings/{listingId}` `allow update` from `firestore.rules`.
 */
function evaluateListingUpdateRule(params: {
  listingId: string;
  auth: RuleAuth | null;
  existing: ListingDoc;
  incoming: ListingDoc;
  ordersAfter: Map<string, OrderDoc>;
}): { allowed: boolean; branch?: string } {
  const { listingId, auth, existing, incoming, ordersAfter } = params;
  if (!auth) return { allowed: false };
  if (!isValidId(listingId)) return { allowed: false };
  if (incoming.createdAt !== existing.createdAt) return { allowed: false };

  const affected = computeAffectedKeys(existing, incoming);
  const isOwnerSeller = auth.uid === existing.sellerId;

  // Branch 1: Seller full edit
  if (
    isOwnerSeller &&
    isValidListingShape(incoming) &&
    incoming.sellerId === existing.sellerId &&
    !(existing.status === 'sold' && incoming.status === 'active') &&
    !(existing.status === 'reserved' && incoming.status !== 'reserved') &&
    (existing.status !== 'reserved' ||
      (incoming.price === existing.price &&
        getStr(incoming, 'currency', 'USD') === getStr(existing, 'currency', 'USD')))
  ) {
    return { allowed: true, branch: 'seller_full_edit' };
  }

  // Branch 2: Seller status-only toggle
  if (
    isOwnerSeller &&
    hasOnlyKeys(affected, ['status']) &&
    !(existing.status === 'sold' && incoming.status === 'active') &&
    !(existing.status === 'reserved' && incoming.status !== 'reserved')
  ) {
    return { allowed: true, branch: 'seller_status_only' };
  }

  // Branch 3: Hardened buyer purchase transition for physical products (sold state)
  const afterOrderId = incoming.activeOrderId;
  const afterOrder = typeof afterOrderId === 'string' ? ordersAfter.get(afterOrderId) : undefined;
  if (
    existing.status === 'active' &&
    (!('isSold' in existing) || existing.isSold === false) &&
    (!('activeOrderId' in existing) || existing.activeOrderId === null || existing.activeOrderId === '') &&
    !isUniqueDigitalAssetListingData(existing) &&
    !isNonPurchasableListing(existing) &&
    getStr(existing, 'listingType', '') !== 'service' &&
    !['service', 'rent', 'audience-growth'].includes(getStr(existing, 'category', '')) &&
    typeof existing.price === 'number' &&
    existing.price > 0 &&
    incoming.status === 'sold' &&
    incoming.isSold === true &&
    incoming.sellerId === existing.sellerId &&
    incoming.price === existing.price &&
    getStr(incoming, 'currency', 'USD') === getStr(existing, 'currency', 'USD') &&
    incoming.createdAt === existing.createdAt &&
    hasOnlyKeys(affected, ['status', 'isSold', 'activeOrderId']) &&
    typeof incoming.activeOrderId === 'string' &&
    isValidId(incoming.activeOrderId) &&
    Boolean(afterOrder) &&
    afterOrder!.listingId === listingId &&
    afterOrder!.buyerId === auth.uid &&
    afterOrder!.sellerId === existing.sellerId &&
    afterOrder!.amount === existing.price &&
    afterOrder!.currency === getStr(existing, 'currency', 'USD') &&
    afterOrder!.status === 'pending' &&
    afterOrder!.orderType === 'product'
  ) {
    return { allowed: true, branch: 'buyer_physical_purchase' };
  }

  // Branch 4: Digital asset reservation
  if (
    existing.status === 'active' &&
    (!('isSold' in existing) || existing.isSold === false) &&
    (!('activeOrderId' in existing) || existing.activeOrderId === null || existing.activeOrderId === '') &&
    isUniqueDigitalAssetListingData(existing) &&
    incoming.status === 'reserved' &&
    incoming.sellerId === existing.sellerId &&
    incoming.price === existing.price &&
    getStr(incoming, 'currency', 'USD') === getStr(existing, 'currency', 'USD') &&
    incoming.createdAt === existing.createdAt &&
    hasOnlyKeys(affected, ['status', 'activeOrderId']) &&
    typeof incoming.activeOrderId === 'string' &&
    isValidId(incoming.activeOrderId) &&
    Boolean(afterOrder) &&
    afterOrder!.listingId === listingId &&
    afterOrder!.buyerId === auth.uid &&
    afterOrder!.sellerId === existing.sellerId &&
    afterOrder!.amount === existing.price &&
    afterOrder!.currency === getStr(existing, 'currency', 'USD') &&
    afterOrder!.status === 'pending' &&
    afterOrder!.orderType === 'project'
  ) {
    return { allowed: true, branch: 'buyer_digital_reserve' };
  }

  // Branch 5: Digital asset reserved -> sold on seller order completion
  const existingOrder =
    typeof existing.activeOrderId === 'string' ? ordersAfter.get(existing.activeOrderId) : undefined;
  if (
    existing.status === 'reserved' &&
    incoming.status === 'sold' &&
    incoming.isSold === true &&
    auth.uid === existing.sellerId &&
    incoming.sellerId === existing.sellerId &&
    incoming.price === existing.price &&
    incoming.createdAt === existing.createdAt &&
    hasOnlyKeys(affected, ['status', 'isSold', 'activeOrderId']) &&
    'activeOrderId' in existing &&
    typeof existing.activeOrderId === 'string' &&
    isValidId(existing.activeOrderId) &&
    incoming.activeOrderId === existing.activeOrderId &&
    Boolean(existingOrder) &&
    existingOrder!.listingId === listingId &&
    existingOrder!.sellerId === existing.sellerId &&
    existingOrder!.orderType === 'project' &&
    existingOrder!.status === 'completed'
  ) {
    return { allowed: true, branch: 'seller_digital_complete' };
  }

  // Branch 6: Legitimate order cancellation or seller-owned unlinked physical restoration
  if (
    (existing.status === 'sold' || existing.status === 'reserved') &&
    incoming.status === 'active' &&
    (!('isSold' in incoming) || incoming.isSold === false) &&
    (!('activeOrderId' in incoming) || incoming.activeOrderId === null) &&
    incoming.sellerId === existing.sellerId &&
    incoming.price === existing.price &&
    incoming.createdAt === existing.createdAt &&
    hasOnlyKeys(affected, ['status', 'isSold', 'activeOrderId']) &&
    (
      (
        existing.status === 'sold' &&
        !isUniqueDigitalAssetListingData(existing) &&
        (!('activeOrderId' in existing) || existing.activeOrderId === null) &&
        auth.uid === existing.sellerId
      ) ||
      (
        'activeOrderId' in existing &&
        typeof existing.activeOrderId === 'string' &&
        isValidId(existing.activeOrderId) &&
        !(existing.status === 'sold' && isUniqueDigitalAssetListingData(existing)) &&
        Boolean(existingOrder) &&
        existingOrder!.listingId === listingId &&
        (auth.uid === existing.sellerId || auth.uid === existingOrder!.buyerId) &&
        existingOrder!.status === 'cancelled'
      )
    )
  ) {
    return { allowed: true, branch: 'restoration_active' };
  }

  return { allowed: false };
}

describe('P0 Physical Listing Sold-Status Security Remediation', () => {
  const sellerUid = 'seller_alice';
  const buyerUid = 'buyer_bob';
  const strangerUid = 'attacker_charlie';
  const listingId = 'lst_phys_001';

  const baseListing: ListingDoc = {
    id: listingId,
    title: 'Studio Monitor Pair',
    description: 'Clean studio monitors',
    price: 400,
    currency: 'USD',
    sellerId: sellerUid,
    category: 'technics',
    listingType: 'product',
    country: 'Georgia',
    city: 'Tbilisi',
    status: 'active',
    isSold: false,
    image: 'https://example.com/monitors.png',
    createdAt: 1700000000,
  };

  it('0. Static contract: firestore.rules removes !("activeOrderId" in incoming()) bypass and enforces atomic order provenance', () => {
    const rulesSrc = fs.readFileSync(RULES_PATH, 'utf8');

    // Locate the physical product buyer transition block
    const startIdx = rulesSrc.indexOf('// Legitimate buyer purchase transition for physical products (sold state):');
    const endIdx = rulesSrc.indexOf('// Legitimate buyer purchase transition for tracked-stock physical products:');
    assert.notEqual(startIdx, -1, 'Physical purchase block marker must exist in firestore.rules');
    assert.notEqual(endIdx, -1, 'Tracked-stock physical purchase block marker must exist in firestore.rules');

    const physicalBlock = rulesSrc.slice(startIdx, endIdx);

    // Critical bypass MUST be completely absent
    assert.equal(
      physicalBlock.includes("!('activeOrderId' in incoming())"),
      false,
      "Bypass condition !('activeOrderId' in incoming()) must NOT exist in physical purchase rule"
    );

    // Mandatory provenance & integrity guards MUST be present
    assert.match(physicalBlock, /incoming\(\)\.isSold == true/);
    assert.match(physicalBlock, /incoming\(\)\.activeOrderId is string/);
    assert.match(physicalBlock, /isValidId\(incoming\(\)\.activeOrderId\)/);
    assert.match(physicalBlock, /existsAfter\(\/databases\/\$\(database\)\/documents\/orders\/\$\(incoming\(\)\.activeOrderId\)\)/);
    assert.match(physicalBlock, /\.data\.listingId == listingId/);
    assert.match(physicalBlock, /\.data\.buyerId == request\.auth\.uid/);
    assert.match(physicalBlock, /\.data\.sellerId == existing\(\)\.sellerId/);
    assert.match(physicalBlock, /\.data\.amount == existing\(\)\.price/);
    assert.match(physicalBlock, /\.data\.currency == getStr\(existing\(\), 'currency', 'USD'\)/);
    assert.match(physicalBlock, /\.data\.status == 'pending'/);
    assert.match(physicalBlock, /\.data\.orderType == 'product'/);
    assert.match(physicalBlock, /!isNonPurchasableListing\(existing\(\)\)/);
    assert.match(physicalBlock, /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(\['status', 'isSold', 'activeOrderId'\]\)/);
  });

  it('1. Stranger cannot mark another seller active physical listing as sold', () => {
    const res = evaluateListingUpdateRule({
      listingId,
      auth: { uid: strangerUid },
      existing: baseListing,
      incoming: { ...baseListing, status: 'sold', isSold: true },
      ordersAfter: new Map(),
    });
    assert.equal(res.allowed, false);

    const guestRes = evaluateListingUpdateRule({
      listingId,
      auth: null,
      existing: baseListing,
      incoming: { ...baseListing, status: 'sold', isSold: true },
      ordersAfter: new Map(),
    });
    assert.equal(guestRes.allowed, false);
  });

  it('2. Buyer cannot mark physical listing as sold without creating an order (missing, null, or empty activeOrderId)', () => {
    for (const patch of [
      { status: 'sold', isSold: true },
      { status: 'sold' },
      { status: 'sold', isSold: true, activeOrderId: null },
      { status: 'sold', isSold: true, activeOrderId: '' },
    ]) {
      const res = evaluateListingUpdateRule({
        listingId,
        auth: { uid: buyerUid },
        existing: baseListing,
        incoming: { ...baseListing, ...patch },
        ordersAfter: new Map(),
      });
      assert.equal(res.allowed, false);
    }
  });

  it('3 & 4. Forged/invalid activeOrderId and non-existent order are DENIED', () => {
    for (const fakeOrderId of ['ord_does_not_exist', '../bad_path', 'ord with space', '123$%^']) {
      const res = evaluateListingUpdateRule({
        listingId,
        auth: { uid: buyerUid },
        existing: baseListing,
        incoming: { ...baseListing, status: 'sold', isSold: true, activeOrderId: fakeOrderId },
        ordersAfter: new Map(),
      });
      assert.equal(res.allowed, false);
    }
  });

  it('5. Order belonging to a different listing is DENIED', () => {
    const ordersAfter = new Map<string, OrderDoc>([
      [
        'ord_other_listing',
        {
          listingId: 'lst_other_999',
          buyerId: buyerUid,
          sellerId: sellerUid,
          amount: 400,
          currency: 'USD',
          status: 'pending',
          orderType: 'product',
        },
      ],
    ]);

    const res = evaluateListingUpdateRule({
      listingId,
      auth: { uid: buyerUid },
      existing: baseListing,
      incoming: { ...baseListing, status: 'sold', isSold: true, activeOrderId: 'ord_other_listing' },
      ordersAfter,
    });
    assert.equal(res.allowed, false);
  });

  it('6. Order with mismatched sellerId is DENIED', () => {
    const ordersAfter = new Map<string, OrderDoc>([
      [
        'ord_bad_seller',
        {
          listingId,
          buyerId: buyerUid,
          sellerId: strangerUid,
          amount: 400,
          currency: 'USD',
          status: 'pending',
          orderType: 'product',
        },
      ],
    ]);

    const res = evaluateListingUpdateRule({
      listingId,
      auth: { uid: buyerUid },
      existing: baseListing,
      incoming: { ...baseListing, status: 'sold', isSold: true, activeOrderId: 'ord_bad_seller' },
      ordersAfter,
    });
    assert.equal(res.allowed, false);
  });

  it('7. Order with mismatched buyerId (or non-pending status / wrong amount / wrong orderType) is DENIED', () => {
    const mismatchCases: OrderDoc[] = [
      { listingId, buyerId: buyerUid, sellerId: sellerUid, amount: 400, currency: 'USD', status: 'pending', orderType: 'product' }, // tested as strangerUid
      { listingId, buyerId: strangerUid, sellerId: sellerUid, amount: 400, currency: 'USD', status: 'cancelled', orderType: 'product' },
      { listingId, buyerId: strangerUid, sellerId: sellerUid, amount: 400, currency: 'USD', status: 'completed', orderType: 'product' },
      { listingId, buyerId: strangerUid, sellerId: sellerUid, amount: 1, currency: 'USD', status: 'pending', orderType: 'product' },
      { listingId, buyerId: strangerUid, sellerId: sellerUid, amount: 400, currency: 'GEL', status: 'pending', orderType: 'product' },
      { listingId, buyerId: strangerUid, sellerId: sellerUid, amount: 400, currency: 'USD', status: 'pending', orderType: 'service' },
    ];

    mismatchCases.forEach((orderDoc, idx) => {
      const ordersAfter = new Map([[`ord_bad_${idx}`, orderDoc]]);
      const res = evaluateListingUpdateRule({
        listingId,
        auth: { uid: strangerUid },
        existing: baseListing,
        incoming: { ...baseListing, status: 'sold', isSold: true, activeOrderId: `ord_bad_${idx}` },
        ordersAfter,
      });
      assert.equal(res.allowed, false);
    });
  });

  it('8. Disallowed field tampering (price, sellerId, title, extra shadow field, or isSold=false) is DENIED', () => {
    const ordersAfter = new Map<string, OrderDoc>([
      [
        'ord_valid_1',
        {
          listingId,
          buyerId: buyerUid,
          sellerId: sellerUid,
          amount: 400,
          currency: 'USD',
          status: 'pending',
          orderType: 'product',
        },
      ],
    ]);

    for (const illegalPatch of [
      { status: 'sold', isSold: true, activeOrderId: 'ord_valid_1', price: 1 },
      { status: 'sold', isSold: true, activeOrderId: 'ord_valid_1', sellerId: buyerUid },
      { status: 'sold', isSold: true, activeOrderId: 'ord_valid_1', title: 'Hacked Title' },
      { status: 'sold', isSold: true, activeOrderId: 'ord_valid_1', isVerified: true },
      { status: 'sold', isSold: false, activeOrderId: 'ord_valid_1' },
    ]) {
      const res = evaluateListingUpdateRule({
        listingId,
        auth: { uid: buyerUid },
        existing: baseListing,
        incoming: { ...baseListing, ...illegalPatch },
        ordersAfter,
      });
      assert.equal(res.allowed, false);
    }
  });

  it('9. Valid buyer with matching atomic pending product order SUCCEEDS and cancellation restores listing to active', () => {
    const orderId = 'ord_legit_001';
    const ordersAfter = new Map<string, OrderDoc>([
      [
        orderId,
        {
          listingId,
          buyerId: buyerUid,
          sellerId: sellerUid,
          amount: 400,
          currency: 'USD',
          status: 'pending',
          orderType: 'product',
        },
      ],
    ]);

    const purchaseRes = evaluateListingUpdateRule({
      listingId,
      auth: { uid: buyerUid },
      existing: baseListing,
      incoming: { ...baseListing, status: 'sold', isSold: true, activeOrderId: orderId },
      ordersAfter,
    });
    assert.equal(purchaseRes.allowed, true);
    assert.equal(purchaseRes.branch, 'buyer_physical_purchase');

    // Cancellation restores listing back to active
    const soldListing = { ...baseListing, status: 'sold', isSold: true, activeOrderId: orderId };
    const cancelledOrdersAfter = new Map<string, OrderDoc>([
      [orderId, { ...ordersAfter.get(orderId)!, status: 'cancelled' }],
    ]);
    const restoredIncoming = { ...baseListing, status: 'active', isSold: false };
    const restoreRes = evaluateListingUpdateRule({
      listingId,
      auth: { uid: buyerUid },
      existing: soldListing,
      incoming: restoredIncoming,
      ordersAfter: cancelledOrdersAfter,
    });
    assert.equal(restoreRes.allowed, true);
    assert.equal(restoreRes.branch, 'restoration_active');
  });

  it('10. Legitimate seller actions (edit, deactivate/mark sold, reactivate unlinked listing) and non-purchasable protection', () => {
    // Seller full edit
    const editRes = evaluateListingUpdateRule({
      listingId,
      auth: { uid: sellerUid },
      existing: baseListing,
      incoming: { ...baseListing, title: 'Updated Studio Monitor Pair', price: 420 },
      ordersAfter: new Map(),
    });
    assert.equal(editRes.allowed, true);
    assert.equal(editRes.branch, 'seller_full_edit');

    // Seller marks own valid-shape listing sold (matches Branch 1 seller_full_edit first)
    const sellerSoldRes = evaluateListingUpdateRule({
      listingId,
      auth: { uid: sellerUid },
      existing: baseListing,
      incoming: { ...baseListing, status: 'sold' },
      ordersAfter: new Map(),
    });
    assert.equal(sellerSoldRes.allowed, true);
    assert.equal(sellerSoldRes.branch, 'seller_full_edit');

    // Legacy non-negotiable zero-price listing lacking valid shape falls back to Branch 2 seller_status_only
    const legacyListing = {
      id: 'lst_legacy',
      sellerId: sellerUid,
      price: 0,
      status: 'active',
      createdAt: 1700000000,
    };
    const legacySellerSoldRes = evaluateListingUpdateRule({
      listingId: 'lst_legacy',
      auth: { uid: sellerUid },
      existing: legacyListing,
      incoming: { ...legacyListing, status: 'sold' },
      ordersAfter: new Map(),
    });
    assert.equal(legacySellerSoldRes.allowed, true);
    assert.equal(legacySellerSoldRes.branch, 'seller_status_only');

    // Seller reactivates own unlinked sold listing (no activeOrderId)
    const sellerUnlinkedSold = { ...baseListing, status: 'sold', isSold: true };
    const sellerReactivateRes = evaluateListingUpdateRule({
      listingId,
      auth: { uid: sellerUid },
      existing: sellerUnlinkedSold,
      incoming: { ...baseListing, status: 'active', isSold: false },
      ordersAfter: new Map(),
    });
    assert.equal(sellerReactivateRes.allowed, true);
    assert.equal(sellerReactivateRes.branch, 'restoration_active');

    // Buyer CANNOT restore a seller-marked sold listing
    const buyerRestoreAttempt = evaluateListingUpdateRule({
      listingId,
      auth: { uid: buyerUid },
      existing: sellerUnlinkedSold,
      incoming: { ...baseListing, status: 'active', isSold: false },
      ordersAfter: new Map(),
    });
    assert.equal(buyerRestoreAttempt.allowed, false);

    // Service / non-purchasable listings cannot be marked sold by buyers via Branch 3
    for (const nonPhysical of [
      { ...baseListing, listingType: 'service', category: 'service' },
      { ...baseListing, listingType: 'service', category: 'rent' },
      { ...baseListing, listingType: 'project', category: 'audience-growth' },
      { ...baseListing, listingType: 'project', category: 'project-jobs' },
      { ...baseListing, listingType: 'project', category: 'collaboration' },
    ]) {
      const ordersAfter = new Map<string, OrderDoc>([
        [
          'ord_non_phys',
          {
            listingId,
            buyerId: buyerUid,
            sellerId: sellerUid,
            amount: 400,
            currency: 'USD',
            status: 'pending',
            orderType: 'product',
          },
        ],
      ]);
      const res = evaluateListingUpdateRule({
        listingId,
        auth: { uid: buyerUid },
        existing: nonPhysical,
        incoming: { ...nonPhysical, status: 'sold', isSold: true, activeOrderId: 'ord_non_phys' },
        ordersAfter,
      });
      assert.equal(res.allowed, false);
    }
  });
});
