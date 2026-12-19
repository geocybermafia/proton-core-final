import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PRODUCT_CATEGORY_IDS,
  SERVICE_CATEGORY_IDS,
  PROJECT_ASSET_CATEGORY_IDS,
  JOB_CATEGORY_IDS,
  COLLABORATION_CATEGORY_IDS,
} from '../src/lib/listingClassification';
import {
  validateListingForOrderCreation,
  buildVerifiedOrderPayload,
} from '../src/lib/marketOrderRules';

// ============================================================================
// P0 SECURITY VERIFICATION: Service Order Bypass Prevention (firestore.rules)
// ============================================================================
// 1. Static contract & category-list parity checks directly against `firestore.rules`.
// 2. Deterministic rule-engine evaluator mirroring `firestore.rules` `orders` create
//    rules and `isRepeatableServiceOrderListing` across valid & adversarial scenarios.
// 3. Cross-verification with `validateListingForOrderCreation` & `buildVerifiedOrderPayload`.
// Note: Static/unit simulation does NOT replace live Firestore Emulator runs
// (see Suite I in tests/firestore-rules.emulator.test.ts when Java/Emulator is available).

interface RuleAuth {
  uid: string;
}

type ListingDoc = Record<string, any>;
type OrderDoc = Record<string, any>;

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const REQUEST_TIME = 1700000100;

const isValidId = (id: unknown): boolean =>
  typeof id === 'string' && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);

const getStr = (data: Record<string, any>, key: string, defVal: string): string =>
  key in data && typeof data[key] === 'string' ? data[key] : defVal;

const normStr = (data: Record<string, any>, key: string): string =>
  getStr(data, key, '').trim().toLowerCase();

const PRODUCT_CATS = new Set<string>([
  'newyear', 'phones', 'technics', 'family-technic', 'garden', 'furniture',
  'hunting', 'music', 'kids', 'fashion', 'building', 'village', 'animals',
  'sport', 'business', 'book', 'art', 'realestate', 'auto',
]);

const SERVICE_CATS = new Set<string>(['service', 'services', 'rent', 'audience-growth']);

const DIGITAL_ASSET_CATS = new Set<string>([
  'social-accounts', 'youtube-channels', 'digital-projects', 'digital',
]);

const NON_PURCHASABLE_CATS = new Set<string>(['project-jobs', 'collaboration']);

const isUniqueDigitalAssetListingData = (data: ListingDoc): boolean =>
  DIGITAL_ASSET_CATS.has(normStr(data, 'category')) || normStr(data, 'listingType') === 'digital';

const isNonPurchasableListing = (data: ListingDoc): boolean =>
  NON_PURCHASABLE_CATS.has(normStr(data, 'category')) ||
  ['job', 'collaboration'].includes(normStr(data, 'listingType'));

const isProductCategory = (data: ListingDoc): boolean =>
  PRODUCT_CATS.has(normStr(data, 'category'));

const isServiceCategory = (data: ListingDoc): boolean =>
  SERVICE_CATS.has(normStr(data, 'category'));

const isRepeatableServiceOrderListing = (data: ListingDoc): boolean =>
  !isUniqueDigitalAssetListingData(data) &&
  !isNonPurchasableListing(data) &&
  (
    isServiceCategory(data) ||
    (
      !isProductCategory(data) &&
      (
        ['service', 'project'].includes(normStr(data, 'listingType')) ||
        (normStr(data, 'category') === 'project' && normStr(data, 'listingType') !== 'product')
      )
    )
  );

