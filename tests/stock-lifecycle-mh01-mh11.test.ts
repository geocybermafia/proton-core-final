import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_ORDER_QUANTITY,
  MarketOrderRuleError,
  buildVerifiedOrderPayload,
  cancelOrderInTransaction,
  getAuthoritativeAvailableStock,
  getMaxOrderQuantity,
  placeVerifiedOrderInTransaction,
  validateListingForOrderCreation
} from '../src/lib/marketOrderRules';
import { processOrderUpdatedRestoration } from '../functions/src/index';

const DELETE_SENTINEL = Symbol('FieldValue.delete');
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const REQUEST_TIME = 1700001000;

/**
 * Minimal transactional in-memory store with optimistic concurrency retries
 * mirroring Firestore's serializable transaction retry behavior.
 */
class ConcurrentMemoryStore {
  public docs = new Map<string, Record<string, any>>();
  private versions = new Map<string, number>();

  seed(docPath: string, data: Record<string, any>) {
    this.docs.set(docPath, { ...data });
    this.versions.set(docPath, (this.versions.get(docPath) || 0) + 1);
  }

  get(docPath: string): Record<string, any> | undefined {
    const d = this.docs.get(docPath);
    return d ? { ...d } : undefined;
  }

  collection(name: string) {
    return {
      doc: (id: string) => ({
        path: `${name}/${id}`,
        id
      })
    };
  }

  async runTransaction<T>(fn: (tx: any) => Promise<T>, maxAttempts = 5): Promise<T> {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const readVersions = new Map<string, number>();
      const stagedWrites = new Map<string, Record<string, any>>();

      const tx = {
        get: async (docRef: { path: string; id: string }) => {
          await Promise.resolve(); // yield microtask so concurrent calls interleave realistically
          readVersions.set(docRef.path, this.versions.get(docRef.path) || 0);
          const d = this.docs.get(docRef.path);
          return {
            exists: d !== undefined,
            id: docRef.id,
            data: () => (d ? { ...d } : undefined)
          };
        },
        set: (docRef: { path: string }, data: Record<string, any>) => {
          // Enforce no `undefined` values (matches real Firestore SDK)
          for (const [k, v] of Object.entries(data)) {
            if (v === undefined) {
              throw new Error(`Unsupported field value: undefined (field '${k}')`);
            }
          }
          stagedWrites.set(docRef.path, { ...data });
        },
        update: (docRef: { path: string }, patch: Record<string, any>) => {
          for (const [k, v] of Object.entries(patch)) {
            if (v === undefined) {
              throw new Error(`Unsupported field value: undefined (field '${k}')`);
            }
          }
          const current = stagedWrites.get(docRef.path) ?? this.docs.get(docRef.path);
          if (!current) {
            throw new Error(`Missing document at ${docRef.path}`);
          }
          const next = { ...current };
          for (const [k, v] of Object.entries(patch)) {
            if (v === DELETE_SENTINEL) {
              delete next[k];
            } else {
              next[k] = v;
            }
          }
          stagedWrites.set(docRef.path, next);
        }
      };

      const result = await fn(tx);

      // Optimistic conflict check on all read paths
      let conflict = false;
      for (const [p, ver] of readVersions.entries()) {
        if ((this.versions.get(p) || 0) !== ver) {
          conflict = true;
          break;
        }
      }

      if (conflict) {
        if (attempt === maxAttempts) {
          throw new Error('Transaction contention exceeded max retries');
        }
        continue;
      }

      for (const [p, val] of stagedWrites.entries()) {
        this.docs.set(p, val);
        this.versions.set(p, (this.versions.get(p) || 0) + 1);
      }
      return result;
    }

    throw new Error('Unreachable');
  }
}

// ----------------------------------------------------------------------------
// Deterministic firestore.rules simulator for MH-01 & MH-11
// ----------------------------------------------------------------------------
const isValidId = (id: unknown): boolean =>
  typeof id === 'string' && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);

const getStr = (data: Record<string, any>, key: string, defVal: string): string =>
  key in data && typeof data[key] === 'string' ? data[key] : defVal;

const hasTrackedStock = (data: Record<string, any>): boolean =>
  ('stock' in data && typeof data.stock === 'number' && data.stock >= 0) ||
  ('quantity' in data && typeof data.quantity === 'number' && data.quantity >= 0);

const getAuthoritativeStockRule = (data: Record<string, any>): number | null =>
  'stock' in data && typeof data.stock === 'number'
    ? data.stock
    : ('quantity' in data && typeof data.quantity === 'number' ? data.quantity : null);

const getOrderQtyRule = (data: Record<string, any>): number =>
  'quantity' in data && Number.isInteger(data.quantity) ? data.quantity : 1;

const isUniqueDigitalAssetRule = (data: Record<string, any>): boolean =>
  ['social-accounts', 'youtube-channels', 'digital-projects', 'digital'].includes(
    getStr(data, 'category', '').trim().toLowerCase()
  ) || getStr(data, 'listingType', '').trim().toLowerCase() === 'digital';

