import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAGNIFIER_MAX_ZOOM,
  MAGNIFIER_MIN_ZOOM,
  buildCameraConstraintAttempts,
  clampPanOffset,
  clampZoom,
  classifyCameraError,
  computeFrozenScale,
  computePinchZoom,
  computeZoomDistribution,
  getCameraErrorByCode,
  getHardwareZoomRange,
  getTouchDistance,
  isDuplicateExpiryCheck,
  stepZoom,
  validateExpiryDateInput,
} from '../src/lib/magnifierUtils.js';
import { resolveRouteSeoMetadata } from '../src/lib/seo.js';
import { matchCommandRoute } from '../src/lib/commandRoutes.js';
import { translations } from '../src/translations.js';

describe('PROTON Smart Magnifier Utilities & Routing', () => {
  it('1. Clamps and steps zoom strictly within [1, 6]', () => {
    assert.equal(clampZoom(0.2), MAGNIFIER_MIN_ZOOM);
    assert.equal(clampZoom(99), MAGNIFIER_MAX_ZOOM);
    assert.equal(clampZoom(Number.NaN), MAGNIFIER_MIN_ZOOM);
    assert.equal(stepZoom(1, 0.5), 1.5);
    assert.equal(stepZoom(1.5, -0.5), 1);
    assert.equal(stepZoom(1, -0.5), 1);
    assert.equal(stepZoom(5.5, 1), 6);
  });

  it('2. Extracts valid hardware zoom capabilities and falls back cleanly when unsupported', () => {
    assert.deepEqual(
      getHardwareZoomRange({ zoom: { min: 1, max: 8, step: 0.1 } }),
      { min: 1, max: 8, step: 0.1 }
    );
    assert.equal(getHardwareZoomRange({}), null);
    assert.equal(getHardwareZoomRange(null), null);
    assert.equal(getHardwareZoomRange({ zoom: { min: 100, max: 400 } }), null);
    assert.equal(getHardwareZoomRange({ zoom: { min: 4, max: 4 } }), null);
  });

  it('3. Distributes zoom between hardware optical/sensor zoom and digital scale', () => {
    const hw = { min: 1, max: 4, step: 0.1 };
    assert.deepEqual(computeZoomDistribution(2.5, hw), {
      hardwareZoom: 2.5,
      digitalScale: 1,
    });
    assert.deepEqual(computeZoomDistribution(6, hw), {
      hardwareZoom: 4,
      digitalScale: 1.5,
    });
    assert.deepEqual(computeZoomDistribution(3, null), {
      hardwareZoom: null,
      digitalScale: 3,
    });
  });

  it('4. Keeps frozen scale >= 1.0 even when hardware zoom was baked in before freezing', () => {
    assert.equal(computeFrozenScale(1, 2.5), 1);
    assert.equal(computeFrozenScale(2, 2.5), 1);
    assert.equal(computeFrozenScale(2.5, 2.5), 1);
    assert.equal(computeFrozenScale(5, 2.5), 2);
    assert.equal(computeFrozenScale(3, 1), 3);
    assert.equal(computeFrozenScale(1, 0), 1);
    assert.equal(computeFrozenScale(Number.NaN, 2), 1);
  });

  it('5. Calculates touch distance and pinch-to-zoom magnification accurately', () => {
    const dist = getTouchDistance({ clientX: 0, clientY: 0 }, { clientX: 30, clientY: 40 });
    assert.equal(dist, 50);

    assert.equal(computePinchZoom(2, 100, 150), 3);
    assert.equal(computePinchZoom(2, 100, 20), 1);
    assert.equal(computePinchZoom(4, 100, 300), 6);
    assert.equal(computePinchZoom(2.5, 0, 100), 2.5);
  });

  it('6. Clamps frozen-frame pan offsets inside scaled viewport bounds', () => {
    assert.deepEqual(
      clampPanOffset({ x: 120, y: -80 }, 1, { width: 400, height: 600 }),
      { x: 0, y: 0 }
    );
    assert.deepEqual(
      clampPanOffset({ x: 500, y: -500 }, 2, { width: 400, height: 600 }),
      { x: 200, y: -300 }
    );
    assert.deepEqual(
      clampPanOffset({ x: 50, y: -40 }, 2, { width: 400, height: 600 }),
      { x: 50, y: -40 }
    );
  });

  it('7. Prefers rear environment camera first with progressive fallbacks', () => {
    const attempts = buildCameraConstraintAttempts();
    assert.equal(attempts.length, 3);
    assert.deepEqual((attempts[0].video as MediaTrackConstraints).facingMode, { ideal: 'environment' });
    assert.equal((attempts[1].video as MediaTrackConstraints).facingMode, 'environment');
    assert.equal(attempts[2].video, true);
    assert.equal(attempts.every((c) => c.audio === false), true);
  });

  it('8. Maps and re-translates camera errors cleanly without developer localhost jargon', () => {
    const deniedKa = classifyCameraError({ name: 'NotAllowedError' }, 'ka', true);
    assert.equal(deniedKa.code, 'permission_denied');
    assert.ok(deniedKa.title.length > 0 && deniedKa.message.length > 0);

    const insecureEn = classifyCameraError(null, 'en', false);
    const insecureKa = classifyCameraError(null, 'ka', false);
    assert.equal(insecureEn.code, 'insecure_context');
    assert.equal(insecureEn.message.toLowerCase().includes('localhost'), false);
    assert.equal(insecureKa.message.toLowerCase().includes('localhost'), false);

    const busyEn = classifyCameraError({ name: 'NotReadableError' }, 'en', true);
    assert.equal(busyEn.code, 'in_use');

    const streamEndedKa = getCameraErrorByCode('stream_ended', 'ka');
    const streamEndedEn = getCameraErrorByCode('stream_ended', 'en');
    assert.equal(streamEndedKa.code, 'stream_ended');
    assert.equal(streamEndedKa.title, 'კამერის კავშირი შეწყდა');
    assert.equal(streamEndedEn.title, 'Camera Connection Ended');
  });

  it('9. Registers /magnifier as private noindex workspace route and searchable command route', () => {
    const seo = resolveRouteSeoMetadata({ pathname: '/magnifier', language: 'ka' });
    assert.equal(seo.indexable, false);
    assert.equal(seo.robots, 'noindex, nofollow');
    assert.equal(seo.canonicalUrl, null);

    const matchesKa = matchCommandRoute('ლუპა');
    assert.ok(matchesKa.some((r) => r.view === 'magnifier'));

    const matchesEn = matchCommandRoute('magnifier');
    assert.ok(matchesEn.some((r) => r.view === 'magnifier'));
  });

  it('10. Separates camera lifecycle from language/mode state and enforces centralized standardized terminology', () => {
    const viewSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/SmartMagnifierView.tsx'),
      'utf8'
    );
    const translationsSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/translations.ts'),
      'utf8'
    );
    const appSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.tsx'),
      'utf8'
    );

    // Camera lifecycle independence from language prop and readability state
    assert.equal(viewSource.includes('const languageRef = useRef'), true);
    assert.equal(viewSource.includes('}, [stopCameraStream]);'), true);
    assert.equal(viewSource.includes('[isKa, language, stopCameraStream]'), false);
    assert.equal(
      viewSource.includes('setCameraError((prev) => (prev ? getCameraErrorByCode(prev.code, language) : null));'),
      true
    );
    assert.equal(viewSource.includes('translations[language].magnifier'), true);

    // Standardized terminology and Phase 1 localization invariants in translations.ts
    for (const requiredTerm of [
      'ვადის კონტროლი',
      'გადიდება',
      'შემცირება',
      'კადრის გაყინვა',
      'კამერაზე დაბრუნება',
      'საწყისი გადიდება',
      'პირდაპირი ხედი',
      'კამერის გამოსახულება',
      'სმარტ წაკითხვა',
      'მაღალი კონტრასტი',
      'შავ-თეთრი',
      'ინვერსია',
      'მკვეთრი ტექსტი',
      'პარამეტრები',
      'ორიგინალი',
      'გაუმჯობესებული',
      'წაკითხვის ზონა',
      'Expiry Control',
      'Zoom In',
      'Zoom Out',
      'Freeze Frame',
      'Resume Camera',
      'Reset Zoom',
      'Live Camera',
      'Camera Preview',
      'Smart Readability',
      'High Contrast',
      'Grayscale',
      'Invert',
      'Sharp Text',
      'Reset Adjustments',
      'Reading Area',
    ]) {
      assert.equal(translationsSource.includes(requiredTerm), true, `Missing required translation term: ${requiredTerm}`);
    }

    for (const forbiddenString of [
      'კამერის განახლება',
      'ზუმის გაზრდა',
      'ზუმის შემცირება',
      'გამოიყენეთ ზუმი',
      '1x-ზე დაბრუნება',
      'frozenDimensions',
    ]) {
      assert.equal(viewSource.includes(forbiddenString), false, `Forbidden inconsistent string present: ${forbiddenString}`);
    }

    assert.equal(appSource.includes("'SMART MAGNIFIER'"), false);
  });
});

