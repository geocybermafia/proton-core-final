import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  computeSellerStats,
  formatCurrencyBreakdown,
  getOrderTimestamp,
} from '../src/lib/sellerStats';
import type { Listing, Order } from '../src/types';

const require = createRequire(import.meta.url);

describe('Phase 1 Financial Security Cleanup', () => {
  it('1. processSecureTransaction blocks unauthenticated calls and invalid runtime payloads/types', async () => {
    const serverMod = require(path.join(process.cwd(), 'functions/lib/index.js'));
    const { handleProcessSecureTransaction } = serverMod;

    // Unauthenticated
    await assert.rejects(
      handleProcessSecureTransaction(
        { buyerId: 'u1', sellerId: 'u1', amount: 100, itemTitle: 'Test', type: 'PAYOUT' },
        null
      ),
      (err: any) => err?.code === 'unauthenticated'
    );

    // Invalid runtime transaction type (bypassing TypeScript)
    await assert.rejects(
      handleProcessSecureTransaction(
        { buyerId: 'u1', sellerId: 'u1', amount: 100, itemTitle: 'Test', type: 'CREDIT_MINT' },
        { uid: 'u1' }
      ),
      (err: any) => err?.code === 'invalid-argument'
    );

    // Negative / Zero / NaN / Infinity amounts rejected
    for (const badAmount of [-50, 0, NaN, Infinity, -Infinity, '100']) {
      await assert.rejects(
        handleProcessSecureTransaction(
          { buyerId: 'u1', sellerId: 'u2', amount: badAmount, itemTitle: 'Test', type: 'PURCHASE' },
          { uid: 'u1' }
        ),
        (err: any) => err?.code === 'invalid-argument'
      );
    }

    // Impersonated buyerId != callerUid rejected
    await assert.rejects(
      handleProcessSecureTransaction(
        { buyerId: 'victim_uid', sellerId: 'u1', amount: 100, itemTitle: 'Test', type: 'PURCHASE' },
        { uid: 'attacker_uid' }
      ),
      (err: any) => err?.code === 'permission-denied'
    );
  });

  it('2. processSecureTransaction blocks arbitrary DEPOSIT, TRANSFER, PURCHASE, and disabled PAYOUT calls', async () => {
    const serverMod = require(path.join(process.cwd(), 'functions/lib/index.js'));
    const { handleProcessSecureTransaction } = serverMod;

    // Arbitrary self-DEPOSIT blocked
    await assert.rejects(
      handleProcessSecureTransaction(
        { buyerId: 'user_a', sellerId: 'user_a', amount: 500000, itemTitle: 'Fake Topup', type: 'DEPOSIT' },
        { uid: 'user_a' }
      ),
      (err: any) => err?.code === 'permission-denied'
    );

    // Arbitrary self-TRANSFER blocked
    await assert.rejects(
      handleProcessSecureTransaction(
        { buyerId: 'user_a', sellerId: 'user_a', amount: 500000, itemTitle: 'Self Transfer', type: 'TRANSFER' },
        { uid: 'user_a' }
      ),
      (err: any) => err?.code === 'permission-denied'
    );

    // Cross-user TRANSFER blocked
    await assert.rejects(
      handleProcessSecureTransaction(
        { buyerId: 'user_a', sellerId: 'victim_b', amount: 1000, itemTitle: 'Spoof Transfer', type: 'TRANSFER' },
        { uid: 'user_a' }
      ),
      (err: any) => err?.code === 'permission-denied'
    );

    // Arbitrary client PURCHASE (including cross-seller balance inflation) blocked
    await assert.rejects(
      handleProcessSecureTransaction(
        { buyerId: 'user_a', sellerId: 'victim_b', amount: 999999, itemTitle: 'Fake Purchase', type: 'PURCHASE' },
        { uid: 'user_a' }
      ),
      (err: any) => err?.code === 'permission-denied'
    );

    // Default omitted type (defaults to PURCHASE) blocked
    await assert.rejects(
      handleProcessSecureTransaction(
        { buyerId: 'user_a', sellerId: 'victim_b', amount: 100, itemTitle: 'Omitted Type' },
        { uid: 'user_a' }
      ),
      (err: any) => err?.code === 'permission-denied'
    );

    // Disabled PAYOUT blocked
    await assert.rejects(
      handleProcessSecureTransaction(
        { buyerId: 'user_a', sellerId: 'user_a', amount: 50, itemTitle: 'Withdraw', type: 'PAYOUT' },
        { uid: 'user_a' }
      ),
      (err: any) => err?.code === 'failed-precondition'
    );
  });

  it('3. getOrderTimestamp handles Firestore Timestamps (toMillis, toDate, plain seconds), Date, numeric, and ISO formats', () => {
    const fixedMs = Date.UTC(2026, 11, 1, 14, 30, 0);

    assert.equal(getOrderTimestamp(fixedMs), fixedMs);
    assert.equal(getOrderTimestamp(new Date(fixedMs)), fixedMs);
    assert.equal(getOrderTimestamp(new Date(fixedMs).toISOString()), fixedMs);
    assert.equal(getOrderTimestamp({ toMillis: () => fixedMs }), fixedMs);
    assert.equal(getOrderTimestamp({ toDate: () => new Date(fixedMs) }), fixedMs);
    assert.equal(
      getOrderTimestamp({ seconds: Math.floor(fixedMs / 1000), nanoseconds: 500_000_000 }),
      Math.floor(fixedMs / 1000) * 1000 + 500
    );
    assert.equal(getOrderTimestamp(null), 0);
    assert.equal(getOrderTimestamp(undefined), 0);
    assert.equal(getOrderTimestamp('not-a-date'), 0);
  });

  it('4. computeSellerStats keeps currencies separate, deduplicates orders, counts completed only, and computes 5% & 18% estimates accurately', () => {
    const now = new Date(2026, 11, 1, 16, 0, 0);
    const todayTimestamp = {
      seconds: Math.floor(new Date(2026, 11, 1, 10, 0, 0).getTime() / 1000),
      nanoseconds: 0,
    };
    const lastWeekMs = new Date(2026, 10, 20, 10, 0, 0).getTime();

    const listings: Listing[] = [
      {
        id: 'lst-1',
        title: 'AI Bot',
        description: 'Desc',
        price: 100,
        currency: 'USD',
        sellerId: 's1',
        sellerName: 'Seller',
        category: 'digital-projects',
        location: 'Online',
        country: 'GLOBAL',
        city: 'Online',
        createdAt: lastWeekMs,
        status: 'active',
        stock: 2,
      },
    ];

    const orders: Order[] = [
      {
        id: 'ord-usd-1',
        listingId: 'lst-1',
        buyerId: 'b1',
        sellerId: 's1',
        amount: 200,
        currency: 'USD',
        itemTitle: 'Order USD 1',
        status: 'completed',
        createdAt: todayTimestamp,
      },
      // Duplicate ID must NOT be counted twice
      {
        id: 'ord-usd-1',
        listingId: 'lst-1',
        buyerId: 'b1',
        sellerId: 's1',
        amount: 200,
        currency: 'USD',
        itemTitle: 'Order USD 1 Duplicate',
        status: 'completed',
        createdAt: todayTimestamp,
      },
      {
        id: 'ord-gel-1',
        listingId: 'lst-1',
        buyerId: 'b2',
        sellerId: 's1',
        amount: 500,
        currency: 'GEL',
        itemTitle: 'Order GEL 1',
        status: 'completed',
        createdAt: lastWeekMs,
      },
      // Shipped physical order is NOT completed yet -> excluded from Sales Revenue
      {
        id: 'ord-shipped',
        listingId: 'lst-1',
        buyerId: 'b3',
        sellerId: 's1',
        amount: 999,
        currency: 'USD',
        itemTitle: 'Shipped Not Confirmed',
        status: 'shipped',
        createdAt: todayTimestamp,
      },
      // Cancelled order -> excluded
      {
        id: 'ord-cancelled',
        listingId: 'lst-1',
        buyerId: 'b4',
        sellerId: 's1',
        amount: 400,
        currency: 'USD',
        itemTitle: 'Cancelled',
        status: 'cancelled',
        createdAt: todayTimestamp,
      },
    ];

    const stats = computeSellerStats({
      sellerListings: listings,
      sellerOrders: orders,
      now,
    });

    assert.equal(stats.completedOrderCount, 2);
    assert.deepEqual(Object.keys(stats.revenueByCurrency).sort(), ['GEL', 'USD']);

    // USD assertions (today Firestore Timestamp included!)
    assert.equal(stats.revenueByCurrency.USD.salesRevenue, 200);
    assert.equal(stats.revenueByCurrency.USD.todaySalesRevenue, 200);
    assert.equal(stats.revenueByCurrency.USD.platformFeeEstimate, 10); // 5%
    assert.equal(stats.revenueByCurrency.USD.taxReserveEstimate, 36);  // 18%

    // GEL assertions (never merged with USD!)
    assert.equal(stats.revenueByCurrency.GEL.salesRevenue, 500);
    assert.equal(stats.revenueByCurrency.GEL.todaySalesRevenue, 0);
    assert.equal(stats.revenueByCurrency.GEL.platformFeeEstimate, 25); // 5%
    assert.equal(stats.revenueByCurrency.GEL.taxReserveEstimate, 90);  // 18%

    const formatted = formatCurrencyBreakdown(stats.revenueByCurrency, 'salesRevenue');
    assert.match(formatted, /200 USD/);
    assert.match(formatted, /500 GEL/);
  });

  it('5. Payout UI, duplicate MarketHubContext listener, and localStorage ledger fallback are removed', async () => {
    const [commercialHubSrc, sellerCtxSrc, hookStatsSrc, marketHubCtxSrc, mainTsxSrc] = await Promise.all([
      fs.readFile(path.resolve('src/components/CommercialHub.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/contexts/SellerContext.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/hooks/useSellerStats.ts'), 'utf8'),
      fs.readFile(path.resolve('src/contexts/MarketHubContext.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/main.tsx'), 'utf8'),
    ]);

    // CommercialHub checks
    assert.equal(commercialHubSrc.includes('handleWithdraw'), false);
    assert.equal(commercialHubSrc.includes('Initiate Settlement Payout'), false);
    assert.equal(commercialHubSrc.includes('Available Wallet Balance'), false);
    assert.equal(commercialHubSrc.includes('Ready for Payout'), false);
    assert.equal(commercialHubSrc.includes('payoutAmount'), false);
    assert.equal(commercialHubSrc.includes('Sales Revenue'), true);
    assert.equal(commercialHubSrc.includes('Platform Fee Estimate (5%)'), true);
    assert.equal(commercialHubSrc.includes('Tax Reserve Estimate (18%)'), true);
    assert.equal(commercialHubSrc.includes('Order History'), true);
    assert.equal(commercialHubSrc.includes('handleOrderStatusTransition'), true);

    // Unified stats & disabled client ledger writes
    assert.equal(sellerCtxSrc.includes('executeSecureTransaction'), false);
    assert.equal(sellerCtxSrc.includes('computeSellerStats'), true);
    assert.equal(hookStatsSrc.includes('computeSellerStats'), true);

    // MarketHubContext & main.tsx checks (strip comments before checking code identifiers)
    const marketHubCodeOnly = marketHubCtxSrc
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assert.equal(marketHubCodeOnly.includes('firebase/firestore'), false);
    assert.equal(marketHubCodeOnly.includes('onSnapshot'), false);
    assert.equal(marketHubCodeOnly.includes('deleteDoc'), false);
    assert.equal(marketHubCodeOnly.includes('localStorage'), false);
    assert.equal(marketHubCodeOnly.includes('executeSecureTransaction'), false);
    assert.equal(mainTsxSrc.includes('MarketHubProvider'), false);
  });
});