const isNonPurchasableRule = (data: Record<string, any>): boolean =>
  ['project-jobs', 'collaboration'].includes(getStr(data, 'category', '').trim().toLowerCase()) ||
  ['job', 'collaboration'].includes(getStr(data, 'listingType', '').trim().toLowerCase());

const isServiceRule = (data: Record<string, any>): boolean =>
  !isUniqueDigitalAssetRule(data) &&
  !isNonPurchasableRule(data) &&
  (
    ['service', 'services', 'rent', 'audience-growth'].includes(getStr(data, 'category', '').trim().toLowerCase()) ||
    ['service', 'project'].includes(getStr(data, 'listingType', '').trim().toLowerCase())
  );

function affectedKeys(existing: Record<string, any>, incoming: Record<string, any>): string[] {
  const keys = new Set([...Object.keys(existing), ...Object.keys(incoming)]);
  const changed: string[] = [];
  for (const k of keys) {
    const inOld = k in existing;
    const inNew = k in incoming;
    if (inOld !== inNew || JSON.stringify(existing[k]) !== JSON.stringify(incoming[k])) {
      changed.push(k);
    }
  }
  return changed;
}

function hasOnly(list: string[], allowed: string[]): boolean {
  return list.every((k) => allowed.includes(k));
}

function evalIsValidOrder(data: Record<string, any>, authUid: string): boolean {
  const keys = Object.keys(data);
  const req = ['listingId', 'buyerId', 'sellerId', 'amount', 'currency', 'itemTitle', 'status', 'createdAt'];
  if (!req.every((k) => k in data)) return false;
  if (keys.length < 8 || keys.length > 16) return false;
  if (data.buyerId !== authUid || data.buyerId === data.sellerId) return false;
  if (typeof data.listingId !== 'string' || data.listingId.length > 128) return false;
  if (typeof data.sellerId !== 'string' || data.sellerId.length > 128) return false;
  if (typeof data.amount !== 'number' || data.amount < 0) return false;
  if ('quantity' in data && (!Number.isInteger(data.quantity) || data.quantity < 1 || data.quantity > 10)) return false;
  if ('unitPrice' in data && (typeof data.unitPrice !== 'number' || data.unitPrice <= 0)) return false;
  if ('stockTracked' in data && typeof data.stockTracked !== 'boolean') return false;
  if ('stockRestored' in data && data.stockRestored !== false) return false;
  if (typeof data.currency !== 'string' || data.currency.length > 10) return false;
  if (typeof data.itemTitle !== 'string' || data.itemTitle.length > 200) return false;
  if (!['pending', 'booked', 'completed'].includes(data.status)) return false;
  if (data.createdAt !== REQUEST_TIME) return false;
  return true;
}

function evalOrderCreateRule(params: {
  orderId: string;
  authUid: string;
  incoming: Record<string, any>;
  listingBefore: Record<string, any>;
  listingAfter: Record<string, any>;
}): boolean {
  const { orderId, authUid, incoming, listingBefore, listingAfter } = params;
  if (!isValidId(orderId) || !evalIsValidOrder(incoming, authUid)) return false;
  if (isNonPurchasableRule(listingBefore)) return false;
  if (typeof listingBefore.price !== 'number' || listingBefore.price <= 0) return false;
  if (listingBefore.status !== 'active') return false;
  if ('isSold' in listingBefore && listingBefore.isSold !== false) return false;
  if ('unitPrice' in incoming && incoming.unitPrice !== listingBefore.price) return false;
  if (incoming.amount !== listingBefore.price * getOrderQtyRule(incoming)) return false;
  if (incoming.currency !== getStr(listingBefore, 'currency', 'USD')) return false;
  if (incoming.sellerId !== listingBefore.sellerId) return false;

  const qty = getOrderQtyRule(incoming);
  if ((!('orderType' in incoming) || incoming.orderType === 'product') && hasTrackedStock(listingBefore)) {
    const beforeStock = getAuthoritativeStockRule(listingBefore)!;
    if (isUniqueDigitalAssetRule(listingBefore) || isServiceRule(listingBefore)) return false;
    if (listingBefore.activeOrderId) return false;
    if (incoming.status !== 'pending' || incoming.stockTracked !== true) return false;
    if (qty < 1 || qty > 10 || qty > beforeStock) return false;
    if (listingAfter.sellerId !== incoming.sellerId) return false;
    if (listingAfter.lastOrderId !== orderId) return false;
    if (typeof listingAfter.stock !== 'number' || listingAfter.stock < 0) return false;
    if (listingAfter.stock !== beforeStock - qty) return false;
    if (listingAfter.stock > 0) {
      return listingAfter.status === 'active' && listingAfter.isSold === false;
    }
    return listingAfter.status === 'sold' && listingAfter.isSold === true && listingAfter.activeOrderId === orderId;
  }

  if ((!('orderType' in incoming) || incoming.orderType === 'product') && !hasTrackedStock(listingBefore)) {
    if ('stockTracked' in incoming && incoming.stockTracked !== false) return false;
    if (qty !== 1) return false;
    return (
      incoming.status === 'pending' &&
      listingAfter.status === 'sold' &&
      listingAfter.isSold === true &&
      listingAfter.activeOrderId === orderId &&
      listingAfter.sellerId === incoming.sellerId
    );
  }

  return false;
}

