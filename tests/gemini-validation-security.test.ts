import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createApiApp } from '../src/serverApp.js';
import vercelHandler from '../api/index.js';
import {
  GEMINI_LIMITS,
  SUPPORTED_GEMINI_ACTIONS,
  validateGeminiRequest,
} from '../src/lib/geminiValidation.js';

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function createSignedFirebaseJwt(params: {
  privateKeyPem: string;
  kid: string;
  uid?: string;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid: params.kid };
  const payload = {
    aud: 'proton-core-ai',
    iss: 'https://securetoken.google.com/proton-core-ai',
    sub: params.uid || 'gemini_validation_user',
    user_id: params.uid || 'gemini_validation_user',
    auth_time: nowSec - 10,
    iat: nowSec - 5,
    exp: nowSec + 3600,
    email: 'validation-test@proton.app',
  };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  const signature = signer.sign(params.privateKeyPem);
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

function makeRequest(
  handler: (req: any, res: any) => any,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: any;
    rawBody?: string;
  }
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: any }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => handler(req, res));

    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as any).port;
      const postData =
        options.rawBody !== undefined
          ? options.rawBody
          : options.body !== undefined
            ? JSON.stringify(options.body)
            : undefined;
      const reqHeaders: Record<string, string> = {
        ...(options.headers || {}),
      };
      if (postData !== undefined) {
        reqHeaders['Content-Type'] = reqHeaders['Content-Type'] || 'application/json';
        reqHeaders['Content-Length'] = Buffer.byteLength(postData).toString();
      }

      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: options.path,
          method: options.method,
          headers: reqHeaders,
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => {
            server.close();
            let parsedBody: any = data;
            try {
              parsedBody = JSON.parse(data);
            } catch {}
            resolve({
              status: res.statusCode || 500,
              headers: res.headers,
              body: parsedBody,
            });
          });
        }
      );

      req.on('error', (err) => {
        server.close();
        reject(err);
      });

      if (postData !== undefined) {
        req.write(postData);
      }
      req.end();
    });
  });
}

async function withOfflineEnv<T>(fn: () => Promise<T>): Promise<T> {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevViteGemini = process.env.VITE_GEMINI_API_KEY;
  const prevCfAcc = process.env.CLOUDFLARE_ACCOUNT_ID;
  const prevCfTok = process.env.CLOUDFLARE_API_TOKEN;
  delete process.env.GEMINI_API_KEY;
  delete process.env.VITE_GEMINI_API_KEY;
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.CLOUDFLARE_API_TOKEN;

  try {
    return await fn();
  } finally {
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevViteGemini === undefined) delete process.env.VITE_GEMINI_API_KEY;
    else process.env.VITE_GEMINI_API_KEY = prevViteGemini;
    if (prevCfAcc === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
    else process.env.CLOUDFLARE_ACCOUNT_ID = prevCfAcc;
    if (prevCfTok === undefined) delete process.env.CLOUDFLARE_API_TOKEN;
    else process.env.CLOUDFLARE_API_TOKEN = prevCfTok;
  }
}

const VALID_PERSONA = {
  id: 'creative-guide',
  name: 'Creative Guide',
  nameGe: 'შემოქმედებითი მეგზური',
  role: 'Creative Consultant',
  description: 'Helps creators grow.',
  descriptionGe: 'ეხმარება შემოქმედებს.',
  avatar: '🎨',
  language: 'Mixed' as const,
  systemInstruction: 'You are Creative Guide.',
};