const isValidOrder = (data: OrderDoc, authUid: string): boolean => {
  const keys = Object.keys(data);
  const required = ['listingId', 'buyerId', 'sellerId', 'amount', 'currency', 'itemTitle', 'status', 'createdAt'];
  if (!required.every((k) => k in data)) return false;
  if (keys.length < 8 || keys.length > 16) return false;
  if (data.buyerId !== authUid || data.buyerId === data.sellerId) return false;
  if (typeof data.listingId !== 'string' || data.listingId.length > 128) return false;
  if (typeof data.sellerId !== 'string' || data.sellerId.length > 128) return false;
  if (typeof data.amount !== 'number' || data.amount < 0) return false;
  if (typeof data.currency !== 'string' || data.currency.length > 10) return false;
  if (typeof data.itemTitle !== 'string' || data.itemTitle.length > 200) return false;
  if (typeof data.status !== 'string' || !['pending', 'booked', 'completed'].includes(data.status)) return false;
  if (data.createdAt !== REQUEST_TIME) return false;
  if ('shippingDetails' in data) {
    const s = data.shippingDetails;
    if (
      !s ||
      typeof s !== 'object' ||
      !['phone', 'city', 'address'].every((k) => k in s) ||
      typeof s.phone !== 'string' || s.phone.length > 50 ||
      typeof s.city !== 'string' || s.city.length > 100 ||
      typeof s.address !== 'string' || s.address.length > 500
    ) {
      return false;
    }
  }
  return true;
};

/**
 * Mirrors `match /orders/{orderId}` `allow create` from `firestore.rules`.
 */
function evaluateOrderCreateRule(params: {
  orderId: string;
  auth: RuleAuth | null;
  incoming: OrderDoc;
  listingsBefore: Map<string, ListingDoc>;
  listingsAfter?: Map<string, ListingDoc>;
}): { allowed: boolean; branch?: string } {
  const { orderId, auth, incoming, listingsBefore, listingsAfter = listingsBefore } = params;
  if (!auth) return { allowed: false };
  if (!isValidId(orderId)) return { allowed: false };
  if (!isValidOrder(incoming, auth.uid)) return { allowed: false };

  const listing = listingsBefore.get(incoming.listingId);
  if (!listing) return { allowed: false };
  if (isNonPurchasableListing(listing)) return { allowed: false };
  if (typeof listing.price !== 'number' || listing.price <= 0) return { allowed: false };
  if (listing.status !== 'active') return { allowed: false };
  if ('isSold' in listing && listing.isSold !== false) return { allowed: false };
  if (incoming.amount !== listing.price) return { allowed: false };
  if (incoming.currency !== getStr(listing, 'currency', 'USD')) return { allowed: false };
  if (incoming.sellerId !== listing.sellerId) return { allowed: false };

  const listingAfter = listingsAfter.get(incoming.listingId);
  const noActiveOrderBefore =
    !('activeOrderId' in listing) || listing.activeOrderId === null || listing.activeOrderId === '';

  // Branch 1: Service order (strictly checked against authoritative listing doc)
  if (
    'orderType' in incoming &&
    incoming.orderType === 'service' &&
    isRepeatableServiceOrderListing(listing) &&
    incoming.status === 'booked'
  ) {
    return { allowed: true, branch: 'service_booked' };
  }

  // Branch 2: Unique digital asset order
  if (
    incoming.orderType === 'project' &&
    isUniqueDigitalAssetListingData(listing) &&
    noActiveOrderBefore &&
    incoming.status === 'pending' &&
    Boolean(listingAfter) &&
    listingAfter!.status === 'reserved' &&
    listingAfter!.activeOrderId === orderId &&
    listingAfter!.sellerId === incoming.sellerId
  ) {
    return { allowed: true, branch: 'project_reserved' };
  }

  // Branch 3: Physical product order (strictly excludes service & digital asset listings)
  if (
    (!('orderType' in incoming) || incoming.orderType === 'product') &&
    !isUniqueDigitalAssetListingData(listing) &&
    !isRepeatableServiceOrderListing(listing) &&
    noActiveOrderBefore &&
    incoming.status === 'pending' &&
    Boolean(listingAfter) &&
    listingAfter!.status === 'sold' &&
    listingAfter!.isSold === true &&
    listingAfter!.activeOrderId === orderId &&
    listingAfter!.sellerId === incoming.sellerId
  ) {
    return { allowed: true, branch: 'product_sold_lock' };
  }

  return { allowed: false };
}