function evalTrackedListingUpdateRule(params: {
  listingId: string;
  authUid: string;
  existing: Record<string, any>;
  incoming: Record<string, any>;
  ordersBefore: Map<string, Record<string, any>>;
  ordersAfter: Map<string, Record<string, any>>;
}): boolean {
  const { listingId, authUid, existing, incoming, ordersBefore, ordersAfter } = params;
  if (!isValidId(listingId)) return false;
  if (incoming.createdAt !== existing.createdAt) return false;
  if (incoming.sellerId !== existing.sellerId) return false;
  if (incoming.price !== existing.price) return false;
  if (isUniqueDigitalAssetRule(existing) || !hasTrackedStock(existing)) return false;

  const diff = affectedKeys(existing, incoming);

  // Branch 3b: Buyer tracked stock decrement
  const afterOrderId = incoming.lastOrderId;
  const afterOrder = typeof afterOrderId === 'string' ? ordersAfter.get(afterOrderId) : undefined;
  if (
    existing.status === 'active' &&
    (!('isSold' in existing) || existing.isSold === false) &&
    !existing.activeOrderId &&
    !isNonPurchasableRule(existing) &&
    !isServiceRule(existing) &&
    typeof existing.price === 'number' &&
    existing.price > 0 &&
    getStr(incoming, 'currency', 'USD') === getStr(existing, 'currency', 'USD') &&
    typeof incoming.stock === 'number' &&
    incoming.stock >= 0 &&
    hasOnly(diff, ['status', 'isSold', 'activeOrderId', 'stock', 'lastOrderId']) &&
    typeof afterOrderId === 'string' &&
    isValidId(afterOrderId) &&
    Boolean(afterOrder) &&
    afterOrder!.listingId === listingId &&
    afterOrder!.buyerId === authUid &&
    afterOrder!.sellerId === existing.sellerId &&
    afterOrder!.orderType === 'product' &&
    afterOrder!.status === 'pending' &&
    afterOrder!.stockTracked === true &&
    getOrderQtyRule(afterOrder!) >= 1 &&
    getOrderQtyRule(afterOrder!) <= 10 &&
    getOrderQtyRule(afterOrder!) <= getAuthoritativeStockRule(existing)! &&
    (!('unitPrice' in afterOrder!) || afterOrder!.unitPrice === existing.price) &&
    afterOrder!.amount === existing.price * getOrderQtyRule(afterOrder!) &&
    afterOrder!.currency === getStr(existing, 'currency', 'USD') &&
    incoming.stock === getAuthoritativeStockRule(existing)! - getOrderQtyRule(afterOrder!)
  ) {
    if (incoming.stock > 0) {
      return incoming.status === 'active' && incoming.isSold === false && !incoming.activeOrderId;
    }
    return incoming.status === 'sold' && incoming.isSold === true && incoming.activeOrderId === incoming.lastOrderId;
  }

  // Branch 6b: Cancellation stock restoration
  const restoreOrderId = incoming.lastRestoredOrderId;
  const orderBefore = typeof restoreOrderId === 'string' ? ordersBefore.get(restoreOrderId) : undefined;
  const orderAfter = typeof restoreOrderId === 'string' ? ordersAfter.get(restoreOrderId) : undefined;
  if (
    (existing.status === 'active' || existing.status === 'sold') &&
    incoming.status === 'active' &&
    (!('isSold' in incoming) || incoming.isSold === false) &&
    (!('activeOrderId' in incoming) || incoming.activeOrderId === null || (existing.status === 'active' && incoming.activeOrderId === existing.activeOrderId)) &&
    typeof incoming.stock === 'number' &&
    incoming.stock >= 0 &&
    hasOnly(diff, ['stock', 'status', 'isSold', 'activeOrderId', 'lastRestoredOrderId']) &&
    typeof restoreOrderId === 'string' &&
    isValidId(restoreOrderId) &&
    Boolean(orderBefore) &&
    Boolean(orderAfter) &&
    orderBefore!.listingId === listingId &&
    orderBefore!.orderType === 'product' &&
    orderBefore!.stockTracked === true &&
    orderBefore!.sellerId === existing.sellerId &&
    ['pending', 'booked'].includes(orderBefore!.status) &&
    orderBefore!.stockRestored !== true &&
    (authUid === existing.sellerId || authUid === orderBefore!.buyerId) &&
    ['cancelled', 'refunded'].includes(orderAfter!.status) &&
    orderAfter!.stockRestored === true &&
    incoming.stock === getAuthoritativeStockRule(existing)! + getOrderQtyRule(orderBefore!)
  ) {
    return true;
  }

  return false;
}