describe('PROTON Smart Magnifier Phase 1 — Readability & Image Processing', async () => {
  const {
    buildLiveVideoCssFilter,
    clampAdjustment,
    computeReadingAreaSourceRect,
    hasActiveEnhancements,
    processPixelBuffer,
    resolveReadabilityParams,
  } = await import('../src/lib/magnifierImageProcessing.js');

  it('11. Returns exact original pixels and CSS filter "none" in Normal mode', () => {
    const src = new Uint8ClampedArray([
      40, 80, 120, 255,
      200, 210, 220, 255,
    ]);
    const snapshot = new Uint8ClampedArray(src);
    const normal = resolveReadabilityParams('normal', {});

    assert.equal(hasActiveEnhancements(normal), false);
    assert.equal(buildLiveVideoCssFilter(normal), 'none');

    const out = processPixelBuffer(src, 2, 1, normal);
    assert.deepEqual(Array.from(out), Array.from(snapshot));
    assert.deepEqual(Array.from(src), Array.from(snapshot));
  });

  it('12. High Contrast widens tonal separation of faint low-contrast text without destroying digits', () => {
    // Faint dark text (95) on muted background (145)
    const src = new Uint8ClampedArray([
      95, 95, 95, 255,
      145, 145, 145, 255,
    ]);
    const highContrast = resolveReadabilityParams('high_contrast', {});
    const out = processPixelBuffer(src, 2, 1, highContrast);

    const originalDiff = 145 - 95;
    const enhancedDiff = out[4] - out[0];
    assert.equal(out[0], out[1]);
    assert.equal(out[1], out[2]);
    assert.ok(enhancedDiff > originalDiff, `Expected contrast gap > ${originalDiff}, got ${enhancedDiff}`);
    assert.ok(out[0] > 0 && out[4] < 255, 'Should preserve gradations without binary clipping');
  });

  it('13. Grayscale preserves luminance contours and removes chrominance; Invert flips dark/bright tones', () => {
    const colored = new Uint8ClampedArray([
      200, 100, 40, 255, // warm label background
      30, 30, 35, 255,   // dark text
    ]);

    const grayParams = resolveReadabilityParams('grayscale', {});
    const grayOut = processPixelBuffer(colored, 2, 1, grayParams);
    assert.equal(grayOut[0], grayOut[1]);
    assert.equal(grayOut[1], grayOut[2]);
    assert.ok(grayOut[0] > grayOut[4], 'Light label must stay brighter than dark text');
    assert.equal(grayOut[3], 255);

    // Light laser mark (210) on dark bottle (30)
    const darkBottle = new Uint8ClampedArray([
      30, 30, 30, 255,
      210, 210, 210, 255,
    ]);
    const invertParams = resolveReadabilityParams('invert', {});
    const invertOut = processPixelBuffer(darkBottle, 2, 1, invertParams);
    assert.ok(invertOut[0] > 200, 'Dark bottle background should become bright');
    assert.ok(invertOut[4] < 60, 'Light laser mark should become dark');
    assert.ok(buildLiveVideoCssFilter(invertParams).includes('invert(1)'));
  });

  it('14. Sharp Text sharpens real edges proportionally to intensity without amplifying minor noise', () => {
    // 5x5 image: left 2 cols = 80, right 3 cols = 170 (sharp edge at x=2), plus 1-unit micro-noise in flat area
    const w = 5;
    const h = 5;
    const src = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const base = x < 2 ? 80 : 170;
        const val = x === 0 && y === 2 ? base + 1 : base;
        src[idx] = val;
        src[idx + 1] = val;
        src[idx + 2] = val;
        src[idx + 3] = 255;
      }
    }

    const mildSharp = resolveReadabilityParams('sharp_text', { contrast: 0, sharpness: 30 });
    const strongerSharp = resolveReadabilityParams('sharp_text', { contrast: 0, sharpness: 85 });

    const mildOut = processPixelBuffer(src, w, h, mildSharp);
    const strongOut = processPixelBuffer(src, w, h, strongerSharp);

    // Edge jump at y=2 between x=1 (dark side) and x=2 (bright side)
    const idxDarkEdge = (2 * w + 1) * 4;
    const idxBrightEdge = (2 * w + 2) * 4;
    const mildEdgeGap = mildOut[idxBrightEdge] - mildOut[idxDarkEdge];
    const strongEdgeGap = strongOut[idxBrightEdge] - strongOut[idxDarkEdge];

    assert.ok(mildEdgeGap > 90, `Mild sharpening should increase edge contrast above 90 (got ${mildEdgeGap})`);
    assert.ok(strongEdgeGap > mildEdgeGap, `Higher sharpness (${strongEdgeGap}) should exceed lower sharpness (${mildEdgeGap})`);

    // Flat area pixel (x=3, y=2) should remain clean without ringing artifacts
    const idxFlat = (2 * w + 3) * 4;
    assert.equal(strongOut[idxFlat], 170);
  });

  it('15. Manual Brightness, Contrast, Gamma, Smart Readability, and Reset Adjustments behave deterministically without mutating original frame', () => {
    const original = new Uint8ClampedArray([
      128, 128, 128, 255,
      90, 90, 90, 255,
      165, 165, 165, 255,
    ]);
    const originalCopy = new Uint8ClampedArray(original);

    const brighter = processPixelBuffer(original, 3, 1, resolveReadabilityParams('normal', { brightness: 30 }));
    const darker = processPixelBuffer(original, 3, 1, resolveReadabilityParams('normal', { brightness: -30 }));
    assert.ok(brighter[0] > 128 && darker[0] < 128);

    const gammaLow = processPixelBuffer(original, 3, 1, resolveReadabilityParams('normal', { gamma: 0.7 }));
    const gammaHigh = processPixelBuffer(original, 3, 1, resolveReadabilityParams('normal', { gamma: 1.4 }));
    assert.ok(gammaLow[0] > 128, 'Gamma < 1 should lift midtones');
    assert.ok(gammaHigh[0] < 128, 'Gamma > 1 should darken midtones');

    // Sequential mode switches from the same original buffer must never mutate original and Reset returns exact original
    const smartParams = resolveReadabilityParams('smart_readability', {});
    assert.equal(smartParams.grayscale, true);
    assert.ok(smartParams.contrast > 0 && smartParams.sharpness > 0 && smartParams.gamma < 1);
    processPixelBuffer(original, 3, 1, smartParams);
    processPixelBuffer(original, 3, 1, resolveReadabilityParams('invert', {}));

    const resetParams = resolveReadabilityParams('normal', {});
    const afterReset = processPixelBuffer(original, 3, 1, resetParams);
    assert.deepEqual(Array.from(original), Array.from(originalCopy));
    assert.deepEqual(Array.from(afterReset), Array.from(originalCopy));

    assert.equal(clampAdjustment('brightness', 999), 40);
    assert.equal(clampAdjustment('contrast', -999), -40);
    assert.equal(clampAdjustment('sharpness', 150), 100);
    assert.equal(clampAdjustment('gamma', 0.1), 0.6);
  });

  it('16. Computes Reading Area crop coordinates accurately across object-cover, zoom, and pan', () => {
    const stage = { width: 360, height: 540 };
    const source = { width: 1920, height: 1080 };

    const centered = computeReadingAreaSourceRect(stage, source, { x: 0, y: 0 }, 1);
    assert.ok(centered !== null);
    assert.ok(centered!.sx > 0 && centered!.sy > 0);
    assert.ok(centered!.sw > 0 && centered!.sh > 0);

    // Zooming in 2x halves the visible source crop width/height
    const zoomed = computeReadingAreaSourceRect(stage, source, { x: 0, y: 0 }, 2);
    assert.ok(zoomed !== null);
    assert.ok(zoomed!.sw < centered!.sw && zoomed!.sh < centered!.sh);

    // Panning image right (+40px) shifts sampled window left (smaller sx)
    const pannedRight = computeReadingAreaSourceRect(stage, source, { x: 40, y: 0 }, 2);
    assert.ok(pannedRight !== null);
    assert.ok(pannedRight!.sx < zoomed!.sx);
  });

  it('17. Enforces reorganized UI/UX invariants: no hidden horizontal mode scroll, floating Adjustments sheet, bottom Reading Area dock, and theme-safe contrast', () => {
    const viewSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/SmartMagnifierView.tsx'),
      'utf8'
    );
    const appSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.tsx'),
      'utf8'
    );
    const translationsSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/translations.ts'),
      'utf8'
    );

    // No invisible horizontal scrolling strips on modes/tools
    assert.equal(viewSource.includes('overflow-x-auto no-scrollbar'), false);
    assert.equal(viewSource.includes('flex-wrap items-center gap-1.5'), true);

    // Floating bottom sheet Adjustments with 44px close & reset targets and non-shrinking overlay positioning
    assert.equal(viewSource.includes('role="dialog"'), true);
    assert.equal(viewSource.includes('aria-label={t.closeAdjustments}'), true);
    assert.equal(viewSource.includes('min-w-[44px] min-h-[44px]'), true);

    // Reading Area preview docked near bottom of camera stage instead of top-center collision
    assert.equal(viewSource.includes('absolute bottom-2.5 inset-x-3 z-20'), true);

    // Light-theme unreadable low-contrast classes removed from card/header controls
    assert.equal(viewSource.includes('text-emerald-300'), false);
    assert.equal(viewSource.includes('text-amber-300'), false);

    // MobileBottomNav suppressed exclusively for /magnifier while preserving personas/clips
    assert.equal(
      appSource.includes("isSuppressedByOverlay={activeView === 'magnifier'"),
      true
    );
    assert.equal(
      appSource.includes("(activeView === 'personas' || activeView === 'clips')"),
      true
    );

    // Close adjustments labels exist in both EN and KA
    assert.equal(translationsSource.includes('closeAdjustments: "Close adjustments"'), true);
    assert.equal(translationsSource.includes('closeAdjustments: "პარამეტრების დახურვა"'), true);
  });

  it('18. Verifies Phase 1 AI Expiry Recognition integration (server function, route, UI button and review modal)', () => {
    const serverFile = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/gemini-server.ts'),
      'utf8'
    );
    const serverAppFile = fs.readFileSync(
      path.resolve(process.cwd(), 'src/serverApp.ts'),
      'utf8'
    );
    const viewSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/SmartMagnifierView.tsx'),
      'utf8'
    );

    assert.equal(serverFile.includes('export async function analyzeExpiryDate'), true);
    assert.equal(serverAppFile.includes('/gemini/analyze-expiry'), true);
    assert.equal(viewSource.includes('handleRecognizeExpiry'), true);
    assert.equal(viewSource.includes('t.recognizeExpiry'), true);
    assert.equal(viewSource.includes('t.aiResultTitle'), true);
    assert.equal(typeof translations.en.magnifier.recognizeExpiry, 'string');
    assert.equal(translations.en.magnifier.recognizeExpiry.length > 0, true);
    assert.equal(typeof translations.ka.magnifier.recognizeExpiry, 'string');
    assert.equal(translations.ka.magnifier.recognizeExpiry.length > 0, true);
    assert.equal(typeof translations.en.magnifier.aiResultTitle, 'string');
    assert.equal(translations.en.magnifier.aiResultTitle.length > 0, true);
    assert.equal(typeof translations.ka.magnifier.aiResultTitle, 'string');
    assert.equal(translations.ka.magnifier.aiResultTitle.length > 0, true);
  });

  it('19. Validates expiry dates strictly against DD.MM.YYYY, YYYY-MM-DD, and MM/YYYY with real calendar checks', () => {
    assert.deepEqual(validateExpiryDateInput(''), { valid: false, reason: 'empty' });
    assert.deepEqual(validateExpiryDateInput('   '), { valid: false, reason: 'empty' });

    // Valid supported formats
    assert.deepEqual(validateExpiryDateInput('15.10.2026'), {
      valid: true,
      value: '15.10.2026',
      format: 'DD.MM.YYYY',
      normalizedKey: '2026-10-15',
    });
    assert.deepEqual(validateExpiryDateInput(' 2026-10-15 '), {
      valid: true,
      value: '2026-10-15',
      format: 'YYYY-MM-DD',
      normalizedKey: '2026-10-15',
    });
    assert.deepEqual(validateExpiryDateInput('08/2027'), {
      valid: true,
      value: '08/2027',
      format: 'MM/YYYY',
      normalizedKey: '2027-08',
    });
    // Leap year valid date
    assert.equal(validateExpiryDateInput('29.02.2024').valid, true);
    assert.equal(validateExpiryDateInput('2024-02-29').valid, true);

    // Invalid calendar dates & unsupported formats
    for (const invalid of [
      '32.13.2027',
      '31.04.2026',
      '29.02.2025',
      '2025-02-29',
      '2026-13-01',
      '2026-02-30',
      '00/2027',
      '13/2027',
      '08/27',
      'abc',
      '15/10/2026',
      '2026.10.15',
      '1.1.2026',
    ]) {
      assert.deepEqual(
        validateExpiryDateInput(invalid),
        { valid: false, reason: 'invalid' },
        `Expected invalid for "${invalid}"`
      );
    }
  });

  it('20. Detects duplicate expiry entries matching normalized date and recognized raw text', () => {
    const saved = [
      { expDate: '15.10.2026', rawText: 'EXP 15.10.2026' },
      { expDate: '08/2027', rawText: 'BB 08/2027' },
      { expDate: 'legacy-text-date', rawText: 'OLD LABEL' },
    ];

    // Exact duplicate
    assert.equal(
      isDuplicateExpiryCheck(saved, { expDate: '15.10.2026', rawText: 'EXP 15.10.2026' }),
      true
    );
    // Same calendar date in another supported format + extra whitespace/case
    assert.equal(
      isDuplicateExpiryCheck(saved, { expDate: '2026-10-15', rawText: '  exp   15.10.2026 ' }),
      true
    );
    // Same month/year format
    assert.equal(
      isDuplicateExpiryCheck(saved, { expDate: '08/2027', rawText: 'bb 08/2027' }),
      true
    );
    // Legacy non-standard entry remains safely readable and deduplicated by trimmed string
    assert.equal(
      isDuplicateExpiryCheck(saved, { expDate: 'legacy-text-date', rawText: 'old label' }),
      true
    );
    // Different raw text -> not duplicate
    assert.equal(
      isDuplicateExpiryCheck(saved, { expDate: '15.10.2026', rawText: 'LOT B2 EXP 15.10.2026' }),
      false
    );
    // Different date -> not duplicate
    assert.equal(
      isDuplicateExpiryCheck(saved, { expDate: '16.10.2026', rawText: 'EXP 15.10.2026' }),
      false
    );
    // Same date, empty raw text vs non-empty raw text -> not duplicate
    assert.equal(
      isDuplicateExpiryCheck(saved, { expDate: '15.10.2026', rawText: '' }),
      false
    );
  });
});

