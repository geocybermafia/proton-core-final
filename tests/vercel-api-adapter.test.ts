import { describe, it } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import app, { createApiApp } from '../src/serverApp.js';
import vercelHandler from '../api/index.js';
import {
  AnalyticsConfigError,
  MarketAnalyticsService,
  getAdminFirestoreInstance,
  isAdminCredentialsError,
  parseServiceAccountJson,
  resetAdminFirestoreCacheForTests,
} from '../src/lib/analyticsServer.js';

describe('Vercel API Adapter & Shared ServerApp Suite', () => {
  function makeRequest(
    handler: (req: any, res: any) => any,
    options: {
      method: string;
      path: string;
      headers?: Record<string, string>;
      body?: any;
      inspectReq?: (req: http.IncomingMessage) => void;
    }
  ): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: any }> {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        const result = handler(req, res);
        if (options.inspectReq) {
          options.inspectReq(req);
        }
        return result;
      });

      server.listen(0, '127.0.0.1', () => {
        const port = (server.address() as any).port;
        const postData = options.body !== undefined ? JSON.stringify(options.body) : undefined;
        const reqHeaders: Record<string, string> = {
          ...(options.headers || {})
        };
        if (postData) {
          reqHeaders['Content-Type'] = 'application/json';
          reqHeaders['Content-Length'] = Buffer.byteLength(postData).toString();
        }

        const req = http.request({
          hostname: '127.0.0.1',
          port,
          path: options.path,
          method: options.method,
          headers: reqHeaders,
        }, (res) => {
          let data = '';
          res.on('data', chunk => { data += chunk; });
          res.on('end', () => {
            server.close();
            let parsedBody = data;
            try {
              parsedBody = JSON.parse(data);
            } catch {}
            resolve({
              status: res.statusCode || 500,
              headers: res.headers,
              body: parsedBody
            });
          });
        });

        req.on('error', (err) => {
          server.close();
          reject(err);
        });

        if (postData) {
          req.write(postData);
        }
        req.end();
      });
    });
  }

  it('1. GET /api/health returns 200 OK without exposing server secret configuration indicators', async () => {
    const res = await makeRequest(app, { method: 'GET', path: '/api/health' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.status, 'ok');
    assert.ok(res.body.timestamp);
    assert.ok(res.body.environment);
    assert.ok(['vercel', 'server'].includes(res.body.environment.platform));
    assert.strictEqual('supabaseServiceRoleKey' in res.body.environment, false);
    assert.strictEqual('geminiApiKey' in res.body.environment, false);
    assert.strictEqual(res.body.environment.supabaseServiceRoleKey, undefined);
    assert.strictEqual(res.body.environment.geminiApiKey, undefined);
    // Verify no secret value is leaked
    const jsonStr = JSON.stringify(res.body);
    assert.strictEqual(jsonStr.includes('eyJ'), false);
    assert.strictEqual(jsonStr.includes('AIza'), false);
  });

  it('2. GET /health (un-prefixed rewrite alias) returns 200 OK', async () => {
    const res = await makeRequest(app, { method: 'GET', path: '/health' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.status, 'ok');
  });

  it('3. POST /api/storage/upload-listing-image without token rejects with 401 Unauthorized (NOT 404)', async () => {
    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/storage/upload-listing-image',
      body: { image: 'data:image/jpeg;base64,123' }
    });
    assert.strictEqual(res.status, 401);
    assert.match(res.body.error, /Missing or invalid Authorization/);
  });

  it('4. POST /api/storage/upload-listing-image with invalid token rejects with 401 Unauthorized', async () => {
    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/storage/upload-listing-image',
      headers: { 'Authorization': 'Bearer INVALID_FORGED_TOKEN' },
      body: { image: 'data:image/jpeg;base64,123' }
    });
    assert.strictEqual(res.status, 401);
    assert.match(res.body.error, /Invalid or expired Firebase/);
  });

  it('5. POST /api/gemini rejects unauthenticated calls with 401 and returns 400 Bad Request on unknown action when authenticated (NOT 404)', async () => {
    const unauthRes = await makeRequest(app, {
      method: 'POST',
      path: '/api/gemini',
      body: { action: 'unknownTestRoute' }
    });
    assert.strictEqual(unauthRes.status, 401);

    const authApp = createApiApp({
      verifyIdToken: async (token) => (token === 'valid-adapter-token' ? { uid: 'adapter_user' } : null),
    });
    const authRes = await makeRequest(authApp, {
      method: 'POST',
      path: '/api/gemini',
      headers: { Authorization: 'Bearer valid-adapter-token' },
      body: { action: 'unknownTestRoute' }
    });
    assert.strictEqual(authRes.status, 400);
  });

  it('6. Vercel Handler entry point (api/index.js) processes /api/health successfully', async () => {
    const res = await makeRequest(vercelHandler, {
      method: 'GET',
      path: '/api/health'
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.status, 'ok');
  });

  it('7. Vercel Handler entry point processes rewrites using x-matched-path header', async () => {
    // Simulating Vercel rewriting /api/storage/upload-listing-image to /api
    const res = await makeRequest(vercelHandler, {
      method: 'POST',
      path: '/api',
      headers: {
        'x-matched-path': '/api/storage/upload-listing-image'
      },
      body: { image: 'data:image/jpeg;base64,123' }
    });
    // Should be routed to /api/storage/upload-listing-image and return 401, NOT 404
    assert.strictEqual(res.status, 401);
    assert.match(res.body.error, /Missing or invalid Authorization/);
  });

  it('8. api/index.js bundle exists and is directly loadable by pure Node.js runtime', () => {
    assert.strictEqual(typeof vercelHandler, 'function', 'vercelHandler must export a function or express app');
  });

  it('9. Preserves query params and strips rewrite param `1` for /api/market/rankings?scope=country&period=30d&country=GEO', async () => {
    let restoredUrl = '';
    let capturedQuery: Record<string, any> | undefined;

    const res = await makeRequest(vercelHandler, {
      method: 'GET',
      path: '/api?1=market%2Frankings&scope=country&period=30d&country=GEO',
      inspectReq: (req) => {
        restoredUrl = (req as any).originalUrl || req.url || '';
        capturedQuery = (req as any).query;
      }
    });

    // Must reach the analytics rankings handler in api/index.js (503 when ADC missing), never 404
    assert.notStrictEqual(res.status, 404, 'api/index.js must route /api/market/rankings');
    assert.strictEqual(restoredUrl, '/api/market/rankings?scope=country&period=30d&country=GEO');
    assert.deepStrictEqual(capturedQuery, {
      scope: 'country',
      period: '30d',
      country: 'GEO',
    });
    assert.strictEqual('1' in (capturedQuery || {}), false, 'Technical rewrite param `1` must not appear in Express req.query');
  });

  it('10. Preserves query params across x-now-route-matches and x-matched-path for /api/market/listing-stats?listingId=XYZ', async () => {
    let restoredUrl1 = '';
    let capturedQuery1: Record<string, any> | undefined;
    const res1 = await makeRequest(vercelHandler, {
      method: 'GET',
      path: '/api?1=market%2Flisting-stats&listingId=XYZ',
      headers: {
        'x-now-route-matches': '1=market%2Flisting-stats'
      },
      inspectReq: (req) => {
        restoredUrl1 = (req as any).originalUrl || req.url || '';
        capturedQuery1 = (req as any).query;
      }
    });

    assert.strictEqual(res1.status, 401, 'listing-stats without Bearer token must return 401, not 404');
    assert.strictEqual(restoredUrl1, '/api/market/listing-stats?listingId=XYZ');
    assert.deepStrictEqual(capturedQuery1, { listingId: 'XYZ' });

    let restoredUrl2 = '';
    let capturedQuery2: Record<string, any> | undefined;
    const res2 = await makeRequest(vercelHandler, {
      method: 'GET',
      path: '/api?1=market%2Frankings&scope=country&period=30d&country=GEO',
      headers: {
        'x-matched-path': '/api/market/rankings'
      },
      inspectReq: (req) => {
        restoredUrl2 = (req as any).originalUrl || req.url || '';
        capturedQuery2 = (req as any).query;
      }
    });

    assert.notStrictEqual(res2.status, 404);
    assert.strictEqual(restoredUrl2, '/api/market/rankings?scope=country&period=30d&country=GEO');
    assert.deepStrictEqual(capturedQuery2, {
      scope: 'country',
      period: '30d',
      country: 'GEO',
    });
  });

  it('11. Handles malformed FIREBASE_SERVICE_ACCOUNT_JSON gracefully with 503 config error and zero secret leakage', async () => {
    const prevSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    await resetAdminFirestoreCacheForTests();

    try {
      // Direct parser checks: malformed JSON, missing fields, invalid PEM
      assert.throws(
        () => parseServiceAccountJson('{broken-secret-token-xyz'),
        (err: any) =>
          err instanceof AnalyticsConfigError &&
          err.code === 'analytics/admin-credentials-invalid' &&
          !err.message.includes('broken-secret-token-xyz')
      );

      assert.throws(
        () => parseServiceAccountJson("'{not-valid-json}'"),
        (err: any) =>
          err instanceof AnalyticsConfigError &&
          err.code === 'analytics/admin-credentials-invalid'
      );

      assert.throws(
        () => parseServiceAccountJson(JSON.stringify({ client_email: 'sa@proton-core-ai.iam.gserviceaccount.com', private_key: 'not-a-pem' })),
        (err: any) =>
          err instanceof AnalyticsConfigError &&
          err.code === 'analytics/admin-credentials-invalid'
      );

      // Runtime getAdminFirestoreInstance & HTTP route must return 503 instead of unhandled 500
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '{"client_email":"sa@proton-core-ai.iam.gserviceaccount.com","private_key":"broken-secret-key-material"}';
      await assert.rejects(
        () => getAdminFirestoreInstance(),
        (err: any) => {
          assert.strictEqual(isAdminCredentialsError(err), true);
          assert.strictEqual(err.code, 'analytics/admin-credentials-invalid');
          assert.strictEqual(err.message.includes('broken-secret-key-material'), false);
          return true;
        }
      );

      const testApp = createApiApp();
      const res = await makeRequest(testApp, {
        method: 'GET',
        path: '/api/market/rankings?scope=global&period=7d',
      });
      assert.strictEqual(res.status, 503);
      assert.strictEqual(res.body.code, 'analytics/admin-credentials-invalid');
      assert.strictEqual(JSON.stringify(res.body).includes('broken-secret-key-material'), false);
    } finally {
      await resetAdminFirestoreCacheForTests();
      if (prevSa === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevSa;
    }
  });

  it('12. Strips outer quotes and normalizes literal `\\\\n` sequences in service account `private_key`', () => {
    const rawWithEscapedNewlines = JSON.stringify({
      type: 'service_account',
      project_id: 'proton-core-ai',
      client_email: 'analytics@proton-core-ai.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\\nLINE_ONE\\nLINE_TWO\\n-----END PRIVATE KEY-----\\n',
    });

    // Wrapped in outer single quotes as often happens when copying into env dashboards
    const parsed = parseServiceAccountJson(`'${rawWithEscapedNewlines}'`);
    assert.strictEqual(parsed.project_id, 'proton-core-ai');
    assert.strictEqual(parsed.client_email, 'analytics@proton-core-ai.iam.gserviceaccount.com');
    assert.strictEqual(parsed.private_key.includes('\\n'), false, 'Literal \\n must be converted to real newlines');
    assert.strictEqual(
      parsed.private_key,
      '-----BEGIN PRIVATE KEY-----\nLINE_ONE\nLINE_TWO\n-----END PRIVATE KEY-----\n'
    );
  });

  it('14. Enforces strict service account project_id === proton-core-ai validation and rejects foreign/missing project IDs', () => {
    const validSa = {
      type: 'service_account',
      project_id: 'proton-core-ai',
      client_email: 'sa@proton-core-ai.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQD3\n-----END PRIVATE KEY-----\n',
    };

    // 1. Valid proton-core-ai project_id passes
    const parsed = parseServiceAccountJson(JSON.stringify(validSa));
    assert.strictEqual(parsed.project_id, 'proton-core-ai');

    // 2. Foreign project_id is strictly rejected
    const foreignSa = { ...validSa, project_id: 'attacker-firebase-project' };
    assert.throws(
      () => parseServiceAccountJson(JSON.stringify(foreignSa)),
      (err: any) => err instanceof AnalyticsConfigError && err.code === 'analytics/admin-credentials-invalid'
    );

    // 3. Missing project_id is strictly rejected
    const missingProjSa = { ...validSa };
    delete (missingProjSa as any).project_id;
    assert.throws(
      () => parseServiceAccountJson(JSON.stringify(missingProjSa)),
      (err: any) => err instanceof AnalyticsConfigError && err.code === 'analytics/admin-credentials-invalid'
    );
  });

  it('13. Enforces fail-closed 503 analytics/salt-missing in production when ANALYTICS_HASH_SALT is missing or weak, while preserving dev fallback', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevVercel = process.env.VERCEL;
    const prevSalt = process.env.ANALYTICS_HASH_SALT;
    const prevLegacySalt = process.env.ANALYTICS_SALT;

    const fakeRepo: any = {
      getListing: async (id: string) => ({
        id,
        sellerId: 'seller_1',
        title: 'Item',
        category: 'electronics',
        status: 'active',
        createdAt: Date.now(),
      }),
      getSellerProfileLocation: async () => ({ country: 'GEO', optedOut: false }),
      recordEventTransaction: async () => ({ recorded: true, uniqueIncremented: true }),
    };

    try {
      const service = new MarketAnalyticsService(fakeRepo);
      const testApp = createApiApp({ analyticsService: service });

      // 1. Production with missing salt -> fail-closed 503 analytics/salt-missing
      process.env.NODE_ENV = 'production';
      delete process.env.VERCEL;
      delete process.env.ANALYTICS_HASH_SALT;
      delete process.env.ANALYTICS_SALT;

      const missingRes = await makeRequest(testApp, {
        method: 'POST',
        path: '/api/market/listing-event',
        headers: { 'User-Agent': 'Mozilla/5.0 Chrome/125.0.0.0 Safari/537.36' },
        body: { listingId: 'listing_1', eventType: 'view', visitorToken: 'vst_guest_123456' },
      });
      assert.strictEqual(missingRes.status, 503);
      assert.strictEqual(missingRes.body.recorded, false);
      assert.strictEqual(missingRes.body.code, 'analytics/salt-missing');

      // 2. Production with short salt or hardcoded public default salt -> fail-closed 503
      process.env.ANALYTICS_HASH_SALT = 'too-short-salt';
      const shortRes = await makeRequest(testApp, {
        method: 'POST',
        path: '/api/market/listing-event',
        headers: { 'User-Agent': 'Mozilla/5.0 Chrome/125.0.0.0 Safari/537.36' },
        body: { listingId: 'listing_1', eventType: 'view', visitorToken: 'vst_guest_123456' },
      });
      assert.strictEqual(shortRes.status, 503);
      assert.strictEqual(shortRes.body.code, 'analytics/salt-missing');

      process.env.ANALYTICS_HASH_SALT = 'proton-market-analytics-v1-salt';
      const defaultSaltRes = await makeRequest(testApp, {
        method: 'POST',
        path: '/api/market/listing-event',
        headers: { 'User-Agent': 'Mozilla/5.0 Chrome/125.0.0.0 Safari/537.36' },
        body: { listingId: 'listing_1', eventType: 'view', visitorToken: 'vst_guest_123456' },
      });
      assert.strictEqual(defaultSaltRes.status, 503);
      assert.strictEqual(defaultSaltRes.body.code, 'analytics/salt-missing');

      // Direct computeViewerHash must also fail closed in production without salt
      delete process.env.ANALYTICS_HASH_SALT;
      assert.throws(
        () => service.computeViewerHash('listing_1', 'guest:vst_guest_123456'),
        (err: any) => err instanceof AnalyticsConfigError && err.code === 'analytics/salt-missing'
      );

      // 3. Production with strong 32+ char salt -> succeeds (200)
      process.env.ANALYTICS_HASH_SALT = 'a'.repeat(48);
      const validProdRes = await makeRequest(testApp, {
        method: 'POST',
        path: '/api/market/listing-event',
        headers: { 'User-Agent': 'Mozilla/5.0 Chrome/125.0.0.0 Safari/537.36' },
        body: { listingId: 'listing_1', eventType: 'view', visitorToken: 'vst_guest_123456' },
      });
      assert.strictEqual(validProdRes.status, 200);
      assert.strictEqual(validProdRes.body.recorded, true);

      // 4. Development mode without salt -> preserves dev fallback (200)
      process.env.NODE_ENV = 'development';
      delete process.env.VERCEL;
      delete process.env.ANALYTICS_HASH_SALT;
      const devRes = await makeRequest(testApp, {
        method: 'POST',
        path: '/api/market/listing-event',
        headers: { 'User-Agent': 'Mozilla/5.0 Chrome/125.0.0.0 Safari/537.36' },
        body: { listingId: 'listing_1', eventType: 'impression', visitorToken: 'vst_guest_123456' },
      });
      assert.strictEqual(devRes.status, 200);
      assert.strictEqual(devRes.body.recorded, true);
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevSalt === undefined) delete process.env.ANALYTICS_HASH_SALT;
      else process.env.ANALYTICS_HASH_SALT = prevSalt;
      if (prevLegacySalt === undefined) delete process.env.ANALYTICS_SALT;
      else process.env.ANALYTICS_SALT = prevLegacySalt;
    }
  });

  it('14. Read-only production inspection: fetch public rankings, listing stats error handling, and existing listings count', async () => {
    const testApp = createApiApp();

    // 1. Fetch public rankings
    const rankingsRes = await makeRequest(testApp, {
      method: 'GET',
      path: '/api/market/rankings?scope=global&period=7d',
    });
    assert.ok([200, 503].includes(rankingsRes.status));
    assert.ok(Array.isArray(rankingsRes.body.rankings));
    console.log('[ReadOnly Audit] Public rankings status:', rankingsRes.status, 'count:', rankingsRes.body.rankings.length);

    // 2. Fetch listing stats without auth (expects 401)
    const statsUnauthRes = await makeRequest(testApp, {
      method: 'GET',
      path: '/api/market/listing-stats?listingId=dummy',
    });
    assert.strictEqual(statsUnauthRes.status, 401);
    assert.ok(statsUnauthRes.body.error);
    console.log('[ReadOnly Audit] Unauth listing-stats response:', statsUnauthRes.body);

    // 3. Inspect Firestore listings via Admin SDK (read-only)
    try {
      const db = await getAdminFirestoreInstance();
      const listingsSnap = await db.collection('listings').limit(10).get();
      console.log('[ReadOnly Audit] Existing listings count in Firestore:', listingsSnap.size);
      listingsSnap.forEach((doc: any) => {
        const d = doc.data();
        console.log(`- Listing ID: ${doc.id}, Title: ${d.title || d.titleGe}, SellerId: ${d.sellerId}`);
      });
    } catch (e: any) {
      console.log('[ReadOnly Audit] Firestore direct read note:', e.message);
    }
  });

  it('15. PP-01: Routes /u/:handle, /u/:handle?path=/profile-preview, /api?path=/profile-preview, and /api/profile-preview to handleProfilePreview', async () => {
    // 1. Direct /u/test on shared Express app
    const directRes = await makeRequest(app, { method: 'GET', path: '/u/test' });
    assert.strictEqual(directRes.status, 200);
    assert.match(String(directRes.headers['content-type'] || ''), /text\/html/i);
    assert.strictEqual(String(directRes.body).includes('Cannot GET /u/test'), false);
    assert.match(String(directRes.body), /<title>.*PROTON<\/title>/);

    // 2. Compiled api/index.js: direct /u/test (Vercel preserving original path)
    const vercelDirectRes = await makeRequest(vercelHandler, { method: 'GET', path: '/u/test' });
    assert.strictEqual(vercelDirectRes.status, 200);
    assert.strictEqual(String(vercelDirectRes.body).includes('Cannot GET /u/test'), false);
    assert.match(String(vercelDirectRes.body), /<title>.*PROTON<\/title>/);

    // 3. Compiled api/index.js: /u/test?path=/profile-preview&handle=test
    const vercelStripPathRes = await makeRequest(vercelHandler, {
      method: 'GET',
      path: '/u/test?path=/profile-preview&handle=test',
    });
    assert.strictEqual(vercelStripPathRes.status, 200);
    assert.strictEqual(String(vercelStripPathRes.body).includes('Cannot GET /u/test'), false);

    // 4. Compiled api/index.js: /api?path=/profile-preview&handle=test with x-matched-path: /u/test
    const vercelMatchedHeaderRes = await makeRequest(vercelHandler, {
      method: 'GET',
      path: '/api?path=/profile-preview&handle=test',
      headers: { 'x-matched-path': '/u/test' },
    });
    assert.strictEqual(vercelMatchedHeaderRes.status, 200);
    assert.strictEqual(String(vercelMatchedHeaderRes.body).includes('Cannot GET'), false);

    // 5. Existing aliases remain intact
    const apiQueryRes = await makeRequest(vercelHandler, {
      method: 'GET',
      path: '/api?path=/profile-preview&handle=test',
    });
    assert.strictEqual(apiQueryRes.status, 200);
    assert.match(String(apiQueryRes.body), /<title>.*PROTON<\/title>/);

    const apiDirectRes = await makeRequest(vercelHandler, {
      method: 'GET',
      path: '/api/profile-preview?handle=test',
    });
    assert.strictEqual(apiDirectRes.status, 200);
    assert.match(String(apiDirectRes.body), /<title>.*PROTON<\/title>/);

    // 6. Path param :handle takes precedence over query ?handle=
    const fakeDb: any = {
      collection: (name: string) => ({
        doc: (id: string) => ({
          get: async () => {
            if (name === 'usernames' && id === 'alice') {
              return { exists: true, data: () => ({ uid: 'uid_alice' }) };
            }
            if (name === 'usernames' && id === 'bob') {
              return { exists: true, data: () => ({ uid: 'uid_bob' }) };
            }
            if (name === 'public_profiles' && id === 'uid_alice') {
              return {
                exists: true,
                data: () => ({
                  handle: 'alice',
                  displayName: 'Alice Path',
                  headline: 'Designer',
                  bio: 'Alice bio',
                  isPublished: true,
                }),
              };
            }
            if (name === 'public_profiles' && id === 'uid_bob') {
              return {
                exists: true,
                data: () => ({
                  handle: 'bob',
                  displayName: 'Bob Query',
                  headline: 'Spoofed',
                  bio: 'Bob bio',
                  isPublished: true,
                }),
              };
            }
            return { exists: false, data: () => undefined };
          },
        }),
      }),
    };

    const previewApp = createApiApp({ getAdminFirestore: async () => fakeDb });
    const paramPrecedenceRes = await makeRequest(previewApp, {
      method: 'GET',
      path: '/u/alice?handle=bob',
    });
    assert.strictEqual(paramPrecedenceRes.status, 200);
    assert.match(String(paramPrecedenceRes.body), /Alice Path \(@alice\)/);
    assert.strictEqual(String(paramPrecedenceRes.body).includes('Bob Query'), false);

    // Direct /api/profile-preview?handle=bob still works via req.query.handle
    const queryFallbackRes = await makeRequest(previewApp, {
      method: 'GET',
      path: '/api/profile-preview?handle=bob',
    });
    assert.strictEqual(queryFallbackRes.status, 200);
    assert.match(String(queryFallbackRes.body), /Bob Query \(@bob\)/);
  });

  it('16. PP-02: /api/public-profile/:handle serves published profiles without leaking UID and hides unpublished/missing/invalid handles', async () => {
    const fakeDb: any = {
      collection: (name: string) => ({
        doc: (id: string) => ({
          get: async () => {
            if (name === 'usernames' && id === 'nino_pub') {
              return { exists: true, data: () => ({ uid: 'secret_uid_123', createdAt: 1000, updatedAt: 2000 }) };
            }
            if (name === 'usernames' && id === 'nino_draft') {
              return { exists: true, data: () => ({ uid: 'secret_uid_draft', createdAt: 1000, updatedAt: 2000 }) };
            }
            if (name === 'usernames' && id === 'spoof_handle') {
              return { exists: true, data: () => ({ uid: 'secret_uid_123' }) };
            }
            if (name === 'public_profiles' && id === 'secret_uid_123') {
              return {
                exists: true,
                data: () => ({
                  uid: 'secret_uid_123',
                  handle: 'nino_pub',
                  displayName: 'Nino Public',
                  headline: 'Designer',
                  professionKey: 'designer',
                  bio: 'Bio text',
                  isPublished: true,
                  showListings: true,
                  showReviews: true,
                  skills: ['Figma'],
                  portfolioItems: [],
                  contacts: { website: 'https://nino.example.com' },
                  enabledContacts: { website: true },
                  createdAt: 1000,
                  updatedAt: 2000,
                }),
              };
            }
            if (name === 'public_profiles' && id === 'secret_uid_draft') {
              return {
                exists: true,
                data: () => ({
                  uid: 'secret_uid_draft',
                  handle: 'nino_draft',
                  displayName: 'Hidden Draft',
                  isPublished: false,
                }),
              };
            }
            return { exists: false, data: () => undefined };
          },
        }),
        where: (_field: string, _op: string, value: string) => ({
          limit: () => ({
            get: async () => {
              if (name === 'listings' && value === 'secret_uid_123') {
                return {
                  docs: [
                    {
                      id: 'lst_1',
                      data: () => ({
                        sellerId: 'secret_uid_123',
                        title: 'Brand Identity',
                        price: 250,
                        currency: 'USD',
                        status: 'active',
                        createdAt: 1700000000000,
                      }),
                    },
                  ],
                };
              }
              if (name === 'seller_reviews' && value === 'secret_uid_123') {
                return {
                  docs: [
                    {
                      id: 'rev_1',
                      data: () => ({
                        sellerId: 'secret_uid_123',
                        buyerId: 'secret_buyer_999',
                        buyerName: 'Alex',
                        rating: 5,
                        text: 'Great work',
                        createdAt: 1700000001000,
                      }),
                    },
                  ],
                };
              }
              return { docs: [] };
            },
          }),
        }),
      }),
    };

    const lookupApp = createApiApp({ getAdminFirestore: async () => fakeDb });

    // 1. Published profile returns 200 with listings/reviews/stats and ZERO UID/metadata leaks
    const okRes = await makeRequest(lookupApp, { method: 'GET', path: '/api/public-profile/nino_pub' });
    assert.strictEqual(okRes.status, 200);
    assert.strictEqual(okRes.body.profile.handle, 'nino_pub');
    assert.strictEqual(okRes.body.profile.displayName, 'Nino Public');
    assert.strictEqual('uid' in okRes.body.profile, false);
    assert.strictEqual('createdAt' in okRes.body.profile, false);
    assert.strictEqual('updatedAt' in okRes.body.profile, false);
    assert.strictEqual(okRes.body.listings.length, 1);
    assert.strictEqual(okRes.body.listings[0].sellerId, '');
    assert.strictEqual(okRes.body.reviews.length, 1);
    assert.strictEqual(okRes.body.reviews[0].sellerId, '');
    assert.strictEqual('buyerId' in okRes.body.reviews[0], false);
    assert.deepStrictEqual(okRes.body.reviewStats, { count: 1, average: 5, isTruncated: false });

    const serialized = JSON.stringify(okRes.body);
    assert.strictEqual(serialized.includes('secret_uid_123'), false);
    assert.strictEqual(serialized.includes('secret_buyer_999'), false);

    // 2. Unpublished draft returns exact same 404 as missing profile
    const draftRes = await makeRequest(lookupApp, { method: 'GET', path: '/api/public-profile/nino_draft' });
    const missingRes = await makeRequest(lookupApp, { method: 'GET', path: '/api/public-profile/nonexistent_user' });
    assert.strictEqual(draftRes.status, 404);
    assert.strictEqual(missingRes.status, 404);
    assert.deepStrictEqual(draftRes.body, missingRes.body);
    assert.strictEqual(JSON.stringify(draftRes.body).includes('secret_uid_draft'), false);

    // 3. Invalid and mismatched handles return 404
    const invalidRes = await makeRequest(lookupApp, { method: 'GET', path: '/api/public-profile/bad.handle' });
    assert.strictEqual(invalidRes.status, 404);
    const spoofRes = await makeRequest(lookupApp, { method: 'GET', path: '/api/public-profile/spoof_handle' });
    assert.strictEqual(spoofRes.status, 404);

    // 4. Fails closed with 503 when Admin SDK is unavailable (never falls back to unauthenticated REST)
    const noAdminApp = createApiApp({ getAdminFirestore: async () => null });
    const unavailRes = await makeRequest(noAdminApp, { method: 'GET', path: '/api/public-profile/nino_pub' });
    assert.strictEqual(unavailRes.status, 503);
    assert.strictEqual(unavailRes.body.code, 'profile/lookup-unavailable');
  });
});

