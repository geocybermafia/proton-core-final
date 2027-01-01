import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AI_CROP_MAX_DIMENSION,
  AI_CROP_MIN_DIMENSION,
  computeAiCropSourceRect,
  computeAiTargetDimensions,
  computeReadingAreaSourceRect,
  validateAiEncodedImageDataUrl,
} from '../src/lib/magnifierImageProcessing.js';
import { translations } from '../src/translations.js';

describe('EXP-02 — AI Reading Area Crop, Zoom/Pan & Filter Isolation', () => {
  const stage = { width: 360, height: 540 };
  const source = { width: 1920, height: 1080 };

  it('1. Crops tightly around the centered Reading Area with context margin when readingAreaActive is true', () => {
    const exactBox = computeReadingAreaSourceRect(stage, source, { x: 0, y: 0 }, 1);
    const aiCrop = computeAiCropSourceRect(stage, source, { x: 0, y: 0 }, 1, true);

    assert.ok(exactBox !== null);
    assert.ok(aiCrop !== null);

    // AI crop must fully enclose the exact Reading Area box (with context margin so edge digits aren't sliced)
    assert.ok(aiCrop!.sx <= exactBox!.sx);
    assert.ok(aiCrop!.sy <= exactBox!.sy);
    assert.ok(aiCrop!.sx + aiCrop!.sw >= exactBox!.sx + exactBox!.sw);
    assert.ok(aiCrop!.sy + aiCrop!.sh >= exactBox!.sy + exactBox!.sh);

    // Must be significantly smaller than the full 1920x1080 frame
    assert.ok(aiCrop!.sw < source.width * 0.5);
    assert.ok(aiCrop!.sh < source.height * 0.5);
  });

  it('2. Accurately maps Zoom and Pan coordinates when cropping Reading Area', () => {
    const base = computeAiCropSourceRect(stage, source, { x: 0, y: 0 }, 1, true);
    const zoomed2x = computeAiCropSourceRect(stage, source, { x: 0, y: 0 }, 2, true);
    const zoomed4x = computeAiCropSourceRect(stage, source, { x: 0, y: 0 }, 4, true);

    assert.ok(base && zoomed2x && zoomed4x);
    assert.ok(zoomed2x.sw < base.sw && zoomed2x.sh < base.sh);
    assert.ok(zoomed4x.sw < zoomed2x.sw && zoomed4x.sh < zoomed2x.sh);

    // Panning image right (+60px) reveals pixels further left (smaller sx)
    const pannedRight = computeAiCropSourceRect(stage, source, { x: 60, y: 0 }, 2, true);
    // Panning image down (+40px) reveals pixels further up (smaller sy)
    const pannedDown = computeAiCropSourceRect(stage, source, { x: 0, y: 40 }, 2, true);

    assert.ok(pannedRight && pannedDown);
    assert.ok(pannedRight.sx < zoomed2x.sx);
    assert.ok(pannedDown.sy < zoomed2x.sy);
  });

  it('3. Clips near-edge labels cleanly inside source bounds without shifting coordinates', () => {
    // At 2x zoom (effectiveDenominator = 1.0), Reading Area box is 273.6x118.8 centered at (960, 540).
    // Panning { x: 900, y: 500 } pushes the box to raw (-76.8, -19.4) -> overflows top-left edge.
    const nearTopLeft = computeAiCropSourceRect(stage, source, { x: 900, y: 500 }, 2, true);
    assert.ok(nearTopLeft !== null);
    assert.equal(nearTopLeft!.sx, 0);
    assert.equal(nearTopLeft!.sy, 0);
    assert.ok(nearTopLeft!.sx + nearTopLeft!.sw <= source.width);
    assert.ok(nearTopLeft!.sy + nearTopLeft!.sh <= source.height);
    assert.ok(nearTopLeft!.sw < 273.6, `Expected clipped width without shift, got ${nearTopLeft!.sw}`);
    assert.ok(nearTopLeft!.sh < 118.8, `Expected clipped height without shift, got ${nearTopLeft!.sh}`);

    // Panning { x: -900, y: -500 } pushes the box past bottom-right edge (1920, 1080).
    const nearBottomRight = computeAiCropSourceRect(stage, source, { x: -900, y: -500 }, 2, true);
    assert.ok(nearBottomRight !== null);
    assert.ok(nearBottomRight!.sx >= 0);
    assert.ok(nearBottomRight!.sy >= 0);
    assert.equal(nearBottomRight!.sx + nearBottomRight!.sw, source.width);
    assert.equal(nearBottomRight!.sy + nearBottomRight!.sh, source.height);
    assert.ok(nearBottomRight!.sw < 273.6, `Expected clipped width without shift, got ${nearBottomRight!.sw}`);
    assert.ok(nearBottomRight!.sh < 118.8, `Expected clipped height without shift, got ${nearBottomRight!.sh}`);

    // Base Reading Area near edge must also clip without shifting width
    // (boxWidth = 300, scale = 2 -> rawSw = 150; pan x=300 gives rawSx = -25 -> clips to sx=0, sw=125)
    const edgeBase = computeReadingAreaSourceRect(
      { width: 400, height: 400 },
      { width: 400, height: 400 },
      { x: 300, y: 0 },
      2
    );
    assert.ok(edgeBase !== null);
    assert.equal(edgeBase!.sx, 0);
    assert.equal(edgeBase!.sw, 125);
  });

  it('4. Crops exact visible viewport when readingAreaActive is false (never hidden offscreen margins)', () => {
    // Tall phone stage (360x540) showing 16:9 sensor (1920x1080) with object-cover crops left/right edges
    const visibleAt1x = computeAiCropSourceRect(stage, source, { x: 0, y: 0 }, 1, false);
    assert.ok(visibleAt1x !== null);
    assert.equal(visibleAt1x!.sy, 0);
    assert.equal(visibleAt1x!.sh, 1080);
    assert.equal(visibleAt1x!.sw, 720); // 360 / 0.5 = 720 visible pixels wide
    assert.equal(visibleAt1x!.sx, 600); // centered: (1920 - 720) / 2 = 600

    // Zooming in 2x halves visible width and height
    const visibleAt2x = computeAiCropSourceRect(stage, source, { x: 0, y: 0 }, 2, false);
    assert.ok(visibleAt2x !== null);
    assert.equal(visibleAt2x!.sw, 360);
    assert.equal(visibleAt2x!.sh, 540);
  });

  it('5. Safely rejects invalid, NaN, zero, out-of-bounds, or tiny crop regions', () => {
    // Invalid stage/source/scale/pan
    assert.equal(computeAiCropSourceRect({ width: 0, height: 540 }, source, { x: 0, y: 0 }, 1, true), null);
    assert.equal(computeAiCropSourceRect(stage, { width: 0, height: 1080 }, { x: 0, y: 0 }, 1, true), null);
    assert.equal(computeAiCropSourceRect(stage, source, { x: 0, y: 0 }, 0, true), null);
    assert.equal(computeAiCropSourceRect(stage, source, { x: 0, y: 0 }, Number.NaN, true), null);
    assert.equal(computeAiCropSourceRect(stage, source, { x: Number.POSITIVE_INFINITY, y: 0 }, 1, true), null);

    // Completely out of bounds (never produces a 1px strip!)
    assert.equal(computeAiCropSourceRect(stage, source, { x: 5000, y: 0 }, 1, true), null);
    assert.equal(computeAiCropSourceRect(stage, source, { x: -5000, y: 0 }, 1, false), null);
    assert.equal(computeReadingAreaSourceRect(stage, source, { x: 5000, y: 0 }, 1), null);

    // Tiny crop below AI_CROP_MIN_DIMENSION
    assert.equal(
      computeAiCropSourceRect(
        { width: 20, height: 20 },
        { width: 20, height: 20 },
        { x: 0, y: 0 },
        4,
        true,
        { minDimension: AI_CROP_MIN_DIMENSION }
      ),
      null
    );
  });

  it('6. Computes aspect-preserving target dimensions without upscaling blurry crops', () => {
    // Small crop preserved at native size
    assert.deepEqual(computeAiTargetDimensions({ sx: 10, sy: 10, sw: 420, sh: 160 }), {
      width: 420,
      height: 160,
    });

    // Oversized crop scaled down preserving aspect ratio to maxDimension
    const scaled = computeAiTargetDimensions({ sx: 0, sy: 0, sw: 3200, sh: 1600 }, AI_CROP_MAX_DIMENSION);
    assert.deepEqual(scaled, { width: 1600, height: 800 });

    // Invalid inputs rejected
    assert.equal(computeAiTargetDimensions({ sx: 0, sy: 0, sw: 0, sh: 100 }), null);
    assert.equal(computeAiTargetDimensions({ sx: 0, sy: 0, sw: 100, sh: Number.NaN }), null);
  });

  it('7. Validates encoded JPEG data URLs and rejects empty or wrong-format payloads', () => {
    const valid = `data:image/jpeg;base64,${'A'.repeat(200)}`;
    assert.equal(validateAiEncodedImageDataUrl(valid), true);
    assert.equal(validateAiEncodedImageDataUrl(''), false);
    assert.equal(validateAiEncodedImageDataUrl('data:image/jpeg;base64,'), false);
    assert.equal(validateAiEncodedImageDataUrl('data:image/jpeg;base64,abc'), false);
    assert.equal(validateAiEncodedImageDataUrl(`data:image/png;base64,${'A'.repeat(200)}`), false);
    assert.equal(validateAiEncodedImageDataUrl(null), false);
  });

  it('8. SmartMagnifierView sends cropped untouched original frame (immune to invert/high_contrast/sharp_text filters)', () => {
    const viewSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/SmartMagnifierView.tsx'),
      'utf8'
    );

    assert.equal(viewSource.includes('computeAiCropSourceRect('), true);
    assert.equal(viewSource.includes('computeAiTargetDimensions('), true);
    assert.equal(viewSource.includes('validateAiEncodedImageDataUrl('), true);
    assert.equal(viewSource.includes('originalFrozenImageDataRef.current'), true);
    // Must not blindly encode the filtered frozenCanvasRef directly for AI
    assert.equal(viewSource.includes("frozenCanvasRef.current.toDataURL"), false);
    // Localized crop error exists in both EN and KA
    assert.equal(typeof translations.en.magnifier.errCropFailed, 'string');
    assert.equal(translations.en.magnifier.errCropFailed.length > 0, true);
    assert.equal(typeof translations.ka.magnifier.errCropFailed, 'string');
    assert.equal(translations.ka.magnifier.errCropFailed.length > 0, true);
  });
});
