import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Timestamp } from 'firebase-admin/firestore';
import { createApiApp } from '../src/serverApp.js';

interface StoredCollection {
  docs: Map<string, Record<string, any>>;
}

function cloneFirestoreData<T>(value: T): T {
  if (value instanceof Timestamp) {
    return new Timestamp(value.seconds, value.nanoseconds) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneFirestoreData(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = cloneFirestoreData(v);
    }
    return out as T;
  }
  return value;
}

function createInMemoryAdminFirestore() {
  const collections = new Map<string, StoredCollection>();

  const getCol = (name: string): StoredCollection => {
    let col = collections.get(name);
    if (!col) {
      col = { docs: new Map() };
      collections.set(name, col);
    }
    return col;
  };

  const makeDocRef = (colName: string, docId: string) => ({
    __colName: colName,
    __docId: docId,
    async get() {
      const data = getCol(colName).docs.get(docId);
      return {
        exists: data !== undefined,
        id: docId,
        data: () => (data ? cloneFirestoreData(data) : undefined),
      };
    },
  });

  return {
    collections,
    collection(colName: string) {
      return {
        doc(docId: string) {
          return makeDocRef(colName, docId);
        },
      };
    },
    async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      const pendingWrites: Array<{ colName: string; docId: string; data: Record<string, any> }> = [];
      const tx = {
        async get(docRef: { __colName: string; __docId: string }) {
          const data = getCol(docRef.__colName).docs.get(docRef.__docId);
          return {
            exists: data !== undefined,
            id: docRef.__docId,
            data: () => (data ? cloneFirestoreData(data) : undefined),
          };
        },
        set(docRef: { __colName: string; __docId: string }, data: Record<string, any>) {
          pendingWrites.push({
            colName: docRef.__colName,
            docId: docRef.__docId,
            data: cloneFirestoreData(data),
          });
        },
      };
      const result = await fn(tx);
      for (const w of pendingWrites) {
        getCol(w.colName).docs.set(w.docId, w.data);
      }
      return result;
    },
  };
}

async function callListingEndpoint(
  app: ReturnType<typeof createApiApp>,
  opts: { token?: string; body?: any }
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as any).port;
      const payload = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
      const headers: Record<string, string> = {};
      if (opts.token) {
        headers['Authorization'] = `Bearer ${opts.token}`;
      }
      if (payload !== undefined) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(payload).toString();
      }

      const req = http.request(
        { hostname: '127.0.0.1', port, path: '/api/market/listings', method: 'POST', headers },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => {
            server.close();
            let parsed: any = raw;
            try {
              parsed = JSON.parse(raw);
            } catch {}
            resolve({ status: res.statusCode || 500, body: parsed });
          });
        }
      );

      req.on('error', (err) => {
        server.close();
        reject(err);
      });
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  });
}

