import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  EXPIRY_CLIENT_TIMEOUT_MS,
  createExpiryRequestLifecycle,
  classifyClientExpiryFetchError,
} from '../src/lib/magnifierUtils.js';
import { translations } from '../src/translations.js';
import { GEMINI_LIMITS } from '../src/lib/geminiValidation.js';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('AUD-01 #1: creates isolated AbortController per request and blocks concurrent requests', () => {
  const lifecycle = createExpiryRequestLifecycle();
  assert.equal(lifecycle.isActive(), false);
  assert.equal(lifecycle.getActiveId(), null);

  const req1 = lifecycle.start(500);
  assert.ok(req1, 'First request handle should be created');
  assert.equal(lifecycle.isActive(), true);
  assert.equal(lifecycle.getActiveId(), req1.id);
  assert.equal(req1.signal.aborted, false);
  assert.equal(req1.isCurrent(), true);
  assert.equal(req1.getAbortReason(), null);

  // Concurrent start must be rejected while req1 is active
  const concurrent = lifecycle.start(500);
  assert.equal(concurrent, null, 'Concurrent AI request must be blocked while active');

  // Finishing req1 allows starting req2 with a fresh, isolated AbortSignal
  req1.finish();
  assert.equal(lifecycle.isActive(), false);
  assert.equal(lifecycle.getActiveId(), null);

  const req2 = lifecycle.start(500);
  assert.ok(req2, 'Second request should start after first finishes');
  assert.notEqual(req2.id, req1.id);
  assert.notEqual(req2.signal, req1.signal, 'Each request must have its own AbortSignal');
  assert.equal(req1.isCurrent(), false);
  assert.equal(req2.isCurrent(), true);

  req2.finish();
});

test('AUD-01 #2: client timeout is 50s (> 45s server timeout) and triggers abort with timeout reason', async () => {
  assert.equal(EXPIRY_CLIENT_TIMEOUT_MS, 50_000);
  assert.equal(GEMINI_LIMITS.REQUEST_TIMEOUT_MS, 45_000, 'Server 45s timeout must remain untouched');
  assert.ok(EXPIRY_CLIENT_TIMEOUT_MS > GEMINI_LIMITS.REQUEST_TIMEOUT_MS);

  const lifecycle = createExpiryRequestLifecycle();
  const req = lifecycle.start(25);
  assert.ok(req);

  let abortFired = false;
  req.signal.addEventListener('abort', () => {
    abortFired = true;
  });

  await delay(55);

  assert.equal(abortFired, true, 'Signal should abort when timeout elapses');
  assert.equal(req.signal.aborted, true);
  assert.equal(req.getAbortReason(), 'timeout');
  // activeId stays equal to req.id until finish() so catch block can report timeout and finally can clear loading
  assert.equal(req.isCurrent(), true);

  const abortErr = Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
  assert.equal(classifyClientExpiryFetchError(abortErr, req.getAbortReason()), 'timeout');

  req.finish();
  assert.equal(lifecycle.isActive(), false);
  assert.equal(req.isCurrent(), false);
});

test('AUD-01 #3: cancel("resume") aborts active signal, frees lifecycle immediately, and classifies as cancelled', () => {
  const lifecycle = createExpiryRequestLifecycle();
  const req = lifecycle.start(500);
  assert.ok(req);

  let abortFired = false;
  req.signal.addEventListener('abort', () => {
    abortFired = true;
  });

  const cancelled = lifecycle.cancel('resume');
  assert.equal(cancelled, true);
  assert.equal(abortFired, true);
  assert.equal(req.signal.aborted, true);
  assert.equal(req.getAbortReason(), 'resume');
  assert.equal(req.isCurrent(), false);
  assert.equal(lifecycle.isActive(), false);
  assert.equal(lifecycle.getActiveId(), null);

  // Calling cancel again when idle returns false
  assert.equal(lifecycle.cancel('resume'), false);

  const abortErr = Object.assign(new Error('Aborted'), { name: 'AbortError' });
  assert.equal(classifyClientExpiryFetchError(abortErr, req.getAbortReason()), 'cancelled');
});

test('AUD-01 #4: cancel("unmount") aborts active signal, clears timer, and classifies as cancelled', async () => {
  const lifecycle = createExpiryRequestLifecycle();
  const req = lifecycle.start(30);
  assert.ok(req);

  assert.equal(lifecycle.cancel('unmount'), true);
  assert.equal(req.signal.aborted, true);
  assert.equal(req.getAbortReason(), 'unmount');
  assert.equal(classifyClientExpiryFetchError(new Error('aborted'), req.getAbortReason()), 'cancelled');

  // Wait past original timeout window to ensure timer was cleared and reason stays 'unmount'
  await delay(55);
  assert.equal(req.getAbortReason(), 'unmount');
  assert.equal(lifecycle.isActive(), false);
});

test('AUD-01 #5: stale request after cancel + new start cannot masquerade as current', () => {
  const lifecycle = createExpiryRequestLifecycle();
  const req1 = lifecycle.start(500);
  assert.ok(req1);

  assert.equal(lifecycle.cancel('resume'), true);

  const req2 = lifecycle.start(500);
  assert.ok(req2);

  assert.equal(req1.isCurrent(), false);
  assert.equal(req1.getAbortReason(), 'resume');
  assert.equal(req1.signal.aborted, true);

  assert.equal(req2.isCurrent(), true);
  assert.equal(req2.getAbortReason(), null);
  assert.equal(req2.signal.aborted, false);

  req2.finish();
});

