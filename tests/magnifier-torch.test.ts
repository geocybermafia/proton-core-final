import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getTorchCapability,
  setTorchEnabled,
} from '../src/lib/magnifierUtils.js';
import { translations } from '../src/translations.js';

interface MockTrackOptions {
  readyState?: MediaStreamTrackState;
  capabilities?: Record<string, unknown> | (() => Record<string, unknown>);
  applyConstraints?: (constraints?: MediaTrackConstraints) => Promise<void>;
}

function createMockTrack(options: MockTrackOptions = {}): MediaStreamTrack {
  return {
    readyState: options.readyState ?? 'live',
    getCapabilities:
      typeof options.capabilities === 'function'
        ? options.capabilities
        : () => options.capabilities ?? {},
    applyConstraints: options.applyConstraints ?? (async () => {}),
  } as unknown as MediaStreamTrack;
}

describe('AUD-02A — Smart Magnifier Torch / Flash', () => {
  it('1. Reports torch capability as supported only on live tracks with torch === true', () => {
    const supported = createMockTrack({ readyState: 'live', capabilities: { torch: true } });
    assert.equal(getTorchCapability(supported), true);
  });

  it('2. Reports torch capability as unsupported when missing, false, throwing, ended, or null', () => {
    assert.equal(getTorchCapability(null), false);
    assert.equal(getTorchCapability(createMockTrack({ capabilities: {} })), false);
    assert.equal(getTorchCapability(createMockTrack({ capabilities: { torch: false } })), false);
    assert.equal(
      getTorchCapability(createMockTrack({ readyState: 'ended', capabilities: { torch: true } })),
      false
    );
    assert.equal(
      getTorchCapability(
        createMockTrack({
          capabilities: () => {
            throw new Error('capabilities unavailable');
          },
        })
      ),
      false
    );
    assert.equal(getTorchCapability({ readyState: 'live' } as MediaStreamTrack), false);
  });

  it('3. Calls applyConstraints({ advanced: [{ torch: true }] }) to turn torch on', async () => {
    const calls: Array<MediaTrackConstraints | undefined> = [];
    const track = createMockTrack({
      capabilities: { torch: true },
      applyConstraints: async (constraints) => {
        calls.push(constraints);
      },
    });

    const ok = await setTorchEnabled(track, true);
    assert.equal(ok, true);
    assert.deepEqual(calls, [{ advanced: [{ torch: true }] }]);
  });

  it('4. Calls applyConstraints({ advanced: [{ torch: false }] }) to turn torch off', async () => {
    const calls: Array<MediaTrackConstraints | undefined> = [];
    const track = createMockTrack({
      capabilities: { torch: true },
      applyConstraints: async (constraints) => {
        calls.push(constraints);
      },
    });

    const ok = await setTorchEnabled(track, false);
    assert.equal(ok, true);
    assert.deepEqual(calls, [{ advanced: [{ torch: false }] }]);
  });

  it('5. Returns false safely without crashing when applyConstraints rejects', async () => {
    const track = createMockTrack({
      capabilities: { torch: true },
      applyConstraints: async () => {
        throw new Error('NotSupportedError: torch rejected');
      },
    });

    assert.equal(await setTorchEnabled(track, true), false);
    assert.equal(await setTorchEnabled(track, false), false);
  });

  it('6. Rejects null, ended, or unsupported tracks without invoking applyConstraints', async () => {
    let applyCalled = 0;
    const endedTrack = createMockTrack({
      readyState: 'ended',
      capabilities: { torch: true },
      applyConstraints: async () => {
        applyCalled += 1;
      },
    });
    const unsupportedTrack = createMockTrack({
      readyState: 'live',
      capabilities: { zoom: { min: 1, max: 4 } },
      applyConstraints: async () => {
        applyCalled += 1;
      },
    });
    const noApplyTrack = {
      readyState: 'live',
      getCapabilities: () => ({ torch: true }),
    } as unknown as MediaStreamTrack;

    assert.equal(await setTorchEnabled(null, true), false);
    assert.equal(await setTorchEnabled(endedTrack, true), false);
    assert.equal(await setTorchEnabled(unsupportedTrack, true), false);
    assert.equal(await setTorchEnabled(noApplyTrack, true), false);
    assert.equal(applyCalled, 0);
  });

  it('7. Renders compact Torch UI button only when supported, ready, and live with existing Zap & EN/KA labels', () => {
    const viewSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/SmartMagnifierView.tsx'),
      'utf8'
    );

    // Visibility strictly gated on capability, ready camera, and non-frozen live state
    assert.match(
      viewSource,
      /isTorchSupported\s*&&\s*cameraStatus\s*===\s*'ready'\s*&&\s*!isFrozen/
    );
    // Uses existing Zap icon, flashOn/flashOff labels, aria-label, aria-pressed, and >= 44px touch target
    assert.match(viewSource, /<Zap\s+size=\{18\}/);
    assert.match(viewSource, /aria-label=\{isTorchOn \? t\.flashOff : t\.flashOn\}/);
    assert.match(viewSource, /aria-pressed=\{isTorchOn\}/);
    assert.match(viewSource, /min-w-\[44px\]\s+min-h-\[44px\]/);
    assert.match(viewSource, /onClick=\{handleTorchToggle\}/);

    // Ensure Tap-to-Focus was NOT modified / wired up in this task
    assert.equal(viewSource.includes('applyTapToFocus('), false);

    // Translations exist in both EN and KA
    for (const lang of ['en', 'ka'] as const) {
      assert.ok(translations[lang].magnifier.flashOn.trim().length > 0);
      assert.ok(translations[lang].magnifier.flashOff.trim().length > 0);
    }
  });

  it('8. Wires safe best-effort Torch shutdown on Freeze, Resume, stopCameraStream/Unmount, and protects against races', () => {
    const viewSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/SmartMagnifierView.tsx'),
      'utf8'
    );

    // Checks capability during startCamera and guards stale sessions
    assert.match(viewSource, /const sessionId = cameraSessionRef\.current;/);
    assert.match(viewSource, /setIsTorchSupported\(getTorchCapability\(primaryTrack\)\)/);
    assert.match(viewSource, /sessionId !== cameraSessionRef\.current/);

    // Single-flight toggle updates isTorchOn only when setTorchEnabled returns true
    assert.match(viewSource, /if \(torchToggleInFlightRef\.current\) return;/);
    assert.match(viewSource, /const applied = await setTorchEnabled\(track, nextEnabled\);/);
    assert.match(viewSource, /if \(applied\)\s*\{\s*isTorchOnRef\.current = nextEnabled;\s*setIsTorchOn\(nextEnabled\);\s*\}/);

    // Best-effort turn-off declared once and invoked in stopCameraStream (also used on unmount), Freeze, and Resume
    assert.match(viewSource, /const turnOffTorchBestEffort = useCallback/);
    const turnOffMatches = viewSource.match(/turnOffTorchBestEffort\(/g) || [];
    assert.equal(
      turnOffMatches.length,
      3,
      `Expected 3 calls to turnOffTorchBestEffort (stopCameraStream, Freeze, Resume); found ${turnOffMatches.length}`
    );
    assert.match(viewSource, /if \(track\.readyState !== 'live'\)|if \(!track \|\| track\.readyState !== 'live'\) return;/);
    assert.match(viewSource, /setIsTorchOn\(false\);\s*setIsTorchSupported\(false\);/);
  });
});