describe('Gemini API Phase 1 Security & Validation Suite', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const testKid = 'gemini-validation-kid';
  const validJwt = createSignedFirebaseJwt({ privateKeyPem: privateKey, kid: testKid });
  const authHeader = { Authorization: `Bearer ${validJwt}` };
  const originalFetch = globalThis.fetch;

  before(() => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com')) {
        return new Response(JSON.stringify({ [testKid]: publicKey }), {
          status: 200,
          headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' },
        });
      }
      return originalFetch(input, init);
    }) as typeof fetch;
  });

  after(() => {
    globalThis.fetch = originalFetch;
  });

  const makeAuthApp = () =>
    createApiApp({
      getPublicCerts: async () => ({ [testKid]: publicKey }),
    });

  it('1. Rejects unknown actions, missing/malformed bodies, unexpected fields, and non-array args with 400 (after auth)', async () => {
    const app = makeAuthApp();

    const invalidCases = [
      { path: '/api/gemini', body: { action: 'unknownAction', args: [] } },
      { path: '/api/gemini', body: { action: '', args: [] } },
      { path: '/api/gemini', body: { action: 123, args: [] } },
      { path: '/api/gemini', body: { args: ['hello'] } },
      { path: '/api/gemini', body: ['chatWithPersona'] },
      { path: '/api/gemini', body: { action: 'generateStrategicObjective', args: 'en' } },
      { path: '/api/gemini', body: { action: 'generateStrategicObjective', args: ['en'], unexpectedField: true } },
      { path: '/gemini', body: { action: 'chatWithPersona' } },
    ];

    for (const testCase of invalidCases) {
      const res = await makeRequest(app, {
        method: 'POST',
        path: testCase.path,
        headers: authHeader,
        body: testCase.body,
      });
      assert.equal(res.status, 400, `Expected 400 for body ${JSON.stringify(testCase.body)}, got ${res.status}`);
      assert.ok(res.body?.error, 'Error message should be present');
      assert.ok(res.body?.code?.startsWith('gemini/'), 'Structured gemini/* error code should be returned');
    }

    // Also verify raw malformed JSON returns 400
    const badJsonRes = await makeRequest(app, {
      method: 'POST',
      path: '/api/gemini',
      headers: authHeader,
      rawBody: '{not-valid-json',
    });
    assert.equal(badJsonRes.status, 400);
  });

  it('2. Rejects missing required parameters across all Gemini actions with 400', async () => {
    const app = makeAuthApp();

    const missingParamCases: Array<{ action: string; args: any[] }> = [
      { action: 'chatWithPersona', args: [{ ...VALID_PERSONA, systemInstruction: '   ' }, 'Hi'] },
      { action: 'chatWithPersona', args: [VALID_PERSONA, '   '] },
      { action: 'chatWithPersona', args: [VALID_PERSONA] },
      { action: 'generateNewPersona', args: [VALID_PERSONA, ''] },
      { action: 'summarizeConversation', args: [[]] },
      { action: 'analyzeWorkflow', args: [{ name: 'Flow', trigger: '', action: 'Send email' }] },
      { action: 'generatePersonaAvatar', args: [{ role: 'Helper', description: 'Desc' }] },
      { action: 'generateOrEditImage', args: ['   '] },
      { action: 'generateSpeech', args: [''] },
      { action: 'architectTask', args: ['   '] },
      { action: 'translateText', args: ['Hello', 'Visitor', '', 'Translate'] },
      { action: 'generateTechSpec', args: ['', 'electronics'] },
      { action: 'generateTechSpec', args: ['MacBook Pro', ''] },
      { action: 'breakdownTask', args: [''] },
      { action: 'expandObjectiveAnalysis', args: ['', 'Security', 'en'] },
      { action: 'detectClipIssues', args: ['My clip', 0, [100, 120], 'en'] },
      { action: 'detectClipIssues', args: ['My clip', 12, 'not-an-array', 'en'] },
    ];

    for (const payload of missingParamCases) {
      const res = await makeRequest(app, {
        method: 'POST',
        path: '/api/gemini',
        headers: authHeader,
        body: payload,
      });
      assert.equal(res.status, 400, `Expected 400 for ${payload.action} with ${JSON.stringify(payload.args)}`);
    }
  });

  it('3. Rejects disallowed models and invalid generation parameters with 400', async () => {
    const app = makeAuthApp();

    const invalidParamCases: Array<{ label: string; payload: any }> = [
      {
        label: 'disallowed model',
        payload: {
          action: 'chatWithPersona',
          args: [VALID_PERSONA, 'Hello', [], 'gemini-pro', false, true, 0.7],
        },
      },
      {
        label: 'arbitrary third-party model',
        payload: {
          action: 'chatWithPersona',
          args: [VALID_PERSONA, 'Hello', [], 'gpt-4o', false, true, 0.7],
        },
      },
      {
        label: 'temperature above 1',
        payload: {
          action: 'chatWithPersona',
          args: [VALID_PERSONA, 'Hello', [], 'gemini-3.5-flash', false, true, 1.5],
        },
      },
      {
        label: 'negative temperature',
        payload: {
          action: 'architectTask',
          args: ['Launch SaaS', -0.2],
        },
      },
      {
        label: 'non-numeric temperature',
        payload: {
          action: 'architectTask',
          args: ['Launch SaaS', '0.8'],
        },
      },
      {
        label: 'non-boolean includeMaps',
        payload: {
          action: 'chatWithPersona',
          args: [VALID_PERSONA, 'Hello', [], 'gemini-3.5-flash', 'yes', true, 0.8],
        },
      },
      {
        label: 'invalid appLanguage',
        payload: {
          action: 'generateStrategicObjective',
          args: ['fr'],
        },
      },
      {
        label: 'invalid sourceRole',
        payload: {
          action: 'translateText',
          args: ['Hello', 'Admin', 'Georgian', 'Translate carefully'],
        },
      },
      {
        label: 'disallowed TTS voiceName',
        payload: {
          action: 'generateSpeech',
          args: ['Hello world', 'UnauthorizedVoice'],
        },
      },
      {
        label: 'out-of-range brightness value',
        payload: {
          action: 'detectClipIssues',
          args: ['Clip', 15, [20, 300], 'en'],
        },
      },
      {
        label: 'SVG XSS payload in imageBase64',
        payload: {
          action: 'generateOrEditImage',
          args: ['Sunset over Tbilisi', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='],
        },
      },
    ];

    for (const tc of invalidParamCases) {
      const res = await makeRequest(app, {
        method: 'POST',
        path: '/api/gemini',
        headers: authHeader,
        body: tc.payload,
      });
      assert.equal(res.status, 400, `Expected 400 for ${tc.label}, got ${res.status}`);
    }

    // Invalid x-custom-api-key header with whitespace/excessive length
    const badKeyHeaderRes = await makeRequest(app, {
      method: 'POST',
      path: '/api/gemini',
      headers: { ...authHeader, 'x-custom-api-key': 'bad key with spaces' },
      body: { action: 'generateStrategicObjective', args: ['en'] },
    });
    assert.equal(badKeyHeaderRes.status, 400);
  });

  it('4. Rejects oversized prompts, oversized histories, and oversized payloads (400 / 413)', async () => {
    const app = makeAuthApp();

    // Oversized message (> 32,000 chars) -> 400
    const hugeMsgRes = await makeRequest(app, {
      method: 'POST',
      path: '/api/gemini',
      headers: authHeader,
      body: {
        action: 'chatWithPersona',
        args: [VALID_PERSONA, 'a'.repeat(GEMINI_LIMITS.MAX_MESSAGE_CHARS + 100)],
      },
    });
    assert.equal(hugeMsgRes.status, 400);
    assert.equal(hugeMsgRes.body.code, 'gemini/input-too-large');

    // Too many history turns (> 60) -> 400
    const longHistory = Array.from({ length: GEMINI_LIMITS.MAX_HISTORY_TURNS + 1 }, () => ({
      role: 'user',
      parts: [{ text: 'ping' }],
    }));
    const hugeHistoryRes = await makeRequest(app, {
      method: 'POST',
      path: '/api/gemini',
      headers: authHeader,
      body: {
        action: 'summarizeConversation',
        args: [longHistory],
      },
    });
    assert.equal(hugeHistoryRes.status, 400);
    assert.equal(hugeHistoryRes.body.code, 'gemini/input-too-large');

    // Oversized text request body (> 512 KB) -> 413
    const hugeBodyRes = await makeRequest(app, {
      method: 'POST',
      path: '/api/gemini',
      headers: authHeader,
      body: {
        action: 'summarizeConversation',
        args: [
          Array.from({ length: 40 }, () => ({
            role: 'user',
            parts: [{ text: 'x'.repeat(15_000) }],
          })),
        ],
      },
    });
    assert.equal(hugeBodyRes.status, 413);
    assert.equal(hugeBodyRes.body.code, 'gemini/payload-too-large');

    // Oversized Content-Length header -> 413 before processing
    const vLargeCheck = validateGeminiRequest(
      { action: 'generateStrategicObjective', args: ['en'] },
      { contentLengthHeader: String(GEMINI_LIMITS.MAX_IMAGE_BODY_BYTES + 1) }
    );
    assert.equal(vLargeCheck.ok, false);
    if (!vLargeCheck.ok) {
      assert.equal(vLargeCheck.status, 413);
    }
  });

  it('5. Supports all 14 existing actions & preserves frontend null optional args + controlled fallbacks across serverApp and api/index.js', async () => {
    await withOfflineEnv(async () => {
      const app = makeAuthApp();

      const validPayloads: Array<{
        action: (typeof SUPPORTED_GEMINI_ACTIONS)[number];
        args: any[];
        assertResult: (body: any) => void;
      }> = [
        {
          action: 'chatWithPersona',
          // Emulates JSON.stringify([..., undefined, language]) -> null at args[7]
          args: [
            { ...VALID_PERSONA, avatar: 'data:image/png;base64,iVBORw0KGgo=' },
            'Enhance prompt: pottery studio',
            [{ role: 'user', parts: [{ text: 'Hello' }] }],
            'gemini-3.5-flash',
            false,
            true,
            0.8,
            null,
            'en',
          ],
          assertResult: (body) => {
            assert.equal(typeof body.text, 'string');
            assert.ok(body.text.length > 0);
            assert.ok(body.metadata);
          },
        },
        {
          action: 'generateNewPersona',
          args: [VALID_PERSONA, 'Georgian ceramic artist'],
          assertResult: (body) => {
            assert.ok(body.id);
            assert.ok(body.name);
          },
        },
        {
          action: 'summarizeConversation',
          args: [[{ role: 'user', parts: [{ text: 'Let us launch tomorrow' }] }]],
          assertResult: (body) => {
            assert.equal(typeof body, 'string');
            assert.ok(body.length > 0);
          },
        },
        {
          action: 'analyzeWorkflow',
          // Emulates WorkflowsView passing full Workflow object with extra client properties
          args: [
            {
              id: 'wf-1',
              name: 'Order Notification Flow',
              trigger: 'New order created',
              action: 'Send fulfillment alert',
              personaId: 'proton-store-manager',
              steps: ['Validate order', 'Notify seller'],
              analysisHistory: [{ timestamp: 123, result: 'old analysis' }],
            },
          ],
          assertResult: (body) => {
            assert.equal(typeof body, 'string');
            assert.ok(body.includes('Order Notification Flow') || body.includes('AI engine not initialized'));
          },
        },
        {
          action: 'generatePersonaAvatar',
          args: [VALID_PERSONA],
          assertResult: (body) => {
            assert.equal(typeof body, 'string');
          },
        },
        {
          action: 'generateOrEditImage',
          // Emulates JSON.stringify([prompt, undefined]) -> null at args[1]
          args: ['Minimal geometric studio logo', null],
          assertResult: (body) => {
            assert.equal(typeof body, 'string');
            assert.ok(body.startsWith('data:image/'));
          },
        },
        {
          action: 'generateSpeech',
          args: ['გამარჯობა', 'Kore'],
          assertResult: (body) => {
            assert.equal(typeof body, 'string');
            assert.ok(body.length > 0);
          },
        },
        {
          action: 'architectTask',
          args: ['Build Georgian craft shop', 0.9],
          assertResult: (body) => {
            assert.ok(body.data);
            assert.ok(Array.isArray(body.data.firstSteps));
          },
        },
        {
          action: 'translateText',
          args: ['Hello', 'Visitor', 'Georgian', 'Translate naturally using creative glossary.'],
          assertResult: (body) => {
            assert.equal(typeof body, 'string');
            assert.ok(body.length > 0);
          },
        },
        {
          action: 'generateTechSpec',
          args: ['Ceramic Espresso Set', 'Home & Craft'],
          assertResult: (body) => {
            assert.equal(typeof body, 'string');
            assert.ok(body.includes('Ceramic Espresso Set'));
          },
        },
        {
          action: 'breakdownTask',
          args: ['Prepare product launch photos', 'ka'],
          assertResult: (body) => {
            assert.ok(Array.isArray(body));
            assert.ok(body.length > 0);
          },
        },
        {
          action: 'generateStrategicObjective',
          args: ['en'],
          assertResult: (body) => {
            assert.ok(body.title);
            assert.ok(Array.isArray(body.subtasks));
          },
        },
        {
          action: 'expandObjectiveAnalysis',
          args: ['Zero Trust API Layer', 'Security', 'en'],
          assertResult: (body) => {
            assert.equal(typeof body, 'string');
            assert.ok(body.includes('Zero Trust API Layer'));
          },
        },
        {
          action: 'detectClipIssues',
          args: ['', 12.5, [15, 180, 190], 'en'],
          assertResult: (body) => {
            assert.ok(Array.isArray(body));
            assert.ok(body.length > 0);
          },
        },
      ];

      for (const tc of validPayloads) {
        const res = await makeRequest(app, {
          method: 'POST',
          path: '/api/gemini',
          headers: authHeader,
          body: { action: tc.action, args: tc.args },
        });
        assert.equal(res.status, 200, `Expected 200 for valid ${tc.action}, got ${res.status}: ${JSON.stringify(res.body)}`);
        tc.assertResult(res.body);
      }

      // Also verify compiled Vercel bundle (api/index.js) rejects unauthenticated, rejects invalid inputs, & serves authenticated requests
      const vercelUnauth = await makeRequest(vercelHandler, {
        method: 'POST',
        path: '/api/gemini',
        body: { action: 'generateTechSpec', args: ['Mechanical Keyboard', 'Electronics'] },
      });
      assert.equal(vercelUnauth.status, 401);

      const vercelInvalid = await makeRequest(vercelHandler, {
        method: 'POST',
        path: '/api/gemini',
        headers: authHeader,
        body: { action: 'chatWithPersona', args: [VALID_PERSONA, 'hi', [], 'gemini-pro'] },
      });
      assert.equal(vercelInvalid.status, 400);
      assert.equal(vercelInvalid.body.code, 'gemini/invalid-model');

      const vercelValid = await makeRequest(vercelHandler, {
        method: 'POST',
        path: '/api/gemini',
        headers: authHeader,
        body: { action: 'generateTechSpec', args: ['Mechanical Keyboard', 'Electronics'] },
      });
      assert.equal(vercelValid.status, 200);
      assert.equal(typeof vercelValid.body, 'string');
      assert.ok(vercelValid.body.includes('Mechanical Keyboard'));
    });
  });

  it('6. Never leaks API keys or internal error details in validation or error responses', async () => {
    const app = makeAuthApp();
    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/gemini',
      headers: { ...authHeader, 'x-custom-api-key': 'AIzaSyFakeSecretKeyWithSpace Injection' },
      body: { action: 'generateStrategicObjective', args: ['en'] },
    });
    assert.equal(res.status, 400);
    const bodyText = JSON.stringify(res.body);
    assert.equal(bodyText.includes('AIzaSyFakeSecretKey'), false);
  });
});
