import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GEMINI_LIMITS,
  MAX_EXPIRY_IMAGE_BYTES,
} from '../src/lib/geminiValidation.js';
import {
  AI_HARD_MAX_DATA_URL_CHARS,
  AI_HARD_MAX_DECODED_BYTES,
  AI_INITIAL_JPEG_QUALITY,
  AI_TARGET_MAX_DATA_URL_CHARS,
  computeAiCropSourceRect,
  estimateJpegDataUrlBytes,
  optimizeAiImageForUpload,
} from '../src/lib/magnifierImageProcessing.js';
import { translations } from '../src/translations.js';

function fakeJpegDataUrl(payloadChars: number): string {
  const alignedLen = Math.max(120, Math.floor(payloadChars / 4) * 4);
  return `data:image/jpeg;base64,${'A'.repeat(alignedLen)}`;
}

describe('EXP-09 — Image Size & Optimization for Gemini Expiry Analysis', () => {
  it('1. Derives safe target ceiling directly from real GEMINI_LIMITS with 20% headroom', () => {
    assert.equal(AI_HARD_MAX_DATA_URL_CHARS, GEMINI_LIMITS.MAX_IMAGE_BASE64_CHARS);
    assert.equal(AI_HARD_MAX_DECODED_BYTES, MAX_EXPIRY_IMAGE_BYTES);
    assert.equal(AI_TARGET_MAX_DATA_URL_CHARS, Math.floor(GEMINI_LIMITS.MAX_IMAGE_BASE64_CHARS * 0.8));
    assert.ok(AI_TARGET_MAX_DATA_URL_CHARS < AI_HARD_MAX_DATA_URL_CHARS);
    assert.equal(AI_INITIAL_JPEG_QUALITY, 0.92);
  });

  it('2. Leaves small/normal images untouched on attempt #1 at native dimensions and quality 0.92', () => {
    const calls: Array<{ width: number; height: number; quality: number }> = [];
    const outcome = optimizeAiImageForUpload({ width: 640, height: 240 }, (width, height, quality) => {
      calls.push({ width, height, quality });
      return fakeJpegDataUrl(180_000);
    });

    assert.equal(outcome.ok, true);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], { width: 640, height: 240, quality: 0.92 });
    if (outcome.ok) {
      assert.equal(outcome.result.compressed, false);
      assert.equal(outcome.result.resized, false);
      assert.equal(outcome.result.width, 640);
      assert.equal(outcome.result.height, 240);
      assert.equal(outcome.result.quality, 0.92);
      assert.ok(outcome.result.dataUrlLength <= AI_TARGET_MAX_DATA_URL_CHARS);
    }
  });

  it('3. Compresses oversized images by stepping JPEG quality gently before downscaling', () => {
    const calls: Array<{ width: number; height: number; quality: number }> = [];
    const outcome = optimizeAiImageForUpload({ width: 1600, height: 1000 }, (width, height, quality) => {
      calls.push({ width, height, quality });
      // Simulate heavy texture: 0.92 -> 1.65M, 0.85 -> 1.32M, 0.78 -> 1.05M (fits target!)
      if (quality >= 0.9) return fakeJpegDataUrl(1_650_000);
      if (quality >= 0.8) return fakeJpegDataUrl(1_320_000);
      return fakeJpegDataUrl(1_050_000);
    });

    assert.equal(outcome.ok, true);
    if (outcome.ok) {
      assert.equal(outcome.result.compressed, true);
      assert.equal(outcome.result.resized, false);
      assert.equal(outcome.result.width, 1600);
      assert.equal(outcome.result.height, 1000);
      assert.equal(outcome.result.quality, 0.78);
      assert.equal(outcome.result.attempts, 3);
      assert.ok(outcome.result.dataUrlLength <= AI_TARGET_MAX_DATA_URL_CHARS);
      assert.ok(outcome.result.dataUrlLength <= GEMINI_LIMITS.MAX_IMAGE_BASE64_CHARS);
      assert.ok(outcome.result.estimatedBytes <= MAX_EXPIRY_IMAGE_BYTES);
    }
  });

  it('4. Progressively downscales very large images while preserving exact aspect ratio', () => {
    const origW = 1600;
    const origH = 900;
    const origAspect = origW / origH;
    const seenSizes: string[] = [];

    const outcome = optimizeAiImageForUpload({ width: origW, height: origH }, (width, height, quality) => {
      seenSizes.push(`${width}x${height}`);
      // Stay over target until max side drops to 1024px
      if (Math.max(width, height) > 1024) {
        return fakeJpegDataUrl(1_700_000);
      }
      return fakeJpegDataUrl(quality >= 0.8 ? 900_000 : 700_000);
    });

    assert.equal(outcome.ok, true);
    if (outcome.ok) {
      assert.equal(outcome.result.resized, true);
      assert.equal(outcome.result.compressed, true);
      assert.equal(Math.max(outcome.result.width, outcome.result.height), 1024);
      const newAspect = outcome.result.width / outcome.result.height;
      assert.ok(Math.abs(newAspect - origAspect) < 0.01, `Aspect ratio drifted: ${origAspect} vs ${newAspect}`);
      // JSON payload stays well inside server 2 MB ceiling
      const jsonBytes = Buffer.byteLength(
        JSON.stringify({ imageBase64: outcome.result.dataUrl, language: 'ka' }),
        'utf8'
      );
      assert.ok(jsonBytes < GEMINI_LIMITS.MAX_IMAGE_BODY_BYTES);
      assert.ok(seenSizes.includes('1600x900'));
      assert.ok(seenSizes.includes('1280x720'));
      assert.ok(seenSizes.includes('1024x576'));
    }
  });

  it('5. Never upscales a small crop during optimization retries', () => {
    const widthsSeen: number[] = [];
    const heightsSeen: number[] = [];

    const outcome = optimizeAiImageForUpload({ width: 420, height: 180 }, (width, height) => {
      widthsSeen.push(width);
      heightsSeen.push(height);
      // Force all attempts to fail target so every downscale candidate is exercised
      return fakeJpegDataUrl(1_800_000);
    });

    assert.deepEqual(outcome, { ok: false, reason: 'payload_too_large' });
    assert.ok(widthsSeen.length >= 4);
    assert.ok(widthsSeen.every((w) => w <= 420));
    assert.ok(heightsSeen.every((h) => h <= 180));
  });

  it('6. Returns controlled errors for invalid dimensions, empty/corrupt output, or throwing encoder', () => {
    assert.deepEqual(
      optimizeAiImageForUpload({ width: 0, height: 200 }, () => fakeJpegDataUrl(500)),
      { ok: false, reason: 'invalid_dimensions' }
    );
    assert.deepEqual(
      optimizeAiImageForUpload({ width: Number.NaN, height: 200 }, () => fakeJpegDataUrl(500)),
      { ok: false, reason: 'invalid_dimensions' }
    );
    assert.deepEqual(
      optimizeAiImageForUpload({ width: 400, height: 200 }, () => ''),
      { ok: false, reason: 'invalid_encoded_image' }
    );
    assert.deepEqual(
      optimizeAiImageForUpload({ width: 400, height: 200 }, () => 'data:image/png;base64,AAAA'),
      { ok: false, reason: 'invalid_encoded_image' }
    );
    assert.deepEqual(
      optimizeAiImageForUpload({ width: 400, height: 200 }, () => {
        throw new Error('Canvas tainted');
      }),
      { ok: false, reason: 'invalid_encoded_image' }
    );

    assert.equal(estimateJpegDataUrlBytes(`data:image/jpeg;base64,${'A'.repeat(12)}`), 9);
    assert.equal(estimateJpegDataUrlBytes(`data:image/jpeg;base64,${'A'.repeat(10)}==`), 7);
  });

  it('7. Falls back to the smallest valid result inside hard limit if target margin cannot be reached', () => {
    const outcome = optimizeAiImageForUpload({ width: 1400, height: 900 }, (_w, _h, quality) => {
      // Between 1.2M target and 1.5M hard limit
      return fakeJpegDataUrl(quality >= 0.8 ? 1_400_000 : 1_300_000);
    });

    assert.equal(outcome.ok, true);
    if (outcome.ok) {
      assert.ok(outcome.result.dataUrlLength <= AI_HARD_MAX_DATA_URL_CHARS);
      assert.equal(outcome.result.dataUrlLength, 'data:image/jpeg;base64,'.length + 1_300_000);
    }
  });

  it('8. Preserves EXP-02 cropRect coordinates and integrates errImageTooLarge in SmartMagnifierView', () => {
    const rectBefore = computeAiCropSourceRect(
      { width: 360, height: 540 },
      { width: 1920, height: 1080 },
      { x: 0, y: 0 },
      1,
      true
    );
    assert.ok(rectBefore !== null);
    assert.ok(rectBefore.sw > 0 && rectBefore.sh > 0);
    assert.ok(rectBefore.sw < 1920 * 0.5 && rectBefore.sh < 1080 * 0.5);

    const viewSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/SmartMagnifierView.tsx'),
      'utf8'
    );
    assert.equal(viewSource.includes('optimizeAiImageForUpload('), true);
    assert.equal(viewSource.includes('t.errImageTooLarge'), true);
    assert.equal(viewSource.includes('cropRect.sx'), true);
    assert.equal(viewSource.includes('cropRect.sy'), true);
    assert.equal(typeof translations.en.magnifier.errImageTooLarge, 'string');
    assert.equal(translations.en.magnifier.errImageTooLarge.length > 0, true);
    assert.equal(typeof translations.ka.magnifier.errImageTooLarge, 'string');
    assert.equal(translations.ka.magnifier.errImageTooLarge.length > 0, true);
  });
});
