import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  GeminiServiceError,
  analyzeExpiryDate,
  classifyExpiryAnalysisError,
} from '../src/lib/gemini-server.js';
import { createApiApp } from '../src/serverApp.js';

const SAMPLE_IMAGE = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

function createMockAiClient(impl: () => Promise<{ text?: string }>) {
  return {
    models: {
      generateContent: impl,
    },
  } as any;
}

describe('EXP-01 — analyzeExpiryDate & /gemini/analyze-expiry error handling', () => {
  it('1. Throws GeminiServiceError(429, gemini/rate-limited) on Gemini 429 / quota errors', async () => {
    const ai429 = createMockAiClient(async () => {
      const err: any = new Error('RESOURCE_EXHAUSTED: Quota exceeded for quota metric');
      err.status = 429;
      throw err;
    });

    await assert.rejects(
      () => analyzeExpiryDate(SAMPLE_IMAGE, 'ka', undefined, { aiClient: ai429 }),
      (err: any) => {
        assert.equal(err instanceof GeminiServiceError, true);
        assert.equal(err.statusCode, 429);
        assert.equal(err.code, 'gemini/rate-limited');
        assert.ok(err.message.length > 0);
        return true;
      }
    );
  });

  it('2. Throws GeminiServiceError(503, gemini/service-unavailable) on Gemini 503 / unavailable errors', async () => {
    const ai503 = createMockAiClient(async () => {
      const err: any = new Error('The service is currently unavailable.');
      err.status = 503;
      throw err;
    });

    await assert.rejects(
      () => analyzeExpiryDate(SAMPLE_IMAGE, 'en', undefined, { aiClient: ai503 }),
      (err: any) => {
        assert.equal(err instanceof GeminiServiceError, true);
        assert.equal(err.statusCode, 503);
        assert.equal(err.code, 'gemini/service-unavailable');
        assert.ok(err.message.length > 0);
        return true;
      }
    );
  });

  it('3. Throws GeminiServiceError(504, gemini/timeout) on TimeoutError / AbortError', async () => {
    const aiTimeout = createMockAiClient(async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    });

    await assert.rejects(
      () => analyzeExpiryDate(SAMPLE_IMAGE, 'ka', undefined, { aiClient: aiTimeout }),
      (err: any) => {
        assert.equal(err instanceof GeminiServiceError, true);
        assert.equal(err.statusCode, 504);
        assert.equal(err.code, 'gemini/timeout');
        return true;
      }
    );

    const classifiedAbort = classifyExpiryAnalysisError(
      Object.assign(new Error('signal aborted'), { name: 'AbortError' }),
      'en'
    );
    assert.equal(classifiedAbort.statusCode, 504);
    assert.equal(classifiedAbort.code, 'gemini/timeout');
  });

  it('4. Throws GeminiServiceError(503, gemini/configuration-missing) when API key is missing without leaking env var names', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      await assert.rejects(
        () => analyzeExpiryDate(SAMPLE_IMAGE, 'en'),
        (err: any) => {
          assert.equal(err instanceof GeminiServiceError, true);
          assert.equal(err.statusCode, 503);
          assert.equal(err.code, 'gemini/configuration-missing');
          assert.equal(err.message.includes('GEMINI_API_KEY'), false);
          return true;
        }
      );
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      }
    }
  });

  it('5. Throws GeminiServiceError(502, gemini/invalid-response) on invalid JSON, empty text, or non-object JSON', async () => {
    const cases = [
      { label: 'malformed JSON', payload: { text: '{broken json' } },
      { label: 'empty string', payload: { text: '   ' } },
      { label: 'missing text', payload: { text: undefined } },
      { label: 'JSON array', payload: { text: '[]' } },
      { label: 'JSON null', payload: { text: 'null' } },
    ];

    for (const c of cases) {
      const mockAi = createMockAiClient(async () => c.payload);
      await assert.rejects(
        () => analyzeExpiryDate(SAMPLE_IMAGE, 'ka', undefined, { aiClient: mockAi }),
        (err: any) => {
          assert.equal(err instanceof GeminiServiceError, true, c.label);
          assert.equal(err.statusCode, 502, c.label);
          assert.equal(err.code, 'gemini/invalid-response', c.label);
          return true;
        }
      );
    }
  });

  it('6. Throws GeminiServiceError(502, gemini/expiry-analysis-failed) on unknown errors without leaking secrets or stack traces', async () => {
    const fakeSecret = 'AIzaSyFakeSecretValue1234567890';
    const mockAi = createMockAiClient(async () => {
      throw new Error(`Unexpected failure with key=${fakeSecret} at /srv/secret/path.ts:42`);
    });

    await assert.rejects(
      () => analyzeExpiryDate(SAMPLE_IMAGE, 'en', fakeSecret, { aiClient: mockAi }),
      (err: any) => {
        assert.equal(err instanceof GeminiServiceError, true);
        assert.equal(err.statusCode, 502);
        assert.equal(err.code, 'gemini/expiry-analysis-failed');
        assert.equal(err.message.includes(fakeSecret), false);
        assert.equal(err.message.includes('/srv/secret/path.ts'), false);
        return true;
      }
    );
  });

  it('7. Preserves genuine AMBIGUOUS AI responses as valid results', async () => {
    const mockAi = createMockAiClient(async () => ({
      text: JSON.stringify({
        detectedDate: '',
        dateType: 'AMBIGUOUS',
        confidence: 0.25,
        originalText: '1? .08.202?',
        explanation: 'The printed date is smudged and cannot be confirmed.',
        needsConfirmation: true,
      }),
    }));

    const result = await analyzeExpiryDate(SAMPLE_IMAGE, 'en', undefined, { aiClient: mockAi });
    assert.deepEqual(result, {
      detectedDate: '',
      dateType: 'AMBIGUOUS',
      confidence: 0.25,
      originalText: '1? .08.202?',
      explanation: 'The printed date is smudged and cannot be confirmed.',
      needsConfirmation: true,
    });
  });

  it('8. Preserves valid EXP AI recognition results', async () => {
    const mockAi = createMockAiClient(async () => ({
      text: JSON.stringify({
        detectedDate: '2026-10-15',
        dateType: 'EXP',
        confidence: 0.96,
        originalText: 'EXP 15.10.2026',
        explanation: 'Clear printed expiry date.',
        needsConfirmation: false,
      }),
    }));

    const result = await analyzeExpiryDate(SAMPLE_IMAGE, 'en', undefined, { aiClient: mockAi });
    assert.deepEqual(result, {
      detectedDate: '2026-10-15',
      dateType: 'EXP',
      confidence: 0.96,
      originalText: 'EXP 15.10.2026',
      explanation: 'Clear printed expiry date.',
      needsConfirmation: false,
    });
  });

  it('9. /api/gemini/analyze-expiry returns HTTP 503 (never fake 200 OK) when GEMINI_API_KEY is missing', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    const app = createApiApp({
      verifyIdToken: async () => ({ uid: 'test-uid-exp01', email: 'staff@example.com' }),
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const addr = server.address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // Missing imageBase64 -> 400
      const badResp = await fetch(`${baseUrl}/api/gemini/analyze-expiry`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer mock-valid-token',
        },
        body: JSON.stringify({ language: 'ka' }),
      });
      assert.equal(badResp.status, 400);

      // Missing GEMINI_API_KEY -> 503 with safe bilingual message & no fake AMBIGUOUS result
      const resp = await fetch(`${baseUrl}/api/gemini/analyze-expiry`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer mock-valid-token',
        },
        body: JSON.stringify({ imageBase64: SAMPLE_IMAGE, language: 'ka' }),
      });
      assert.equal(resp.status, 503);
      const body = await resp.json();
      assert.equal(body.code, 'gemini/configuration-missing');
      assert.equal('detectedDate' in body, false);
      assert.equal('dateType' in body, false);
      assert.equal(typeof body.messageKa, 'string');
      assert.equal(typeof body.messageEn, 'string');
      assert.equal(body.error.includes('GEMINI_API_KEY'), false);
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