describe('P0 Service Order Bypass Prevention (firestore.rules)', () => {
  const sellerUid = 'seller_alice';
  const buyerUid = 'buyer_bob';

  const makeListing = (overrides: Partial<ListingDoc>): ListingDoc => ({
    title: 'Sample Listing',
    price: 200,
    currency: 'USD',
    sellerId: sellerUid,
    category: 'technics',
    listingType: 'product',
    status: 'active',
    isSold: false,
    createdAt: 1700000000,
    ...overrides,
  });

  const makeOrder = (listingId: string, overrides: Partial<OrderDoc> = {}): OrderDoc => ({
    listingId,
    buyerId: buyerUid,
    sellerId: sellerUid,
    amount: 200,
    currency: 'USD',
    itemTitle: 'Sample Listing',
    status: 'booked',
    orderType: 'service',
    createdAt: REQUEST_TIME,
    ...overrides,
  });

  it('0. Static contract: firestore.rules enforces authoritative listing type check and matches listingClassification.ts categories', () => {
    const rulesSrc = fs.readFileSync(RULES_PATH, 'utf8');

    // Helper presence
    assert.match(rulesSrc, /function isProductCategory\(data\)/);
    assert.match(rulesSrc, /function isServiceCategory\(data\)/);
    assert.match(rulesSrc, /function isRepeatableServiceOrderListing\(data\)/);

    // Full category parity with src/lib/listingClassification.ts
    const productFnStart = rulesSrc.indexOf('function isProductCategory(data)');
    const productFnEnd = rulesSrc.indexOf('function isServiceCategory(data)');
    const productFnBody = rulesSrc.slice(productFnStart, productFnEnd);
    for (const cat of PRODUCT_CATEGORY_IDS) {
      assert.ok(productFnBody.includes(`'${cat}'`), `Missing product category '${cat}' in firestore.rules`);
    }

    const serviceFnStart = rulesSrc.indexOf('function isServiceCategory(data)');
    const serviceFnEnd = rulesSrc.indexOf('function isRepeatableServiceOrderListing(data)');
    const serviceFnBody = rulesSrc.slice(serviceFnStart, serviceFnEnd);
    for (const cat of [...SERVICE_CATEGORY_IDS, 'services']) {
      assert.ok(serviceFnBody.includes(`'${cat}'`), `Missing service category '${cat}' in firestore.rules`);
    }

    for (const cat of PROJECT_ASSET_CATEGORY_IDS) {
      assert.ok(rulesSrc.includes(`'${cat}'`), `Missing digital asset category '${cat}' in firestore.rules`);
    }
    for (const cat of [...JOB_CATEGORY_IDS, ...COLLABORATION_CATEGORY_IDS]) {
      assert.ok(rulesSrc.includes(`'${cat}'`), `Missing non-purchasable category '${cat}' in firestore.rules`);
    }

    // Orders create Branch 1 must verify authoritative listing doc, never incoming() listingType/category
    const branch1Start = rulesSrc.indexOf('// 1. Service listings MUST start as \'booked\'');
    const branch2Start = rulesSrc.indexOf('// 2. Project (unique digital asset) listings');
    const branch3Start = rulesSrc.indexOf('// 3. Physical product listings MUST start as \'pending\'');
    assert.notEqual(branch1Start, -1);
    assert.notEqual(branch2Start, -1);
    assert.notEqual(branch3Start, -1);

    const branch1 = rulesSrc.slice(branch1Start, branch2Start);
    assert.match(branch1, /'orderType' in incoming\(\)/);
    assert.match(branch1, /incoming\(\)\.orderType == 'service'/);
    assert.match(
      branch1,
      /isRepeatableServiceOrderListing\(get\(\/databases\/\$\(database\)\/documents\/listings\/\$\(incoming\(\)\.listingId\)\)\.data\)/
    );
    assert.match(branch1, /incoming\(\)\.status == 'booked'/);
    assert.equal(branch1.includes('incoming().listingType'), false);
    assert.equal(branch1.includes('incoming().category'), false);

    // Orders create Branch 3 must exclude repeatable service listings
    const branch3End = rulesSrc.indexOf('allow update:', branch3Start);
    const branch3 = rulesSrc.slice(branch3Start, branch3End);
    assert.match(
      branch3,
      /!isRepeatableServiceOrderListing\(get\(\/databases\/\$\(database\)\/documents\/listings\/\$\(incoming\(\)\.listingId\)\)\.data\)/
    );
  });

  it('1. Real Service Listing + orderType: service is ALLOWED (including legacy variants & app helper parity)', () => {
    const validServices: ListingDoc[] = [
      makeListing({ category: 'service', listingType: 'service' }),
      makeListing({ category: 'services', listingType: 'service' }),
      makeListing({ category: 'rent', listingType: 'service' }),
      makeListing({ category: 'rent', listingType: undefined }),
      makeListing({ category: 'audience-growth', listingType: 'service' }),
      makeListing({ category: 'audience-growth', listingType: 'project' }), // legacy Audience Growth
      makeListing({ category: ' SERVICE ', listingType: 'product' }), // normalized service category wins
      makeListing({ category: 'custom-consulting', listingType: 'service' }), // legacy ambiguous cat
      makeListing({ category: 'other', listingType: 'project' }), // legacy repeatable project service
      makeListing({ category: 'project', listingType: undefined }),
    ];

    validServices.forEach((listing, i) => {
      const listingId = `lst_svc_${i}`;
      const orderId = `ord_svc_${i}`;

      // Verify app-layer order builder produces the exact accepted payload
      const validation = validateListingForOrderCreation({ ...listing, id: listingId }, buyerUid);
      assert.equal(validation.ok, true, `Expected service listing #${i} to validate`);
      if (!validation.ok) return;
      assert.equal(validation.orderType, 'service');
      assert.equal(validation.initialOrderStatus, 'booked');

      const orderPayload = buildVerifiedOrderPayload({
        listingId,
        freshListing: listing,
        buyerId: buyerUid,
        itemTitle: listing.title,
        validation,
        buyerInstructions: 'Please contact via Telegram',
        shippingDetails: null,
        createdAt: REQUEST_TIME,
      });

      const res = evaluateOrderCreateRule({
        orderId,
        auth: { uid: buyerUid },
        incoming: orderPayload,
        listingsBefore: new Map([[listingId, listing]]),
      });
      assert.equal(res.allowed, true, `Service listing #${i} should be allowed`);
      assert.equal(res.branch, 'service_booked');
    });
  });

  it('2. Physical Product Listing + orderType: service is DENIED (all product categories, case variants, ambiguous product)', () => {
    const physicalListings: ListingDoc[] = [
      ...PRODUCT_CATEGORY_IDS.map((category) => makeListing({ category, listingType: 'product' })),
      makeListing({ category: ' TECHNICS ', listingType: 'product' }),
      makeListing({ category: 'Phones', listingType: undefined }),
      makeListing({ category: 'other', listingType: 'product' }),
      makeListing({ category: 'other', listingType: undefined }),
    ];

    physicalListings.forEach((listing, i) => {
      const listingId = `lst_phys_${i}`;
      const res = evaluateOrderCreateRule({
        orderId: `ord_bypass_${i}`,
        auth: { uid: buyerUid },
        incoming: makeOrder(listingId, { orderType: 'service', status: 'booked' }),
        listingsBefore: new Map([[listingId, listing]]),
      });
      assert.equal(
        res.allowed,
        false,
        `Physical listing (${listing.category}/${listing.listingType}) MUST deny orderType='service'`
      );
    });
  });

  it('3. Service Listing + mismatched orderType or status is DENIED', () => {
    const listingId = 'lst_svc_strict';
    const serviceListing = makeListing({ category: 'service', listingType: 'service' });
    const listingsBefore = new Map([[listingId, serviceListing]]);

    // Mismatched orderType = 'product' even if buyer tries to lock listing as sold
    const lockedAfter = new Map([
      [listingId, { ...serviceListing, status: 'sold', isSold: true, activeOrderId: 'ord_bad_1' }],
    ]);
    assert.equal(
      evaluateOrderCreateRule({
        orderId: 'ord_bad_1',
        auth: { uid: buyerUid },
        incoming: makeOrder(listingId, { orderType: 'product', status: 'pending' }),
        listingsBefore,
        listingsAfter: lockedAfter,
      }).allowed,
      false
    );

    // Omitted orderType on service listing
    const omittedOrder = makeOrder(listingId, { status: 'pending' });
    delete omittedOrder.orderType;
    assert.equal(
      evaluateOrderCreateRule({
        orderId: 'ord_bad_2',
        auth: { uid: buyerUid },
        incoming: omittedOrder,
        listingsBefore,
        listingsAfter: new Map([
          [listingId, { ...serviceListing, status: 'sold', isSold: true, activeOrderId: 'ord_bad_2' }],
        ]),
      }).allowed,
      false
    );

    // Mismatched orderType = 'project' on service listing
    assert.equal(
      evaluateOrderCreateRule({
        orderId: 'ord_bad_3',
        auth: { uid: buyerUid },
        incoming: makeOrder(listingId, { orderType: 'project', status: 'pending' }),
        listingsBefore,
        listingsAfter: new Map([
          [listingId, { ...serviceListing, status: 'reserved', activeOrderId: 'ord_bad_3' }],
        ]),
      }).allowed,
      false
    );

    // Valid orderType = 'service' but wrong status ('pending' / 'completed')
    for (const badStatus of ['pending', 'completed']) {
      assert.equal(
        evaluateOrderCreateRule({
          orderId: `ord_bad_st_${badStatus}`,
          auth: { uid: buyerUid },
          incoming: makeOrder(listingId, { orderType: 'service', status: badStatus }),
          listingsBefore,
        }).allowed,
        false
      );
    }
  });

  it('4. Normal Product Order continues to work with atomic sold lock and rejects unlocked/double orders', () => {
    const listingId = 'lst_phys_ok';
    const orderId = 'ord_phys_ok_1';
    const physListing = makeListing({ category: 'technics', listingType: 'product' });
    const listingsBefore = new Map([[listingId, physListing]]);

    // Without atomic lock -> DENIED
    assert.equal(
      evaluateOrderCreateRule({
        orderId,
        auth: { uid: buyerUid },
        incoming: makeOrder(listingId, {
          orderType: 'product',
          status: 'pending',
          shippingDetails: { phone: '+995599000111', city: 'Tbilisi', address: 'Rustaveli 1' },
        }),
        listingsBefore,
        listingsAfter: listingsBefore,
      }).allowed,
      false
    );

    // With atomic sold lock -> ALLOWED
    const lockedAfter = new Map([
      [listingId, { ...physListing, status: 'sold', isSold: true, activeOrderId: orderId }],
    ]);
    const okRes = evaluateOrderCreateRule({
      orderId,
      auth: { uid: buyerUid },
      incoming: makeOrder(listingId, {
        orderType: 'product',
        status: 'pending',
        shippingDetails: { phone: '+995599000111', city: 'Tbilisi', address: 'Rustaveli 1' },
      }),
      listingsBefore,
      listingsAfter: lockedAfter,
    });
    assert.equal(okRes.allowed, true);
    assert.equal(okRes.branch, 'product_sold_lock');

    // Legacy omitted orderType with atomic lock -> ALLOWED
    const legacyOrder = makeOrder(listingId, { status: 'pending' });
    delete legacyOrder.orderType;
    const legacyRes = evaluateOrderCreateRule({
      orderId: 'ord_phys_legacy_2',
      auth: { uid: buyerUid },
      incoming: legacyOrder,
      listingsBefore,
      listingsAfter: new Map([
        [listingId, { ...physListing, status: 'sold', isSold: true, activeOrderId: 'ord_phys_legacy_2' }],
      ]),
    });
    assert.equal(legacyRes.allowed, true);
    assert.equal(legacyRes.branch, 'product_sold_lock');

    // Double-purchase after sold lock (via either product or service) -> DENIED
    assert.equal(
      evaluateOrderCreateRule({
        orderId: 'ord_double_service',
        auth: { uid: 'buyer_charlie' },
        incoming: makeOrder(listingId, { buyerId: 'buyer_charlie', orderType: 'service', status: 'booked' }),
        listingsBefore: lockedAfter,
      }).allowed,
      false
    );
    assert.equal(
      evaluateOrderCreateRule({
        orderId: 'ord_double_product',
        auth: { uid: 'buyer_charlie' },
        incoming: makeOrder(listingId, { buyerId: 'buyer_charlie', orderType: 'product', status: 'pending' }),
        listingsBefore: lockedAfter,
      }).allowed,
      false
    );
  });

  it('5. Forged listingType/category in order payload, tampered product listingType, digital assets, and non-purchasable listings are DENIED', () => {
    const physId = 'lst_phys_forge';
    const physListing = makeListing({ category: 'phones', listingType: 'product' });

    // 5a. Buyer injects forged listingType='service' & category='service' inside order document
    assert.equal(
      evaluateOrderCreateRule({
        orderId: 'ord_forged_fields',
        auth: { uid: buyerUid },
        incoming: makeOrder(physId, {
          orderType: 'service',
          status: 'booked',
          listingType: 'service',
          category: 'service',
        }),
        listingsBefore: new Map([[physId, physListing]]),
      }).allowed,
      false
    );

    // 5b. Product category with tampered listingType='service' or 'project' cannot accept service orders
    for (const badType of ['service', 'project']) {
      const tamperedId = `lst_tampered_${badType}`;
      assert.equal(
        evaluateOrderCreateRule({
          orderId: `ord_tampered_${badType}`,
          auth: { uid: buyerUid },
          incoming: makeOrder(tamperedId, { orderType: 'service', status: 'booked' }),
          listingsBefore: new Map([
            [tamperedId, makeListing({ category: 'phones', listingType: badType })],
          ]),
        }).allowed,
        false
      );
    }

    // 5c. Digital assets (including uppercase case variants) cannot accept service orders
    const digitalAssets: ListingDoc[] = [
      makeListing({ category: 'social-accounts', listingType: 'project' }),
      makeListing({ category: 'youtube-channels', listingType: 'project' }),
      makeListing({ category: 'digital-projects', listingType: 'project' }),
      makeListing({ category: 'digital', listingType: 'digital' }),
      makeListing({ category: ' SOCIAL-ACCOUNTS ', listingType: 'project' }),
      makeListing({ category: 'other', listingType: 'DIGITAL' }),
    ];
    digitalAssets.forEach((listing, i) => {
      const id = `lst_dig_${i}`;
      assert.equal(
        evaluateOrderCreateRule({
          orderId: `ord_dig_svc_${i}`,
          auth: { uid: buyerUid },
          incoming: makeOrder(id, { orderType: 'service', status: 'booked' }),
          listingsBefore: new Map([[id, listing]]),
        }).allowed,
        false
      );
    });

    // 5d. Non-purchasable listings (including uppercase case variants) cannot accept service orders
    const nonPurchasable: ListingDoc[] = [
      makeListing({ category: 'project-jobs', listingType: 'project' }),
      makeListing({ category: 'collaboration', listingType: 'project' }),
      makeListing({ category: ' PROJECT-JOBS ', listingType: 'project' }),
      makeListing({ category: 'other', listingType: 'JOB' }),
      makeListing({ category: 'other', listingType: 'collaboration' }),
    ];
    nonPurchasable.forEach((listing, i) => {
      const id = `lst_np_${i}`;
      assert.equal(
        evaluateOrderCreateRule({
          orderId: `ord_np_svc_${i}`,
          auth: { uid: buyerUid },
          incoming: makeOrder(id, { orderType: 'service', status: 'booked' }),
          listingsBefore: new Map([[id, listing]]),
        }).allowed,
        false
      );
    });
  });
});