describe('POST /api/market/listings — Full Schema, Location, Security & Freshness Verification', () => {
  const buildTestHarness = () => {
    const mockDb = createInMemoryAdminFirestore();
    const app = createApiApp({
      verifyIdToken: async (token: string) => {
        if (token === 'valid-seller-a') return { uid: 'seller_a', email: 'seller.a@proton.test' };
        if (token === 'valid-seller-b') return { uid: 'seller_b', email: 'seller.b@proton.test' };
        return null;
      },
      getAdminFirestore: async () => mockDb,
    });
    return { app, mockDb };
  };

  it('1 & 2 & 3 & 4 & 5. Accepts full listing payload and preserves multilingual titles, descriptions, attributes, coordinates, and service fields', async () => {
    const { app, mockDb } = buildTestHarness();
    const payload = {
      id: 'lst-full-schema-01',
      title: 'iPhone 15 Pro Max 256GB',
      titleGe: 'აიფონ 15 პრო მაქსი 256GB',
      titleEn: 'iPhone 15 Pro Max 256GB',
      primaryLanguage: 'ka',
      description: 'Excellent condition titanium model with original box.',
      descriptionGe: 'იდეალურ მდგომარეობაში ტიტანის კორპუსით და ორიგინალი ყუთით.',
      price: 2850,
      currency: 'GEL',
      sellerName: 'Giorgi Tech',
      category: 'phones',
      listingType: 'product',
      condition: 'used',
      isNegotiable: true,
      isRemote: false,
      country: 'GEO',
      city: 'თბილისი',
      location: 'ვაკე, თბილისი',
      lat: 41.709981,
      lng: 44.763421,
      images: [
        '/api/storage/file/seller_a/phone_front.webp',
        'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9',
      ],
      attributes: {
        brand: 'Apple',
        model: 'iPhone 15 Pro Max',
        storageGb: 256,
        batteryHealth: 96,
        warrantyIncluded: true,
      },
      serviceDuration: 'Same-day handover',
      serviceTerms: 'Inspection before payment',
      tags: ['iphone', 'apple', 'tbilisi'],
    };

    const res = await callListingEndpoint(app, { token: 'valid-seller-a', body: payload });
    assert.equal(res.status, 201);
    assert.equal(res.body.id, 'lst-full-schema-01');
    assert.equal(res.body.sellerId, 'seller_a');
    assert.equal(res.body.title, 'iPhone 15 Pro Max 256GB');
    assert.equal(res.body.titleGe, 'აიფონ 15 პრო მაქსი 256GB');
    assert.equal(res.body.titleEn, 'iPhone 15 Pro Max 256GB');
    assert.equal(res.body.primaryLanguage, 'ka');
    assert.equal(res.body.description, 'Excellent condition titanium model with original box.');
    assert.equal(res.body.descriptionGe, 'იდეალურ მდგომარეობაში ტიტანის კორპუსით და ორიგინალი ყუთით.');
    assert.equal(res.body.price, 2850);
    assert.equal(res.body.currency, 'GEL');
    assert.equal(res.body.condition, 'used');
    assert.equal(res.body.isNegotiable, true);
    assert.equal(res.body.isRemote, false);
    assert.equal(res.body.country, 'GEO');
    assert.equal(res.body.city, 'თბილისი');
    assert.equal(res.body.location, 'ვაკე, თბილისი');
    assert.equal(res.body.lat, 41.709981);
    assert.equal(res.body.lng, 44.763421);
    assert.equal(res.body.image, '/api/storage/file/seller_a/phone_front.webp');
    assert.equal(res.body.images.length, 2);
    assert.deepEqual(res.body.attributes, payload.attributes);
    assert.equal(res.body.serviceDuration, 'Same-day handover');
    assert.equal(res.body.serviceTerms, 'Inspection before payment');
    assert.deepEqual(res.body.tags, ['iphone', 'apple', 'tbilisi']);
    assert.equal(res.body.status, 'active');
    assert.equal(res.body.isSold, false);

    const savedDoc = mockDb.collections.get('listings')?.docs.get('lst-full-schema-01');
    assert.ok(savedDoc);
    assert.deepEqual(savedDoc.attributes, payload.attributes);
    assert.equal(savedDoc.lat, 41.709981);
    assert.equal(savedDoc.lng, 44.763421);
  });

  it('3b. Preserves Georgian-only listing fields without English title and registers distinct freshness keys for Georgian titles', async () => {
    const { app, mockDb } = buildTestHarness();
    const res1 = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        titleGe: 'სასწრაფოდ იყიდება ყურსასმენი',
        primaryLanguage: 'ka',
        descriptionGe: 'ახალი ყუთით',
        price: 120,
        currency: 'GEL',
        category: 'technics',
        country: 'GEO',
        city: 'ბათუმი',
      },
    });
    assert.equal(res1.status, 201);
    assert.equal(res1.body.title, 'სასწრაფოდ იყიდება ყურსასმენი');
    assert.equal(res1.body.titleGe, 'სასწრაფოდ იყიდება ყურსასმენი');
    assert.equal(res1.body.titleEn, '');
    assert.equal(res1.body.description, 'ახალი ყუთით');
    assert.equal(res1.body.descriptionGe, 'ახალი ყუთით');
    assert.equal(res1.body.location, 'ბათუმი, GEO');

    const res2 = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        titleGe: 'სათამაშო კლავიატურა მექანიკური',
        primaryLanguage: 'ka',
        descriptionGe: 'მეორე განცხადება',
        price: 180,
        currency: 'GEL',
        category: 'technics',
        country: 'GEO',
        city: 'ბათუმი',
      },
    });
    assert.equal(res2.status, 201);
    // Must create 2 distinct freshness registry entries for 2 distinct Georgian titles
    assert.equal(mockDb.collections.get('seller_freshness_registry')?.docs.size, 2);
  });

  it('6. Does NOT write Zürich or Switzerland when location fields are omitted, and handles remote mode cleanly', async () => {
    const { app } = buildTestHarness();

    // Minimal payload with no location at all
    const noLocRes = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        title: 'Minimal Product',
        price: 55,
        category: 'Digital Assets',
      },
    });
    assert.equal(noLocRes.status, 201);
    assert.equal(noLocRes.body.country, '');
    assert.equal(noLocRes.body.city, '');
    assert.equal(noLocRes.body.location, '');
    assert.equal(noLocRes.body.lat, null);
    assert.equal(noLocRes.body.lng, null);
    assert.ok(!JSON.stringify(noLocRes.body).includes('Zürich'));
    assert.ok(!JSON.stringify(noLocRes.body).includes('Switzerland'));

    // Remote service without physical city
    const remoteRes = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        title: 'Full-Stack Consulting',
        price: 300,
        category: 'service',
        listingType: 'service',
        isRemote: true,
        serviceDuration: '3 days',
        serviceTerms: '2 revisions included',
      },
    });
    assert.equal(remoteRes.status, 201);
    assert.equal(remoteRes.body.isRemote, true);
    assert.equal(remoteRes.body.country, 'GLOBAL');
    assert.equal(remoteRes.body.city, 'Online');
    assert.equal(remoteRes.body.location, 'Online / Remote');
    assert.equal(remoteRes.body.listingType, 'service');
  });

  it('7. Rejects unauthenticated requests (401) and sellerId spoofing (403) and other user storage images (403)', async () => {
    const { app } = buildTestHarness();

    const unauth = await callListingEndpoint(app, {
      body: { title: 'Test', price: 10, category: 'technics' },
    });
    assert.equal(unauth.status, 401);

    const spoofSeller = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        title: 'Spoofed Listing',
        price: 100,
        category: 'technics',
        sellerId: 'seller_b',
      },
    });
    assert.equal(spoofSeller.status, 403);

    const stolenImg = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        title: 'Stolen Image Listing',
        price: 100,
        category: 'technics',
        images: ['/api/storage/file/seller_b/secret.jpg'],
      },
    });
    assert.equal(stolenImg.status, 403);
  });

  it('8. Rejects invalid inputs with 400 (bad coordinates, incomplete coords, bad attributes, unsafe URLs, raw data URI, invalid currency/condition)', async () => {
    const { app } = buildTestHarness();

    const invalidCases = [
      { title: 'Bad Price', price: 0, category: 'technics' },
      { title: 'Negative Price', price: -5, category: 'technics' },
      { title: 'Bad Currency', price: 50, currency: 'BTC', category: 'technics' },
      { title: 'Bad Condition', price: 50, condition: 'broken', category: 'technics' },
      { title: 'Out of Range Lat', price: 50, category: 'technics', lat: 95, lng: 44 },
      { title: 'Half Coords', price: 50, category: 'technics', lat: 41.7 },
      { title: 'Array Attributes', price: 50, category: 'technics', attributes: ['bad'] },
      { title: 'Nested Attributes', price: 50, category: 'technics', attributes: { nested: { a: 1 } } },
      { title: 'NoSQL Key Attributes', price: 50, category: 'technics', attributes: { $gt: '' } },
      { title: 'JS URI Attribute', price: 50, category: 'technics', attributes: { demoUrl: 'javascript:alert(1)' } },
      { title: 'Data URI Image', price: 50, category: 'technics', images: ['data:image/png;base64,AAA'] },
      { title: 'Encoded Traversal Image', price: 50, category: 'technics', images: ['/api/storage/file/seller_a/%2e%2e/seller_b/secret.jpg'] },
      { title: 'Bad ID', id: '../evil', price: 50, category: 'technics' },
    ];

    for (const badBody of invalidCases) {
      const res = await callListingEndpoint(app, { token: 'valid-seller-a', body: badBody });
      assert.equal(res.status, 400, `Expected 400 for case "${badBody.title}", got ${res.status}: ${JSON.stringify(res.body)}`);
    }
  });

  it('9. Preserves compatibility with legacy SellerContext payload, enforces Freshness Protection, & blocks duplicate ID overwrite with 409', async () => {
    const { app, mockDb } = buildTestHarness();
    const legacyPayload = {
      id: 'lst-legacy-compat-1',
      title: 'Legacy Asset',
      description: 'Simple asset description',
      price: 99,
      currency: 'USD',
      sellerName: 'Legacy User',
      image: 'https://images.unsplash.com/photo-1518770660439-4636190af475',
      images: ['https://images.unsplash.com/photo-1518770660439-4636190af475'],
      category: 'Digital Assets',
      listingType: 'product',
    };

    const first = await callListingEndpoint(app, { token: 'valid-seller-a', body: legacyPayload });
    assert.equal(first.status, 201);
    assert.equal(first.body.id, 'lst-legacy-compat-1');
    assert.equal(first.body.country, '');
    assert.equal(first.body.city, '');
    assert.equal(first.body.location, '');

    const duplicate = await callListingEndpoint(app, { token: 'valid-seller-b', body: legacyPayload });
    assert.equal(duplicate.status, 409);

    // Simulate seller_a deleting lst-legacy-compat-1 and recreating same product with new ID -> must inherit original firstPublishedAt
    mockDb.collections.get('listings')?.docs.delete('lst-legacy-compat-1');
    const regEntries = Array.from(mockDb.collections.get('seller_freshness_registry')!.docs.values());
    assert.equal(regEntries.length, 1);
    const originalTimestamp = first.body.createdAt - 10 * 24 * 60 * 60 * 1000;
    regEntries[0].firstPublishedAt = originalTimestamp;

    const recreated = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        ...legacyPayload,
        id: 'lst-legacy-compat-2',
      },
    });
    assert.equal(recreated.status, 201);
    assert.equal(typeof recreated.body.createdAt, 'number');
    assert.equal(recreated.body.createdAt, originalTimestamp);

    const recreatedDoc = mockDb.collections.get('listings')?.docs.get('lst-legacy-compat-2');
    assert.ok(recreatedDoc);
    assert.equal(recreatedDoc.createdAt instanceof Timestamp, true);
    assert.equal(recreatedDoc.createdAt.toMillis(), originalTimestamp);
  });

  it('10 (TASK-03). Supports free/empty Jobs, Collaboration, and Negotiable listings while rejecting invalid/negative/zero paid prices', async () => {
    const { app, mockDb } = buildTestHarness();

    // 1. Job posting with explicit 0 price
    const jobZero = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        id: 'lst-job-zero',
        title: 'Frontend React Developer',
        description: 'Remote contract role',
        price: 0,
        currency: 'USD',
        category: 'project-jobs',
        listingType: 'project',
        isRemote: true,
      },
    });
    assert.equal(jobZero.status, 201);
    assert.equal(jobZero.body.price, 0);
    assert.equal(jobZero.body.priceUnspecified, false);

    // 2. Job posting with empty / null price
    const jobEmpty = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        id: 'lst-job-empty',
        title: 'Backend Node Engineer',
        description: 'Salary discussed on interview',
        price: '',
        currency: 'GEL',
        category: 'project-jobs',
        listingType: 'project',
        isRemote: true,
      },
    });
    assert.equal(jobEmpty.status, 201);
    assert.equal(jobEmpty.body.price, 0);
    assert.equal(jobEmpty.body.priceUnspecified, true);

    // 3. Collaboration offer with explicit 0 price
    const collabZero = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        id: 'lst-collab-zero',
        title: 'Co-founder for AI Startup',
        description: 'Equity partnership',
        price: 0,
        category: 'collaboration',
        listingType: 'project',
        isRemote: true,
      },
    });
    assert.equal(collabZero.status, 201);
    assert.equal(collabZero.body.price, 0);
    assert.equal(collabZero.body.priceUnspecified, false);

    // 4. Collaboration offer with omitted / null price
    const collabEmpty = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        id: 'lst-collab-empty',
        title: 'Design Partner Needed',
        description: 'Revenue share partnership',
        price: null,
        category: 'collaboration',
        listingType: 'project',
        isRemote: true,
      },
    });
    assert.equal(collabEmpty.status, 201);
    assert.equal(collabEmpty.body.price, 0);
    assert.equal(collabEmpty.body.priceUnspecified, true);

    // 5. Negotiable product with price 0
    const negZero = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        id: 'lst-neg-zero',
        title: 'Custom Workstation',
        description: 'Price negotiable upon inspection',
        price: 0,
        category: 'technics',
        listingType: 'product',
        isNegotiable: true,
        country: 'GEO',
        city: 'Tbilisi',
      },
    });
    assert.equal(negZero.status, 201);
    assert.equal(negZero.body.price, 0);
    assert.equal(negZero.body.priceUnspecified, false);
    assert.equal(negZero.body.isNegotiable, true);

    // 6. Negotiable product with empty price
    const negEmpty = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        id: 'lst-neg-empty',
        title: 'Vintage Camera Lot',
        description: 'Open to offers',
        price: '',
        category: 'technics',
        listingType: 'product',
        isNegotiable: true,
        country: 'GEO',
        city: 'Batumi',
      },
    });
    assert.equal(negEmpty.status, 201);
    assert.equal(negEmpty.body.price, 0);
    assert.equal(negEmpty.body.priceUnspecified, true);
    assert.equal(negEmpty.body.isNegotiable, true);

    // Verify numeric & boolean Firestore types
    const savedNegEmpty = mockDb.collections.get('listings')?.docs.get('lst-neg-empty');
    assert.equal(typeof savedNegEmpty?.price, 'number');
    assert.equal(savedNegEmpty?.priceUnspecified, true);

    // 7. Standard fixed-price product MUST reject 0, empty, negative, and malformed strings
    const rejectedCases = [
      { title: 'Fixed Zero', price: 0, category: 'technics', isNegotiable: false },
      { title: 'Fixed Empty', price: '', category: 'technics', isNegotiable: false },
      { title: 'Fixed Null', price: null, category: 'phones', isNegotiable: false },
      { title: 'Job Negative', price: -10, category: 'project-jobs', isNegotiable: false },
      { title: 'Neg Negative', price: -5, category: 'technics', isNegotiable: true },
      { title: 'Bad Partial Number', price: '12abc', category: 'project-jobs', isNegotiable: true },
      { title: 'Bad Currency Symbol', price: '$50', category: 'technics', isNegotiable: true },
      { title: 'Bad PriceUnspecified Type', price: 0, priceUnspecified: 'yes', category: 'project-jobs' },
    ];
    for (const badCase of rejectedCases) {
      const badRes = await callListingEndpoint(app, { token: 'valid-seller-a', body: badCase });
      assert.equal(badRes.status, 400, `Expected 400 for ${badCase.title}, got ${badRes.status}`);
    }
  });

  it('11. Stores createdAt as genuine Firestore Timestamp with exact millis while keeping numeric HTTP response, freshness registry, republication, and edit immutability', async () => {
    const { app, mockDb } = buildTestHarness();
    const beforeCreateMs = Date.now();

    const createRes = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        id: 'lst-ts-verify-01',
        title: 'Studio Microphone Kit',
        description: 'Condenser mic with shock mount',
        price: 350,
        currency: 'USD',
        category: 'technics',
        country: 'GEO',
        city: 'Tbilisi',
      },
    });
    const afterCreateMs = Date.now();

    assert.equal(createRes.status, 201);
    assert.equal(typeof createRes.body.createdAt, 'number');
    assert.equal(typeof createRes.body.updatedAt, 'number');
    assert.ok(createRes.body.createdAt >= beforeCreateMs && createRes.body.createdAt <= afterCreateMs);

    // 1 & 2. Firestore stores genuine Firebase Admin Timestamp with exact millisecond value
    const storedListing = mockDb.collections.get('listings')?.docs.get('lst-ts-verify-01');
    assert.ok(storedListing);
    assert.equal(storedListing.createdAt instanceof Timestamp, true);
    assert.equal(storedListing.createdAt.toMillis(), createRes.body.createdAt);

    // 4. seller_freshness_registry keeps firstPublishedAt numeric
    const regEntries = Array.from(mockDb.collections.get('seller_freshness_registry')!.docs.values());
    assert.equal(regEntries.length, 1);
    assert.equal(typeof regEntries[0].firstPublishedAt, 'number');
    assert.equal(regEntries[0].firstPublishedAt, createRes.body.createdAt);

    // 6a. Duplicate POST on existing listing ID rejects with 409 and does NOT overwrite createdAt Timestamp
    const originalCreatedAtMs = storedListing.createdAt.toMillis();
    const conflictRes = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        id: 'lst-ts-verify-01',
        title: 'Studio Microphone Kit Edited',
        description: 'Should not overwrite',
        price: 390,
        currency: 'USD',
        category: 'technics',
        country: 'GEO',
        city: 'Tbilisi',
      },
    });
    assert.equal(conflictRes.status, 409);
    const unchangedListing = mockDb.collections.get('listings')?.docs.get('lst-ts-verify-01');
    assert.ok(unchangedListing);
    assert.equal(unchangedListing.createdAt instanceof Timestamp, true);
    assert.equal(unchangedListing.createdAt.toMillis(), originalCreatedAtMs);

    // 5. Republishing a deleted listing preserves original millisecond timestamp as Firestore Timestamp + numeric JSON
    const historicalFirstPublishedMs = 1765000123456;
    regEntries[0].firstPublishedAt = historicalFirstPublishedMs;
    mockDb.collections.get('listings')?.docs.delete('lst-ts-verify-01');

    const republishRes = await callListingEndpoint(app, {
      token: 'valid-seller-a',
      body: {
        id: 'lst-ts-verify-02',
        title: 'Studio Microphone Kit',
        description: 'Republished after deletion',
        price: 340,
        currency: 'USD',
        category: 'technics',
        country: 'GEO',
        city: 'Tbilisi',
      },
    });
    assert.equal(republishRes.status, 201);
    assert.equal(typeof republishRes.body.createdAt, 'number');
    assert.equal(republishRes.body.createdAt, historicalFirstPublishedMs);

    const republishedListing = mockDb.collections.get('listings')?.docs.get('lst-ts-verify-02');
    assert.ok(republishedListing);
    assert.equal(republishedListing.createdAt instanceof Timestamp, true);
    assert.equal(republishedListing.createdAt.toMillis(), historicalFirstPublishedMs);
    assert.equal(typeof regEntries[0].firstPublishedAt, 'number');
    assert.equal(regEntries[0].firstPublishedAt, historicalFirstPublishedMs);

    // 6b. Client edit path strips createdAt and Firestore rules enforce createdAt immutability
    const marketHubSrc = await fs.readFile(path.resolve('src/components/MarketHub.tsx'), 'utf8');
    const rulesSrc = await fs.readFile(path.resolve('firestore.rules'), 'utf8');
    assert.equal(
      marketHubSrc.includes('const { createdAt, ...updateData } = listingData;\n        await updateDoc(doc(db, \'listings\', editingListing.id), updateData);') ||
        marketHubSrc.includes('const { createdAt, ...updateData } = listingData;\r\n        await updateDoc(doc(db, \'listings\', editingListing.id), updateData);'),
      true
    );
    assert.equal(rulesSrc.includes('incoming().createdAt == existing().createdAt'), true);
  });
});