test('AUD-01 #6: finishing stale req1 after req2 started does not clear req2 state', () => {
  const lifecycle = createExpiryRequestLifecycle();
  const req1 = lifecycle.start(500);
  assert.ok(req1);

  lifecycle.cancel('resume');
  const req2 = lifecycle.start(500);
  assert.ok(req2);

  // Stale finally calls req1.finish()
  req1.finish();

  assert.equal(lifecycle.isActive(), true, 'req2 must remain active after req1.finish()');
  assert.equal(lifecycle.getActiveId(), req2.id);
  assert.equal(req2.isCurrent(), true);
  assert.equal(req2.signal.aborted, false);

  // Finishing req2 now cleans up cleanly
  req2.finish();
  assert.equal(lifecycle.isActive(), false);
  assert.equal(lifecycle.getActiveId(), null);
});

test('AUD-01 #7: error classification and EN/KA timeout messages never expose AbortError or stack traces', () => {
  const abortErr = Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' });
  const timeoutErr = Object.assign(new Error('Timed out'), { name: 'TimeoutError' });
  const networkErr = new TypeError('Failed to fetch');
  const httpErr = new Error('HTTP 500: Internal error');

  assert.equal(classifyClientExpiryFetchError(abortErr, 'manual'), 'cancelled');
  assert.equal(classifyClientExpiryFetchError(abortErr, 'resume'), 'cancelled');
  assert.equal(classifyClientExpiryFetchError(abortErr, 'unmount'), 'cancelled');
  assert.equal(classifyClientExpiryFetchError(networkErr, 'resume'), 'cancelled');
  assert.equal(classifyClientExpiryFetchError(abortErr, null), 'cancelled');

  assert.equal(classifyClientExpiryFetchError(abortErr, 'timeout'), 'timeout');
  assert.equal(classifyClientExpiryFetchError(timeoutErr, null), 'timeout');

  assert.equal(classifyClientExpiryFetchError(networkErr, null), 'error');
  assert.equal(classifyClientExpiryFetchError(httpErr, null), 'error');
  assert.equal(classifyClientExpiryFetchError(null, null), 'error');

  for (const lang of ['en', 'ka'] as const) {
    const msg = translations[lang].magnifier.errAnalysisTimeout;
    assert.ok(typeof msg === 'string' && msg.trim().length > 10, `${lang} timeout message must exist`);
    assert.ok(msg.includes('50'), `${lang} timeout message should mention 50s window`);
    assert.doesNotMatch(msg, /AbortError|stack|DOMException/i);
  }
});

test('AUD-01 #8: completed request clears timeout timer, instances do not collide, and SmartMagnifierView wires lifecycle safely', async () => {
  // Cross-instance isolation
  const lifecycleA = createExpiryRequestLifecycle();
  const lifecycleB = createExpiryRequestLifecycle();
  const reqA = lifecycleA.start(30);
  const reqB = lifecycleB.start(500);
  assert.ok(reqA && reqB);

  // Finishing reqA quickly clears its timer
  reqA.finish();

  // Cancelling lifecycleA must not affect lifecycleB (both had id = 1)
  lifecycleB.cancel('resume');
  assert.equal(reqB.signal.aborted, true);
  assert.equal(reqB.getAbortReason(), 'resume');
  assert.equal(reqA.signal.aborted, false, 'Completed reqA signal must not abort after finish()');
  assert.equal(reqA.getAbortReason(), null);

  await delay(55);
  assert.equal(reqA.signal.aborted, false, 'reqA timer must have been cleared on finish()');
  assert.equal(reqA.getAbortReason(), null);

  // Verify real integration wiring inside SmartMagnifierView.tsx
  const viewPath = path.resolve(process.cwd(), 'src/components/SmartMagnifierView.tsx');
  const viewSource = fs.readFileSync(viewPath, 'utf8');

  assert.match(viewSource, /createExpiryRequestLifecycle\(\)/);
  assert.match(viewSource, /expiryRequestRef\.current\.start\(EXPIRY_CLIENT_TIMEOUT_MS\)/);
  assert.match(viewSource, /expiryRequestRef\.current\.isActive\(\)/);
  assert.match(viewSource, /lifecycle\.cancel\('unmount'\)/);
  assert.match(viewSource, /expiryRequestRef\.current\.cancel\('resume'\)/);

  // Both fetch calls (initial + 401 refresh retry) must pass signal: request.signal
  const signalMatches = viewSource.match(/signal:\s*request\.signal/g) || [];
  assert.equal(signalMatches.length, 2, 'Both initial and 401 retry fetch calls must pass request.signal');

  // Finally block must capture wasCurrent before calling finish()
  assert.match(
    viewSource,
    /const wasCurrent = request\.isCurrent\(\);\s*request\.finish\(\);\s*if \(wasCurrent && isMountedRef\.current\)/
  );

  // Guard checks after awaits and timeout classification in catch + 401 retry timeout propagation
  assert.match(viewSource, /if \(!canApplyUpdate\(\)\) return;/);
  assert.match(viewSource, /classifyClientExpiryFetchError\(err, request\.getAbortReason\(\)\)/);
  assert.match(viewSource, /if \(request\.getAbortReason\(\) === 'timeout'\)\s*\{\s*throw retryErr;/);
  assert.match(viewSource, /errAnalysisTimeout/);
});
