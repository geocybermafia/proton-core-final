import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { analyzeExpiryDate } from '../src/lib/gemini-server.js';
import { formatExpiryHttpErrorMessage } from '../src/lib/magnifierUtils.js';
import { translations } from '../src/translations.js';

const SAMPLE_IMAGE = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

function createMockAiClient(payload: Record<string, unknown>) {
  return {
    models: {
      generateContent: async () => ({
        text: JSON.stringify(payload),
      }),
    },
  } as any;
}

describe('AUD-03 — AI expiry response normalization & confidence safety', () => {
  it('1. Normalizes rawDateType to uppercase while preserving valid EXP / BB / MFG / AMBIGUOUS', async () => {
    const cases = [
      { input: 'exp', expected: 'EXP', needsConfirmation: false },
      { input: '  bb ', expected: 'BB', needsConfirmation: false },
      { input: 'mfg', expected: 'MFG', needsConfirmation: false },
      { input: 'ambiguous', expected: 'AMBIGUOUS', needsConfirmation: true },
    ];

    for (const c of cases) {
      const result = await analyzeExpiryDate(SAMPLE_IMAGE, 'en', undefined, {
        aiClient: createMockAiClient({
          detectedDate: '15.10.2026',
          dateType: c.input,
          confidence: 0.9,
          originalText: `${c.input.trim()} 15.10.2026`,
          explanation: 'Clear printed date.',
          needsConfirmation: false,
        }),
      });
      assert.equal(result.detectedDate, '15.10.2026');
      assert.equal(result.dateType, c.expected);
      assert.equal(result.confidence, 0.9);
      assert.equal(result.needsConfirmation, c.needsConfirmation);
    }
  });

  it('2. Clamps rawConfidence strictly into [0, 1] and defaults invalid/missing values to 0', async () => {
    const cases: Array<{ raw: unknown; expected: number }> = [
      { raw: -0.5, expected: 0 },
      { raw: -100, expected: 0 },
      { raw: 1.25, expected: 1 },
      { raw: 99, expected: 1 },
      { raw: 0, expected: 0 },
      { raw: 1, expected: 1 },
      { raw: '0.9', expected: 0 },
      { raw: null, expected: 0 },
      { raw: undefined, expected: 0 },
      { raw: Number.NaN, expected: 0 },
      { raw: Number.POSITIVE_INFINITY, expected: 0 },
    ];

    for (const c of cases) {
      const payload: Record<string, unknown> = {
        detectedDate: '15.10.2026',
        dateType: 'EXP',
        originalText: 'EXP 15.10.2026',
        explanation: 'Printed date.',
        needsConfirmation: false,
      };
      if (c.raw !== undefined) {
        payload.confidence = c.raw;
      }

      const result = await analyzeExpiryDate(SAMPLE_IMAGE, 'en', undefined, {
        aiClient: createMockAiClient(payload),
      });
      assert.equal(
        result.confidence,
        c.expected,
        `Expected confidence ${c.expected} for raw=${String(c.raw)}`
      );
    }
  });

  it('3. Forces confidence=0, dateType=AMBIGUOUS, needsConfirmation=true when detectedDate is empty', async () => {
    for (const emptyDate of ['', '   ', null, undefined]) {
      const payload: Record<string, unknown> = {
        dateType: 'EXP',
        confidence: 0.97,
        originalText: 'EXP ???',
        explanation: 'Digits not readable.',
        needsConfirmation: false,
      };
      if (emptyDate !== undefined) {
        payload.detectedDate = emptyDate;
      }

      const result = await analyzeExpiryDate(SAMPLE_IMAGE, 'ka', undefined, {
        aiClient: createMockAiClient(payload),
      });
      assert.equal(result.detectedDate, '');
      assert.equal(result.dateType, 'AMBIGUOUS');
      assert.equal(result.confidence, 0);
      assert.equal(result.needsConfirmation, true);
    }
  });

  it('4. Forces confidence=0, dateType=AMBIGUOUS, needsConfirmation=true when detectedDate fails validation', async () => {
    for (const badDate of ['10-2026', '32.13.2026', '15/10/2026', 'not-a-date', '13.2026']) {
      const result = await analyzeExpiryDate(SAMPLE_IMAGE, 'en', undefined, {
        aiClient: createMockAiClient({
          detectedDate: badDate,
          dateType: 'EXP',
          confidence: 0.95,
          originalText: badDate,
          explanation: 'Attempted read.',
          needsConfirmation: false,
        }),
      });
      assert.equal(result.detectedDate, '', `Rejected invalid date ${badDate}`);
      assert.equal(result.dateType, 'AMBIGUOUS', `Invalid ${badDate} must be AMBIGUOUS`);
      assert.equal(result.confidence, 0, `Invalid ${badDate} must have confidence 0`);
      assert.equal(result.needsConfirmation, true, `Invalid ${badDate} must require confirmation`);
    }
  });

  it('5. Preserves valid EXP and BB results across supported formats', async () => {
    const validCases = [
      { detectedDate: '15.10.2026', dateType: 'EXP', confidence: 0.94, originalText: 'EXP 15.10.2026' },
      { detectedDate: '2026-10-15', dateType: 'bb', confidence: 0.88, originalText: 'BB 2026-10-15' },
      { detectedDate: '10/2026', dateType: 'EXP', confidence: 0.82, originalText: 'EXP 10/2026' },
      { detectedDate: '10.2026', dateType: 'BB', confidence: 0.91, originalText: 'BB 10.2026' },
    ];

    for (const c of validCases) {
      const result = await analyzeExpiryDate(SAMPLE_IMAGE, 'en', undefined, {
        aiClient: createMockAiClient({
          detectedDate: c.detectedDate,
          dateType: c.dateType,
          confidence: c.confidence,
          originalText: c.originalText,
          explanation: 'Clearly legible.',
          needsConfirmation: false,
        }),
      });
      assert.equal(result.detectedDate, c.detectedDate);
      assert.equal(result.dateType, c.dateType.toUpperCase());
      assert.equal(result.confidence, c.confidence);
      assert.equal(result.originalText, c.originalText);
      assert.equal(result.needsConfirmation, false);
    }
  });
});

