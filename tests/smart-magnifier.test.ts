import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAGNIFIER_MAX_ZOOM,
  MAGNIFIER_MIN_ZOOM,
  buildCameraConstraintAttempts,
  clampPanOffset,
  clampZoom,
  classifyCameraError,
  computePinchZoom,
  computeZoomDistribution,
  getHardwareZoomRange,
  getTouchDistance,
  stepZoom,
} from '../src/lib/magnifierUtils.js';
import { resolveRouteSeoMetadata } from '../src/lib/seo.js';
import { matchCommandRoute } from '../src/lib/commandRoutes.js';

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

  it('4. Calculates touch distance and pinch-to-zoom magnification accurately', () => {
    const dist = getTouchDistance({ clientX: 0, clientY: 0 }, { clientX: 30, clientY: 40 });
    assert.equal(dist, 50);

    assert.equal(computePinchZoom(2, 100, 150), 3);
    assert.equal(computePinchZoom(2, 100, 20), 1);
    assert.equal(computePinchZoom(4, 100, 300), 6);
    assert.equal(computePinchZoom(2.5, 0, 100), 2.5);
  });

  it('5. Clamps frozen-frame pan offsets inside scaled viewport bounds', () => {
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

  it('6. Prefers rear environment camera first with progressive fallbacks', () => {
    const attempts = buildCameraConstraintAttempts();
    assert.equal(attempts.length, 3);
    assert.deepEqual((attempts[0].video as MediaTrackConstraints).facingMode, { ideal: 'environment' });
    assert.equal((attempts[1].video as MediaTrackConstraints).facingMode, 'environment');
    assert.equal(attempts[2].video, true);
    assert.equal(attempts.every((c) => c.audio === false), true);
  });

  it('7. Maps camera permission/device/HTTPS errors clearly in ka and en', () => {
    const deniedKa = classifyCameraError({ name: 'NotAllowedError' }, 'ka', true);
    assert.equal(deniedKa.code, 'permission_denied');
    assert.ok(deniedKa.title.length > 0 && deniedKa.message.length > 0);

    const insecureEn = classifyCameraError(null, 'en', false);
    assert.equal(insecureEn.code, 'insecure_context');

    const busyEn = classifyCameraError({ name: 'NotReadableError' }, 'en', true);
    assert.equal(busyEn.code, 'in_use');
  });

  it('8. Registers /magnifier as private noindex workspace route and searchable command route', () => {
    const seo = resolveRouteSeoMetadata({ pathname: '/magnifier', language: 'ka' });
    assert.equal(seo.indexable, false);
    assert.equal(seo.robots, 'noindex, nofollow');
    assert.equal(seo.canonicalUrl, null);

    const matchesKa = matchCommandRoute('ლუპა');
    assert.ok(matchesKa.some((r) => r.view === 'magnifier'));

    const matchesEn = matchCommandRoute('magnifier');
    assert.ok(matchesEn.some((r) => r.view === 'magnifier'));
  });
});
