import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  GEMINI_LIMITS,
  MAX_EXPIRY_IMAGE_BYTES,
  detectExpiryImageMimeType,
  validateAnalyzeExpiryRequest,
} from '../src/lib/geminiValidation.js';
import { createApiApp } from '../src/serverApp.js';

const VALID_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0xff, 0xd9,
]);
const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const VALID_WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

const VALID_JPEG_URI = `data:image/jpeg;base64,${VALID_JPEG_BYTES.toString('base64')}`;
const VALID_PNG_URI = `data:image/png;base64,${VALID_PNG_BYTES.toString('base64')}`;
const VALID_WEBP_URI = `data:image/webp;base64,${VALID_WEBP_BYTES.toString('base64')}`;

describe('EXP-28 — POST /api/gemini/analyze-expiry input validation & request security', () => {
  it('1. Accepts valid JPEG (including image/jpg alias), PNG, and WebP data URIs verified by magic bytes', () => {
    const jpegRes = validateAnalyzeExpiryRequest({ imageBase64: VALID_JPEG_URI, language: 'ka' });
    assert.equal(jpegRes.ok, true);
    if (jpegRes.ok) {
      assert.equal(jpegRes.mimeType, 'image/jpeg');
      assert.equal(jpegRes.language, 'ka');
      assert.equal(jpegRes.byteLength, VALID_JPEG_BYTES.length);
    }

    const jpgAliasUri = `data:image/jpg;base64,${VALID_JPEG_BYTES.toString('base64')}`;
    const jpgRes = validateAnalyzeExpiryRequest({ imageBase64: jpgAliasUri });
    assert.equal(jpgRes.ok, true);
    if (jpgRes.ok) {
      assert.equal(jpgRes.mimeType, 'image/jpeg');
      assert.equal(jpgRes.language, 'en');
    }

    const pngRes = validateAnalyzeExpiryRequest({ imageBase64: VALID_PNG_URI, language: 'en' });
    assert.equal(pngRes.ok, true);
    if (pngRes.ok) {
      assert.equal(pngRes.mimeType, 'image/png');
      assert.equal(pngRes.byteLength, VALID_PNG_BYTES.length);
    }

    const webpRes = validateAnalyzeExpiryRequest({ imageBase64: VALID_WEBP_URI, language: 'ka' });
    assert.equal(webpRes.ok, true);
    if (webpRes.ok) {
      assert.equal(webpRes.mimeType, 'image/webp');
      assert.equal(webpRes.byteLength, VALID_WEBP_BYTES.length);
    }
  });

  it('2. Rejects unsupported MIME types with HTTP 415', () => {
    for (const mime of ['image/svg+xml', 'text/html', 'application/pdf', 'image/gif']) {
      const payload = `data:${mime};base64,${Buffer.from('<svg></svg>').toString('base64')}`;
      const res = validateAnalyzeExpiryRequest({ imageBase64: payload });
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.status, 415, `Expected 415 for ${mime}`);
        assert.equal(res.code, 'gemini/unsupported-media-type');
      }
    }
  });

  it('3. Rejects MIME spoofing and fake image bytes (never trusts declared MIME alone)', () => {
    // PNG bytes declared as JPEG -> mime mismatch
    const spoofedPngAsJpeg = `data:image/jpeg;base64,${VALID_PNG_BYTES.toString('base64')}`;
    const mismatchRes = validateAnalyzeExpiryRequest({ imageBase64: spoofedPngAsJpeg });
    assert.equal(mismatchRes.ok, false);
    if (!mismatchRes.ok) {
      assert.equal(mismatchRes.status, 400);
      assert.equal(mismatchRes.code, 'gemini/mime-mismatch');
    }

    // HTML bytes declared as JPEG -> invalid binary signature
    const htmlAsJpeg = `data:image/jpeg;base64,${Buffer.from('<html><script>alert(1)</script></html>').toString('base64')}`;
    const fakeRes = validateAnalyzeExpiryRequest({ imageBase64: htmlAsJpeg });
    assert.equal(fakeRes.ok, false);
    if (!fakeRes.ok) {
      assert.equal(fakeRes.status, 400);
      assert.equal(fakeRes.code, 'gemini/invalid-image-content');
    }

    assert.equal(detectExpiryImageMimeType(Buffer.from([0x00, 0x01])), null);
  });

  it('4. Rejects invalid, corrupted, non-canonical, empty, or raw non-URI Base64 payloads', () => {
    const badImages = [
      '',
      '   ',
      'data:image/jpeg;base64,',
      'data:image/jpeg;base64,abc', // length % 4 !== 0
      'data:image/jpeg;base64,***not-base64***',
      `data:image/jpeg;base64,${VALID_JPEG_BYTES.toString('base64').slice(0, 6)} ${VALID_JPEG_BYTES.toString('base64').slice(6)}`,
      VALID_JPEG_BYTES.toString('base64'), // missing data URI prefix
    ];

    for (const bad of badImages) {
      const res = validateAnalyzeExpiryRequest({ imageBase64: bad });
      assert.equal(res.ok, false, `Expected failure for "${bad.slice(0, 32)}"`);
      if (!res.ok) {
        assert.equal(res.status, 400);
      }
    }

    // Non-canonical trailing padding bits (last char changed so decoded bytes match differently)
    const canonical = Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64'); // "/9j/4A=="
    assert.equal(canonical.endsWith('A=='), true);
    const nonCanonical = canonical.slice(0, -3) + 'B==';
    const nonCanonRes = validateAnalyzeExpiryRequest({
      imageBase64: `data:image/jpeg;base64,${nonCanonical}`,
    });
    assert.equal(nonCanonRes.ok, false);
    if (!nonCanonRes.ok) {
      assert.equal(nonCanonRes.status, 400);
      assert.equal(nonCanonRes.code, 'gemini/invalid-base64');
    }
  });

  it('5. Rejects non-object bodies, missing imageBase64, unexpected fields (incl. body apiKeyOverride), and invalid language/header', () => {
    for (const badBody of [null, undefined, [], 'hello', 123, true]) {
      const res = validateAnalyzeExpiryRequest(badBody);
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.status, 400);
        assert.equal(res.code, 'gemini/invalid-body');
      }
    }

    const missingImg = validateAnalyzeExpiryRequest({ language: 'ka' });
    assert.equal(missingImg.ok, false);
    if (!missingImg.ok) {
      assert.equal(missingImg.status, 400);
      assert.equal(missingImg.code, 'gemini/missing-parameter');
    }

    const extraField = validateAnalyzeExpiryRequest({
      imageBase64: VALID_JPEG_URI,
      apiKeyOverride: 'AIzaFakeSecretAttempt12345',
    });
    assert.equal(extraField.ok, false);
    if (!extraField.ok) {
      assert.equal(extraField.status, 400);
      assert.equal(extraField.code, 'gemini/unexpected-fields');
      assert.equal(extraField.error.includes('AIzaFakeSecretAttempt'), false);
    }

    const badLang = validateAnalyzeExpiryRequest({ imageBase64: VALID_JPEG_URI, language: 'fr' });
    assert.equal(badLang.ok, false);
    if (!badLang.ok) {
      assert.equal(badLang.status, 400);
      assert.equal(badLang.code, 'gemini/invalid-parameter');
    }

    const badHeader = validateAnalyzeExpiryRequest(
      { imageBase64: VALID_JPEG_URI },
      { customApiKeyHeader: 'bad key\r\ninjection' }
    );
    assert.equal(badHeader.ok, false);
    if (!badHeader.ok) {
      assert.equal(badHeader.status, 400);
      assert.equal(badHeader.code, 'gemini/invalid-header');
    }
  });

  it('6. Enforces Content-Length, base64 character length, and decoded binary size limits (HTTP 413)', () => {
    const oversizedHeader = validateAnalyzeExpiryRequest(
      { imageBase64: VALID_JPEG_URI },
      { contentLengthHeader: String(GEMINI_LIMITS.MAX_IMAGE_BODY_BYTES + 1) }
    );
    assert.equal(oversizedHeader.ok, false);
    if (!oversizedHeader.ok) {
      assert.equal(oversizedHeader.status, 413);
      assert.equal(oversizedHeader.code, 'gemini/payload-too-large');
    }

    const bigBuffer = Buffer.alloc(MAX_EXPIRY_IMAGE_BYTES + 64, 0x11);
    bigBuffer[0] = 0xff;
    bigBuffer[1] = 0xd8;
    bigBuffer[2] = 0xff;
    const bigUri = `data:image/jpeg;base64,${bigBuffer.toString('base64')}`;
    const oversizedImg = validateAnalyzeExpiryRequest({ imageBase64: bigUri });
    assert.equal(oversizedImg.ok, false);
    if (!oversizedImg.ok) {
      assert.equal(oversizedImg.status, 413);
      assert.equal(oversizedImg.code, 'gemini/payload-too-large');
      assert.equal(oversizedImg.error.includes('base64,'), false);
    }
  });

  it('7. Live HTTP endpoint enforces POST-only (405), malformed JSON (400), oversized body (413), validation errors, and clean EXP-01 passthrough', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    const app = createApiApp({
      verifyIdToken: async () => ({ uid: 'test-uid-exp28', email: 'staff@example.com' }),
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const addr = server.address() as { port: number };
      const url = `http://127.0.0.1:${addr.port}/api/gemini/analyze-expiry`;
      const authHeaders = { Authorization: 'Bearer mock-valid-token' };

      // 1) Non-POST -> 405 Method Not Allowed
      const getResp = await fetch(url, { method: 'GET', headers: authHeaders });
      assert.equal(getResp.status, 405);
      assert.equal(getResp.headers.get('allow'), 'POST');

      // 2) Malformed JSON -> 400 without stack trace
      const badJsonResp = await fetch(url, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: '{malformed json',
      });
      assert.equal(badJsonResp.status, 400);
      const badJsonBody = await badJsonResp.json();
      assert.equal(badJsonBody.code, 'gemini/invalid-body');
      assert.equal('stack' in badJsonBody, false);

      // 3) Array JSON body -> 400
      const arrayResp = await fetch(url, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify([VALID_JPEG_URI]),
      });
      assert.equal(arrayResp.status, 400);
      assert.equal((await arrayResp.json()).code, 'gemini/invalid-body');

      // 4) Non-JSON Content-Type -> 400 (never crashes or processes raw body)
      const textResp = await fetch(url, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'text/plain' },
        body: VALID_JPEG_URI,
      });
      assert.equal(textResp.status, 400);

      // 5) Unsupported MIME -> 415
      const svgResp = await fetch(url, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`,
        }),
      });
      assert.equal(svgResp.status, 415);

      // 6) Oversized body (> 2 MB express.json ceiling) -> 413
      const hugePayload = JSON.stringify({
        imageBase64: `data:image/jpeg;base64,${'A'.repeat(2_200_000)}`,
      });
      const hugeResp = await fetch(url, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: hugePayload,
      });
      assert.equal(hugeResp.status, 413);

      // 7) Valid JPEG & PNG pass validation and hit EXP-01's classified 503 when key missing
      for (const uri of [VALID_JPEG_URI, VALID_PNG_URI]) {
        const okResp = await fetch(url, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageBase64: uri, language: 'ka' }),
        });
        assert.equal(okResp.status, 503);
        const okBody = await okResp.json();
        assert.equal(okBody.code, 'gemini/configuration-missing');
        assert.equal(okBody.error.includes('GEMINI_API_KEY'), false);
        assert.equal(JSON.stringify(okBody).includes('base64,'), false);
      }
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      }
    }
  });
});