describe('AUD-09 — Unsafe HTTP error sanitization for Smart Magnifier', () => {
  it('6. Hides raw HTML proxy pages, malformed JSON, stack traces, API keys, and internal paths', () => {
    const unsafeBodies = [
      { status: 500, body: '<!DOCTYPE html><html><head><title>500 Internal Server Error</title></head><body>nginx proxy</body></html>' },
      { status: 502, body: '<html><body><h1>502 Bad Gateway</h1></body></html>' },
      { status: 504, body: '<html><body>Gateway Timeout at /srv/proxy/nginx.conf</body></html>' },
      { status: 500, body: '{broken json with secret AIzaSyFakeKey1234567890' },
      { status: 500, body: 'Plain text crash: Error: boom\n    at analyzeExpiryDate (/app/src/lib/gemini-server.ts:1400:9)' },
      { status: 500, body: JSON.stringify({ error: '<div>Raw HTML error</div>' }) },
      { status: 500, body: JSON.stringify({ error: 'Error failed\n  at handler (/srv/app/server.ts:42:5)' }) },
      { status: 500, body: JSON.stringify({ error: 'Invalid key AIzaSyFakeSecretKey1234567890' }) },
      { status: 500, body: JSON.stringify({ message: 'Missing GEMINI_API_KEY in environment' }) },
      { status: 500, body: JSON.stringify(['unexpected', 'array']) },
    ];

    for (const lang of ['en', 'ka'] as const) {
      const mt = translations[lang].magnifier;
      for (const sample of unsafeBodies) {
        const formatted = formatExpiryHttpErrorMessage(sample.status, sample.body, lang, mt);
        assert.doesNotMatch(
          formatted,
          /<html|<!doctype|<div>|nginx|stack\s*trace|AIza|GEMINI_API_KEY|\/srv\/|\/app\/|broken json|at analyzeExpiryDate|at handler/i,
          `Leaked unsafe content for status=${sample.status}, lang=${lang}: ${formatted}`
        );
        if (sample.status === 502 || sample.status === 503 || sample.status === 504) {
          assert.equal(formatted, mt.errUnavailable.replace('{status}', String(sample.status)));
        } else {
          assert.equal(formatted, mt.errServer.replace('{status}', String(sample.status)));
        }
      }
    }
  });

  it('7. Preserves existing safe handling for 401, 429, 502, 503, 504, and clean JSON API messages', () => {
    for (const lang of ['en', 'ka'] as const) {
      const mt = translations[lang].magnifier;

      assert.equal(
        formatExpiryHttpErrorMessage(401, '{"error":"Unauthorized"}', lang, mt),
        mt.errAuth401
      );
      assert.equal(
        formatExpiryHttpErrorMessage(429, '{"error":"Too many requests"}', lang, mt),
        mt.errRateLimit429
      );
      assert.equal(
        formatExpiryHttpErrorMessage(502, '{"error":"Bad gateway"}', lang, mt),
        mt.errUnavailable.replace('{status}', '502')
      );
      assert.equal(
        formatExpiryHttpErrorMessage(503, '{"error":"Service unavailable"}', lang, mt),
        mt.errUnavailable.replace('{status}', '503')
      );
      assert.equal(
        formatExpiryHttpErrorMessage(504, '{"error":"Gateway timeout"}', lang, mt),
        mt.errUnavailable.replace('{status}', '504')
      );

      const safeApiBody = JSON.stringify({
        messageEn: 'Image payload exceeds maximum allowed size.',
        messageKa: 'სურათის ზომა აჭარბებს დასაშვებ ლიმიტს.',
      });
      const expectedSafeMsg =
        lang === 'ka'
          ? 'სურათის ზომა აჭარბებს დასაშვებ ლიმიტს.'
          : 'Image payload exceeds maximum allowed size.';

      assert.equal(
        formatExpiryHttpErrorMessage(413, safeApiBody, lang, mt),
        mt.errAnalysisFailed.replace('{status}', '413').replace('{message}', expectedSafeMsg)
      );
    }
  });

  it('8. Confirms SmartMagnifierView delegates formatExpiryHttpError to the sanitized helper without raw slice(0, 160)', () => {
    const viewPath = path.resolve(process.cwd(), 'src/components/SmartMagnifierView.tsx');
    const viewSource = fs.readFileSync(viewPath, 'utf8');

    assert.match(viewSource, /formatExpiryHttpErrorMessage\(/);
    assert.doesNotMatch(viewSource, /serverBodyText\.slice\(0,\s*160\)/);
  });
});
