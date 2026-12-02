import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { auth } from '../src/firebase.js';
import { formatOrderAmountWithCurrency } from '../src/lib/sellerStats.js';
import { deleteListingImagesFromStorage } from '../src/lib/storageUtils.js';
import { createApiApp } from '../src/serverApp.js';

const SUPABASE_LISTINGS_BASE = 'https://ntndwrpruyrttlpjptzf.supabase.co/storage/v1/object/public/listings';

describe('PROTON — Phase 1.5 Security & Financial Cleanup Verification', () => {
  const originalFetch = globalThis.fetch;
  const originalCurrentUserDescriptor = Object.getOwnPropertyDescriptor(auth, 'currentUser');

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalCurrentUserDescriptor) {
      Object.defineProperty(auth, 'currentUser', originalCurrentUserDescriptor);
    } else {
      delete (auth as any).currentUser;
    }
  });

  it('1. NEW-F1 & NEW-F4: SellerContext uses [user?.uid] for ledger listener and clears scoped stale errors safely', async () => {
    const sellerCtxSrc = await fs.readFile(path.resolve('src/contexts/SellerContext.tsx'), 'utf8');

    // NEW-F4: all three subscription effects (including market_ledger) depend on user?.uid
    const ledgerSectionMatch = sellerCtxSrc.match(
      /\/\/ 3\. Real-time Ledger Listener[\s\S]*?return \(\) => \{\s*active = false;\s*unsubLedger\(\);\s*\};\s*\}, (\[[^\]]+\])\);/
    );
    assert.ok(ledgerSectionMatch, 'Ledger useEffect block should exist');
    assert.equal(ledgerSectionMatch[1], '[user?.uid]');
    const uidDepMatches = sellerCtxSrc.match(/\},\s*\[user\?\.uid\]\s*\)/g) || [];
    assert.equal(uidDepMatches.length, 3);

    // NEW-F1: source-scoped error clearing
    assert.equal(sellerCtxSrc.includes("clearScopedError('sellerOrders')"), true);
    assert.equal(sellerCtxSrc.includes("clearScopedError('buyerOrders')"), true);
    assert.equal(sellerCtxSrc.includes("clearScopedError('ledger')"), true);
    assert.equal(sellerCtxSrc.includes("clearScopedError('action')"), true);
    assert.equal(sellerCtxSrc.includes('clearAllErrors()'), true);
  });

  it('2. NEW-F2: CabinetView and MarketHub rely on unified sellerStats and never merge currencies', async () => {
    const [cabinetSrc, marketHubSrc] = await Promise.all([
      fs.readFile(path.resolve('src/components/CabinetView.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/MarketHub.tsx'), 'utf8'),
    ]);

    // CabinetView consumes revenueByCurrency and completedOrderCount directly from useSellerStats()
    assert.equal(cabinetSrc.includes('useSellerStats()'), true);
    assert.equal(cabinetSrc.includes('completedOrderCount'), true);
    assert.equal(cabinetSrc.includes('completedSalesCount'), false);
    assert.equal(cabinetSrc.includes('summary.salesRevenue'), true);

    // MarketHub uses computeSellerStats + deduplicates sellerOrders without convertPrice merging in sellerSalesSummary
    assert.equal(marketHubSrc.includes('computeSellerStats'), true);
    assert.equal(marketHubSrc.includes('deduplicatedSellerOrders'), true);
    const summaryBlockMatch = marketHubSrc.match(/const sellerSalesSummary = useMemo\([\s\S]*?\}, \[.*?\]\);/);
    assert.ok(summaryBlockMatch, 'sellerSalesSummary useMemo block should exist');
    assert.equal(summaryBlockMatch[0].includes('computeSellerStats'), true);
    assert.equal(summaryBlockMatch[0].includes('convertPrice'), false);
    assert.equal(summaryBlockMatch[0].includes('totalRevenueConverted'), false);
  });

  it('3. NEW-F3: Order amount formatting uses actual currency and never prepends hardcoded $ or assumes USD', async () => {
    assert.equal(formatOrderAmountWithCurrency({ amount: 150, currency: 'GEL' }), '150 GEL');
    assert.equal(formatOrderAmountWithCurrency({ amount: 99.5, currency: 'eur' }), '99.50 EUR');
    assert.equal(formatOrderAmountWithCurrency({ amount: 40, currency: 'USD' }), '40 USD');
    assert.equal(formatOrderAmountWithCurrency({ amount: 40 }), '40');
    assert.equal(formatOrderAmountWithCurrency({ amount: 40, currency: '' }), '40');

    const [personasSrc, automationSrc] = await Promise.all([
      fs.readFile(path.resolve('src/components/PersonasView.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/AutomationEngine.tsx'), 'utf8'),
    ]);

    assert.equal(personasSrc.includes('formatOrderAmountWithCurrency(o)'), true);
    assert.equal(personasSrc.includes('$${o.amount}'), false);
    assert.equal(automationSrc.includes('formatOrderAmountWithCurrency(order)'), true);
    assert.equal(automationSrc.includes('$${order.amount}'), false);
  });

  it('4. NEW-F5: Unused executeSecureTransaction and dead types are removed from cloudFunctionsService.ts', async () => {
    const cloudFnSrc = await fs.readFile(path.resolve('src/services/cloudFunctionsService.ts'), 'utf8');
    assert.equal(cloudFnSrc.includes('executeSecureTransaction'), false);
    assert.equal(cloudFnSrc.includes('SecureTransactionParams'), false);
    assert.equal(cloudFnSrc.includes('SecureTransactionResponse'), false);
    assert.equal(cloudFnSrc.includes('verifyStepUpPinCall'), true);
  });

  it('5. C-6 Client: deleteListingImagesFromStorage removes anonymous Supabase fallback, requires auth, and retries once on 401', async () => {
    const storageUtilsSrc = await fs.readFile(path.resolve('src/lib/storageUtils.ts'), 'utf8');
    assert.equal(storageUtilsSrc.includes("supabase.storage.from('listings').remove"), false);

    const uid = 'seller_c6_user';
    const imageUrl = `${SUPABASE_LISTINGS_BASE}/${uid}/product_1.jpg`;

    // A) Unauthenticated (auth.currentUser is null) -> fails closed without calling fetch
    let fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount++;
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }) as typeof fetch;
    Object.defineProperty(auth, 'currentUser', { value: null, configurable: true });

    const unauthRes = await deleteListingImagesFromStorage([imageUrl], uid);
    assert.equal(unauthRes.failed, 1);
    assert.equal(unauthRes.deleted, 0);
    assert.equal(unauthRes.details[0].reason, 'auth_required');
    assert.equal(fetchCount, 0);

    // B) 401 followed by 200 -> refreshes token once with getIdToken(true) and succeeds
    const tokenCalls: boolean[] = [];
    const seenAuthHeaders: string[] = [];
    fetchCount = 0;
    Object.defineProperty(auth, 'currentUser', {
      value: {
        uid,
        getIdToken: async (forceRefresh = false) => {
          tokenCalls.push(forceRefresh);
          return forceRefresh ? 'fresh-token-2' : 'stale-token-1';
        },
      },
      configurable: true,
    });
    globalThis.fetch = (async (_url: any, init?: RequestInit) => {
      fetchCount++;
      const headers = (init?.headers || {}) as Record<string, string>;
      seenAuthHeaders.push(headers.Authorization || headers.authorization || '');
      if (fetchCount === 1) {
        return new Response(JSON.stringify({ error: 'Expired' }), { status: 401 });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }) as typeof fetch;

    const retrySuccessRes = await deleteListingImagesFromStorage([imageUrl], uid);
    assert.equal(retrySuccessRes.deleted, 1);
    assert.equal(retrySuccessRes.failed, 0);
    assert.deepEqual(tokenCalls, [false, true]);
    assert.deepEqual(seenAuthHeaders, ['Bearer stale-token-1', 'Bearer fresh-token-2']);
    assert.equal(fetchCount, 2);

    // C) 401 followed by 401 -> stops after single retry and returns failed
    fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount++;
      return new Response(JSON.stringify({ code: 'auth/invalid-id-token', error: 'Invalid' }), { status: 401 });
    }) as typeof fetch;

    const retryFailRes = await deleteListingImagesFromStorage([imageUrl], uid);
    assert.equal(retryFailRes.failed, 1);
    assert.equal(retryFailRes.deleted, 0);
    assert.equal(retryFailRes.details[0].reason, 'auth/invalid-id-token');
    assert.equal(fetchCount, 2);

    // D) 403 -> does NOT retry and returns failed
    fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount++;
      return new Response(JSON.stringify({ code: 'storage/ownership-mismatch' }), { status: 403 });
    }) as typeof fetch;

    const forbiddenRes = await deleteListingImagesFromStorage([imageUrl], uid);
    assert.equal(forbiddenRes.failed, 1);
    assert.equal(forbiddenRes.details[0].reason, 'storage/ownership-mismatch');
    assert.equal(fetchCount, 1);

    // E) Network error -> returns failed cleanly without fallback
    fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount++;
      throw new Error('network_down');
    }) as typeof fetch;

    const networkErrRes = await deleteListingImagesFromStorage([imageUrl], uid);
    assert.equal(networkErrRes.failed, 1);
    assert.equal(networkErrRes.details[0].reason, 'network_down');
    assert.equal(fetchCount, 1);
  });

  it('6. C-6 Server: /api/storage/delete-listing-image enforces auth, ownership, traversal checks, and service role config', async () => {
    const app = createApiApp({
      verifyIdToken: async (token: string) => (token === 'valid-seller-token' ? { uid: 'seller_c6_user' } : null),
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const prevAltKey = process.env.SUPABASE_SERVICE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SERVICE_KEY;

    try {
      // Unauthenticated -> 401
      const unauth = await originalFetch(`${baseUrl}/api/storage/delete-listing-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: 'seller_c6_user/item.jpg' }),
      });
      assert.equal(unauth.status, 401);

      // Cross-user ownership -> 403
      const crossUser = await originalFetch(`${baseUrl}/api/storage/delete-listing-image`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-seller-token',
        },
        body: JSON.stringify({ path: 'other_user/item.jpg' }),
      });
      assert.equal(crossUser.status, 403);

      // Path traversal & unrecognized URL -> 400
      for (const badTarget of [
        'seller_c6_user/../other_user/item.jpg',
        'seller_c6_user/%2e%2e/other_user/item.jpg',
        'https://evil.example.com/not-a-listing-path/item.jpg',
      ]) {
        const badRes = await originalFetch(`${baseUrl}/api/storage/delete-listing-image`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer valid-seller-token',
          },
          body: JSON.stringify({ path: badTarget }),
        });
        assert.equal(badRes.status, 400);
      }

      // Valid own path with missing service key -> 503 fail-closed
      const missingKeyRes = await originalFetch(`${baseUrl}/api/storage/delete-listing-image`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-seller-token',
        },
        body: JSON.stringify({ path: 'seller_c6_user/item.jpg' }),
      });
      assert.equal(missingKeyRes.status, 503);
    } finally {
      if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
      if (prevAltKey !== undefined) process.env.SUPABASE_SERVICE_KEY = prevAltKey;
      await new Promise<void>((resolve) => server.close(resolve));
    }
  });

  it('7. Section 8: marketListingMeta.ts contains no inline Firebase projectId, dbId, or apiKey literals', async () => {
    const metaSrc = await fs.readFile(path.resolve('src/lib/marketListingMeta.ts'), 'utf8');
    assert.equal(metaSrc.includes('firebase-applet-config.json'), true);
    assert.equal(metaSrc.includes('AIzaSy'), false);
    assert.equal(metaSrc.includes('proton-core-ai'), false);
    assert.equal(metaSrc.includes('ai-studio-01dfb83a-da41-4952-8647-6368b0e05d51'), false);
  });
});