describe('MH-01 & MH-11 Unified Stock & Cancellation Lifecycle', () => {
  it('getAuthoritativeAvailableStock prefers stock over quantity (including 0) and handles untracked listings', () => {
    assert.equal(getAuthoritativeAvailableStock({ stock: 10, quantity: 3 }), 10);
    assert.equal(getAuthoritativeAvailableStock({ stock: 0, quantity: 5 }), 0);
    assert.equal(getAuthoritativeAvailableStock({ quantity: 7 }), 7);
    assert.equal(getAuthoritativeAvailableStock({}), undefined);
    assert.equal(getAuthoritativeAvailableStock({ stock: null, quantity: null }), undefined);
    assert.equal(getAuthoritativeAvailableStock({ stock: -2 }), 0);

    assert.equal(getMaxOrderQuantity({ stock: 25 }), MAX_ORDER_QUANTITY);
    assert.equal(getMaxOrderQuantity({ stock: 4 }), 4);
    assert.equal(getMaxOrderQuantity({ stock: 0 }), 0);
    assert.equal(getMaxOrderQuantity({ quantity: 6 }), 6);
    assert.equal(getMaxOrderQuantity({}), MAX_ORDER_QUANTITY);
  });

  it('Scenario 1: Stock 10, buy 2 -> stock 8, stays active, no undefined fields, rules allow', async () => {
    const store = new ConcurrentMemoryStore();
    const initialListing = {
      id: 'lst_s1',
      sellerId: 'seller_1',
      title: 'Mechanical Keyboard',
      price: 120,
      currency: 'USD',
      status: 'active',
      listingType: 'product',
      category: 'technics',
      stock: 10,
      createdAt: 1700000000
    };
    store.seed('listings/lst_s1', initialListing);

    const txRes = await store.runTransaction((tx) =>
      placeVerifiedOrderInTransaction({
        tx,
        listingRef: store.collection('listings').doc('lst_s1'),
        newOrderRef: store.collection('orders').doc('ord_s1'),
        orderId: 'ord_s1',
        listingId: 'lst_s1',
        buyerId: 'buyer_1',
        shippingDetails: { phone: '+995599111222', city: 'Tbilisi', address: 'Chavchavadze 1', quantity: 2 },
        createdAt: REQUEST_TIME
      })
    );

    const updatedListing = store.get('listings/lst_s1')!;
    const createdOrder = store.get('orders/ord_s1')!;

    assert.equal(updatedListing.stock, 8);
    assert.equal(updatedListing.status, 'active');
    assert.equal(updatedListing.isSold, false);
    assert.equal('activeOrderId' in updatedListing, false);
    assert.equal(updatedListing.lastOrderId, 'ord_s1');
    assert.equal('activeOrderId' in (txRes.lockUpdate || {}), false);

    assert.equal(createdOrder.quantity, 2);
    assert.equal(createdOrder.unitPrice, 120);
    assert.equal(createdOrder.amount, 240);
    assert.equal(createdOrder.stockTracked, true);

    assert.equal(
      evalOrderCreateRule({
        orderId: 'ord_s1',
        authUid: 'buyer_1',
        incoming: createdOrder,
        listingBefore: initialListing,
        listingAfter: updatedListing
      }),
      true
    );
    assert.equal(
      evalTrackedListingUpdateRule({
        listingId: 'lst_s1',
        authUid: 'buyer_1',
        existing: initialListing,
        incoming: updatedListing,
        ordersBefore: new Map(),
        ordersAfter: new Map([['ord_s1', createdOrder]])
      }),
      true
    );
  });

  it('Scenario 2: Stock 2, buy 2 -> stock 0, status sold, isSold true, activeOrderId set, rules allow', async () => {
    const store = new ConcurrentMemoryStore();
    const initialListing = {
      id: 'lst_s2',
      sellerId: 'seller_1',
      title: 'Studio Headphones',
      price: 90,
      currency: 'USD',
      status: 'active',
      listingType: 'product',
      category: 'music',
      stock: 2,
      createdAt: 1700000000
    };
    store.seed('listings/lst_s2', initialListing);

    await store.runTransaction((tx) =>
      placeVerifiedOrderInTransaction({
        tx,
        listingRef: store.collection('listings').doc('lst_s2'),
        newOrderRef: store.collection('orders').doc('ord_s2'),
        orderId: 'ord_s2',
        listingId: 'lst_s2',
        buyerId: 'buyer_2',
        shippingDetails: { phone: '+995599000999', city: 'Batumi', address: 'Rustaveli 5', quantity: 2 },
        createdAt: REQUEST_TIME
      })
    );

    const updatedListing = store.get('listings/lst_s2')!;
    const createdOrder = store.get('orders/ord_s2')!;

    assert.equal(updatedListing.stock, 0);
    assert.equal(updatedListing.status, 'sold');
    assert.equal(updatedListing.isSold, true);
    assert.equal(updatedListing.activeOrderId, 'ord_s2');
    assert.equal(updatedListing.lastOrderId, 'ord_s2');
    assert.equal(createdOrder.amount, 180);
    assert.equal(createdOrder.stockTracked, true);

    assert.equal(
      evalOrderCreateRule({
        orderId: 'ord_s2',
        authUid: 'buyer_2',
        incoming: createdOrder,
        listingBefore: initialListing,
        listingAfter: updatedListing
      }),
      true
    );
    assert.equal(
      evalTrackedListingUpdateRule({
        listingId: 'lst_s2',
        authUid: 'buyer_2',
        existing: initialListing,
        incoming: updatedListing,
        ordersBefore: new Map(),
        ordersAfter: new Map([['ord_s2', createdOrder]])
      }),
      true
    );
  });

  it('Scenario 3: Stock 2, two buyers concurrently buy 1 each -> both succeed, stock 0, no overselling', async () => {
    const store = new ConcurrentMemoryStore();
    store.seed('listings/lst_s3', {
      id: 'lst_s3',
      sellerId: 'seller_1',
      title: 'USB Microphone',
      price: 75,
      currency: 'USD',
      status: 'active',
      listingType: 'product',
      category: 'technics',
      stock: 2,
      createdAt: 1700000000
    });

    const [resA, resB] = await Promise.all([
      store.runTransaction((tx) =>
        placeVerifiedOrderInTransaction({
          tx,
          listingRef: store.collection('listings').doc('lst_s3'),
          newOrderRef: store.collection('orders').doc('ord_s3_a'),
          orderId: 'ord_s3_a',
          listingId: 'lst_s3',
          buyerId: 'buyer_a',
          shippingDetails: { phone: '+995599000001', city: 'Tbilisi', address: 'St 1', quantity: 1 },
          createdAt: REQUEST_TIME
        })
      ),
      store.runTransaction((tx) =>
        placeVerifiedOrderInTransaction({
          tx,
          listingRef: store.collection('listings').doc('lst_s3'),
          newOrderRef: store.collection('orders').doc('ord_s3_b'),
          orderId: 'ord_s3_b',
          listingId: 'lst_s3',
          buyerId: 'buyer_b',
          shippingDetails: { phone: '+995599000002', city: 'Tbilisi', address: 'St 2', quantity: 1 },
          createdAt: REQUEST_TIME
        })
      )
    ]);

    assert.ok(resA.orderId && resB.orderId);
    const finalListing = store.get('listings/lst_s3')!;
    assert.equal(finalListing.stock, 0);
    assert.equal(finalListing.status, 'sold');
    assert.equal(finalListing.isSold, true);
    assert.equal(store.get('orders/ord_s3_a')?.amount, 75);
    assert.equal(store.get('orders/ord_s3_b')?.amount, 75);
  });

  it('Scenario 4: Stock 1, two buyers concurrently buy 1 each -> strictly one succeeds, one fails', async () => {
    const store = new ConcurrentMemoryStore();
    store.seed('listings/lst_s4', {
      id: 'lst_s4',
      sellerId: 'seller_1',
      title: 'Limited Vinyl',
      price: 50,
      currency: 'USD',
      status: 'active',
      listingType: 'product',
      category: 'music',
      stock: 1,
      createdAt: 1700000000
    });

    const results = await Promise.allSettled([
      store.runTransaction((tx) =>
        placeVerifiedOrderInTransaction({
          tx,
          listingRef: store.collection('listings').doc('lst_s4'),
          newOrderRef: store.collection('orders').doc('ord_s4_a'),
          orderId: 'ord_s4_a',
          listingId: 'lst_s4',
          buyerId: 'buyer_a',
          shippingDetails: { phone: '+995599000001', city: 'Tbilisi', address: 'St 1', quantity: 1 },
          createdAt: REQUEST_TIME
        })
      ),
      store.runTransaction((tx) =>
        placeVerifiedOrderInTransaction({
          tx,
          listingRef: store.collection('listings').doc('lst_s4'),
          newOrderRef: store.collection('orders').doc('ord_s4_b'),
          orderId: 'ord_s4_b',
          listingId: 'lst_s4',
          buyerId: 'buyer_b',
          shippingDetails: { phone: '+995599000002', city: 'Tbilisi', address: 'St 2', quantity: 1 },
          createdAt: REQUEST_TIME
        })
      )
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(
      rejected[0].reason instanceof MarketOrderRuleError &&
      ['ALREADY_SOLD', 'ALREADY_RESERVED', 'OUT_OF_STOCK'].includes(rejected[0].reason.code)
    );
    const finalListing = store.get('listings/lst_s4')!;
    assert.equal(finalListing.stock, 0);
    assert.equal(finalListing.status, 'sold');
  });

  it('Scenario 5 & 6: Order cancellation restores exact quantity (even without shippingDetails & when another order sold out), and replay NEVER double-restores', async () => {
    const store = new ConcurrentMemoryStore();
    store.seed('listings/lst_s5', {
      id: 'lst_s5',
      sellerId: 'seller_1',
      title: 'Ceramic Mug',
      price: 20,
      currency: 'USD',
      status: 'active',
      listingType: 'product',
      category: 'furniture',
      stock: 2,
      createdAt: 1700000000
    });

    // Order A buys 1 without shippingDetails (leaves stock 1, active)
    await store.runTransaction((tx) =>
      placeVerifiedOrderInTransaction({
        tx,
        listingRef: store.collection('listings').doc('lst_s5'),
        newOrderRef: store.collection('orders').doc('ord_s5_a'),
        orderId: 'ord_s5_a',
        listingId: 'lst_s5',
        buyerId: 'buyer_a',
        buyerInstructions: 'Pickup in person',
        shippingDetails: null,
        createdAt: REQUEST_TIME
      })
    );
    assert.equal(store.get('listings/lst_s5')?.stock, 1);
    assert.equal(store.get('listings/lst_s5')?.status, 'active');

    // Order B buys remaining 1 (stock 0, sold, activeOrderId: ord_s5_b)
    await store.runTransaction((tx) =>
      placeVerifiedOrderInTransaction({
        tx,
        listingRef: store.collection('listings').doc('lst_s5'),
        newOrderRef: store.collection('orders').doc('ord_s5_b'),
        orderId: 'ord_s5_b',
        listingId: 'lst_s5',
        buyerId: 'buyer_b',
        shippingDetails: null,
        createdAt: REQUEST_TIME
      })
    );
    assert.equal(store.get('listings/lst_s5')?.stock, 0);
    assert.equal(store.get('listings/lst_s5')?.status, 'sold');

    // Buyer A cancels ord_s5_a (despite activeOrderId being ord_s5_b and shippingDetails omitted)
    const listingBeforeCancelA = store.get('listings/lst_s5')!;
    const orderABeforeCancel = store.get('orders/ord_s5_a')!;

    const cancelA = await store.runTransaction((tx) =>
      cancelOrderInTransaction({
        tx,
        orderRef: store.collection('orders').doc('ord_s5_a'),
        getListingRef: (id) => store.collection('listings').doc(id),
        orderId: 'ord_s5_a',
        callerUid: 'buyer_a',
        deleteSentinel: DELETE_SENTINEL
      })
    );
    assert.equal(cancelA.stockRestored, true);
    assert.equal(cancelA.restoredStock, 1);
    const listingAfterCancelA = store.get('listings/lst_s5')!;
    const orderAAfterCancel = store.get('orders/ord_s5_a')!;
    assert.equal(listingAfterCancelA.stock, 1);
    assert.equal(listingAfterCancelA.status, 'active');
    assert.equal(listingAfterCancelA.isSold, false);
    assert.equal(orderAAfterCancel.stockRestored, true);

    assert.equal(
      evalTrackedListingUpdateRule({
        listingId: 'lst_s5',
        authUid: 'buyer_a',
        existing: listingBeforeCancelA,
        incoming: listingAfterCancelA,
        ordersBefore: new Map([['ord_s5_a', orderABeforeCancel]]),
        ordersAfter: new Map([['ord_s5_a', orderAAfterCancel]])
      }),
      true
    );

    // Replay Cloud Function onOrderUpdated for ord_s5_a -> MUST NOT double-restore!
    const cfReplayA = await processOrderUpdatedRestoration({
      orderId: 'ord_s5_a',
      beforeData: orderABeforeCancel,
      afterData: orderAAfterCancel,
      firestore: store,
      deleteSentinel: DELETE_SENTINEL
    });
    assert.deepEqual(cfReplayA, { restored: false, reason: 'already_restored' });
    assert.equal(store.get('listings/lst_s5')?.stock, 1);

    // Second client cancel attempt fails with ALREADY_CANCELLED
    await assert.rejects(
      store.runTransaction((tx) =>
        cancelOrderInTransaction({
          tx,
          orderRef: store.collection('orders').doc('ord_s5_a'),
          getListingRef: (id) => store.collection('listings').doc(id),
          orderId: 'ord_s5_a',
          callerUid: 'buyer_a',
          deleteSentinel: DELETE_SENTINEL
        })
      ),
      (err: any) => err instanceof MarketOrderRuleError && err.code === 'ALREADY_CANCELLED'
    );

    // Simulate legacy/direct cancel of ord_s5_b without stockRestored -> CF restores +1 once, second CF replay no-ops!
    const orderBBefore = store.get('orders/ord_s5_b')!;
    store.seed('orders/ord_s5_b', { ...orderBBefore, status: 'cancelled' });
    const cfRestoreB1 = await processOrderUpdatedRestoration({
      orderId: 'ord_s5_b',
      beforeData: orderBBefore,
      afterData: { ...orderBBefore, status: 'cancelled' },
      firestore: store,
      deleteSentinel: DELETE_SENTINEL
    });
    assert.deepEqual(cfRestoreB1, { restored: true, reason: 'restored_stock', nextStock: 2 });
    assert.equal(store.get('listings/lst_s5')?.stock, 2);
    assert.equal(store.get('orders/ord_s5_b')?.stockRestored, true);

    const cfRestoreB2 = await processOrderUpdatedRestoration({
      orderId: 'ord_s5_b',
      beforeData: orderBBefore,
      afterData: { ...orderBBefore, status: 'cancelled' },
      firestore: store,
      deleteSentinel: DELETE_SENTINEL
    });
    assert.deepEqual(cfRestoreB2, { restored: false, reason: 'already_restored' });
    assert.equal(store.get('listings/lst_s5')?.stock, 2);
  });

  it('Scenario 7: Deleted listing or seller/type-changed listing handles cancellation restoration safely', async () => {
    const store = new ConcurrentMemoryStore();
    store.seed('orders/ord_deleted_listing', {
      id: 'ord_deleted_listing',
      listingId: 'lst_gone',
      sellerId: 'seller_1',
      buyerId: 'buyer_1',
      orderType: 'product',
      status: 'pending',
      quantity: 2,
      stockTracked: true
    });

    // Listing deleted before cancel -> order still cancels safely without crashing
    const cancelDeleted = await store.runTransaction((tx) =>
      cancelOrderInTransaction({
        tx,
        orderRef: store.collection('orders').doc('ord_deleted_listing'),
        getListingRef: (id) => store.collection('listings').doc(id),
        orderId: 'ord_deleted_listing',
        callerUid: 'buyer_1',
        deleteSentinel: DELETE_SENTINEL
      })
    );
    assert.equal(cancelDeleted.restoredListingId, null);
    assert.equal(cancelDeleted.stockRestored, false);
    assert.equal(store.get('orders/ord_deleted_listing')?.status, 'cancelled');

    const cfDeleted = await processOrderUpdatedRestoration({
      orderId: 'ord_deleted_listing',
      beforeData: { status: 'pending', orderType: 'product', listingId: 'lst_gone', sellerId: 'seller_1', stockTracked: true, quantity: 2 },
      afterData: { status: 'cancelled', orderType: 'product', listingId: 'lst_gone', sellerId: 'seller_1', stockTracked: true, quantity: 2 },
      firestore: store,
      deleteSentinel: DELETE_SENTINEL
    });
    assert.deepEqual(cfDeleted, { restored: false, reason: 'listing_not_found' });

    // Listing seller changed -> refuses to mutate listing
    store.seed('listings/lst_changed_seller', {
      id: 'lst_changed_seller',
      sellerId: 'seller_new_owner',
      status: 'active',
      stock: 5,
      listingType: 'product',
      category: 'technics'
    });
    store.seed('orders/ord_changed_seller', {
      id: 'ord_changed_seller',
      listingId: 'lst_changed_seller',
      sellerId: 'seller_1',
      buyerId: 'buyer_1',
      orderType: 'product',
      status: 'pending',
      quantity: 2,
      stockTracked: true
    });
    const cancelMismatch = await store.runTransaction((tx) =>
      cancelOrderInTransaction({
        tx,
        orderRef: store.collection('orders').doc('ord_changed_seller'),
        getListingRef: (id) => store.collection('listings').doc(id),
        orderId: 'ord_changed_seller',
        callerUid: 'buyer_1',
        deleteSentinel: DELETE_SENTINEL
      })
    );
    assert.equal(cancelMismatch.restoredListingId, null);
    assert.equal(store.get('listings/lst_changed_seller')?.stock, 5);
    assert.equal(store.get('orders/ord_changed_seller')?.status, 'cancelled');
  });

  it('Security invariants: rejects negative stock, wrong amount, arbitrary buyer stock tampering, and double-restore replay', () => {
    const listing = {
      id: 'lst_sec',
      sellerId: 'seller_1',
      price: 100,
      currency: 'USD',
      status: 'active',
      isSold: false,
      listingType: 'product',
      category: 'technics',
      stock: 5,
      createdAt: 1700000000
    };

    // Wrong amount (100 instead of 200 for qty 2)
    assert.equal(
      evalOrderCreateRule({
        orderId: 'ord_bad_amt',
        authUid: 'buyer_1',
        incoming: {
          listingId: 'lst_sec',
          buyerId: 'buyer_1',
          sellerId: 'seller_1',
          amount: 100,
          unitPrice: 100,
          quantity: 2,
          stockTracked: true,
          currency: 'USD',
          itemTitle: 'Item',
          status: 'pending',
          orderType: 'product',
          createdAt: REQUEST_TIME
        },
        listingBefore: listing,
        listingAfter: { ...listing, stock: 3, lastOrderId: 'ord_bad_amt' }
      }),
      false
    );

    // Negative stock
    assert.equal(
      evalTrackedListingUpdateRule({
        listingId: 'lst_sec',
        authUid: 'buyer_1',
        existing: listing,
        incoming: { ...listing, stock: -1, lastOrderId: 'ord_neg' },
        ordersBefore: new Map(),
        ordersAfter: new Map([
          ['ord_neg', {
            listingId: 'lst_sec', buyerId: 'buyer_1', sellerId: 'seller_1',
            amount: 600, unitPrice: 100, quantity: 6, stockTracked: true,
            currency: 'USD', status: 'pending', orderType: 'product'
          }]
        ])
      }),
      false
    );

    // Arbitrary buyer stock edit without order
    assert.equal(
      evalTrackedListingUpdateRule({
        listingId: 'lst_sec',
        authUid: 'buyer_1',
        existing: listing,
        incoming: { ...listing, stock: 999 },
        ordersBefore: new Map(),
        ordersAfter: new Map()
      }),
      false
    );

    // Double-restore replay with already stockRestored: true order
    assert.equal(
      evalTrackedListingUpdateRule({
        listingId: 'lst_sec',
        authUid: 'buyer_1',
        existing: listing,
        incoming: { ...listing, stock: 7, lastRestoredOrderId: 'ord_already' },
        ordersBefore: new Map([
          ['ord_already', {
            listingId: 'lst_sec', buyerId: 'buyer_1', sellerId: 'seller_1',
            quantity: 2, stockTracked: true, status: 'cancelled', stockRestored: true, orderType: 'product'
          }]
        ]),
        ordersAfter: new Map([
          ['ord_already', {
            listingId: 'lst_sec', buyerId: 'buyer_1', sellerId: 'seller_1',
            quantity: 2, stockTracked: true, status: 'cancelled', stockRestored: true, orderType: 'product'
          }]
        ])
      }),
      false
    );

    // Quantity fallback works when `stock` field is absent on listing
    const qtyOnlyListing = {
      id: 'lst_qty_only',
      sellerId: 'seller_1',
      price: 30,
      currency: 'USD',
      status: 'active',
      listingType: 'product',
      category: 'phones',
      quantity: 4,
      createdAt: 1700000000
    };
    const v = validateListingForOrderCreation(qtyOnlyListing, 'buyer_1', 2);
    assert.equal(v.ok, true);
    if (v.ok) {
      const payload = buildVerifiedOrderPayload({
        listingId: 'lst_qty_only',
        freshListing: qtyOnlyListing,
        buyerId: 'buyer_1',
        itemTitle: 'Case',
        validation: v,
        shippingDetails: { phone: '599111', city: 'Tbilisi', address: 'A', quantity: 2 },
        createdAt: REQUEST_TIME
      });
      assert.equal(payload.stockTracked, true);
      assert.equal(payload.unitPrice, 30);
      assert.equal(payload.quantity, 2);
      assert.equal(payload.amount, 60);
      assert.deepEqual(v.buildListingLockUpdate('ord_q1', 2, 4), {
        status: 'active',
        isSold: false,
        stock: 2,
        lastOrderId: 'ord_q1'
      });
    }
  });

  it('Static contract: firestore.rules and all checkout/cancel paths use unified helpers', () => {
    const rulesSrc = fs.readFileSync(RULES_PATH, 'utf8');
    assert.match(rulesSrc, /function hasTrackedStock\(data\)/);
    assert.match(rulesSrc, /function getAuthoritativeStock\(data\)/);
    assert.match(rulesSrc, /function getOrderQty\(data\)/);
    assert.match(rulesSrc, /incoming\(\)\.amount == get\(\/databases\/\$\(database\)\/documents\/listings\/\$\(incoming\(\)\.listingId\)\)\.data\.price \* getOrderQty\(incoming\(\)\)/);
    assert.match(rulesSrc, /Legitimate buyer purchase transition for tracked-stock physical products:/);
    assert.match(rulesSrc, /Legitimate tracked-stock physical product restoration on atomic order cancellation:/);

    const marketHubSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/MarketHub.tsx'), 'utf8');
    assert.match(marketHubSrc, /cancelOrderInTransaction/);
    assert.match(marketHubSrc, /getAuthoritativeAvailableStock/);

    const sellerCtxSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/contexts/SellerContext.tsx'), 'utf8');
    assert.match(sellerCtxSrc, /cancelOrderInTransaction/);

    const clipsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ClipsView.tsx'), 'utf8');
    assert.match(clipsSrc, /getAuthoritativeAvailableStock/);
    assert.match(clipsSrc, /getMaxOrderQuantity/);

    const drawerSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/clips/ClipStoreDrawer.tsx'), 'utf8');
    assert.match(drawerSrc, /maxOrderQuantity/);
    assert.match(drawerSrc, /effectiveMaxQty/);
  });
});
