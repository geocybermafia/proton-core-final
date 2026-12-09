import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  API_ROUTE_SECURITY_POLICY,
  createApiApp,
  resetGooglePublicCertsCacheForTests,
} from '../src/serverApp.js';
import { AuthServiceUnavailableError, getGooglePublicCerts } from '../src/lib/apiSecurity.js';
import { GEMINI_LIMITS } from '../src/lib/geminiValidation.js';
import vercelHandler from '../api/index.js';

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function createSignedJwt(params: {
  privateKeyPem: string;
  kid: string;
  alg?: string;
  aud?: string;
  iss?: string;
  sub?: string;
  expOffsetSec?: number;
  iatOffsetSec?: number;
  nbfOffsetSec?: number;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const aud = params.aud ?? 'proton-core-ai';
  const iss = params.iss ?? `https://securetoken.google.com/${aud}`;
  const sub = params.sub ?? 'hardening_user_1';
  const header = {
    alg: params.alg ?? 'RS256',
    typ: 'JWT',
    kid: params.kid,
  };
  const payload: Record<string, unknown> = {
    aud,
    iss,
    sub,
    user_id: sub,
    auth_time: nowSec - 10,
    iat: nowSec + (params.iatOffsetSec ?? -5),
    exp: nowSec + (params.expOffsetSec ?? 3600),
    email: `${sub}@proton.app`,
  };
  if (params.nbfOffsetSec !== undefined) {
    payload.nbf = nowSec + params.nbfOffsetSec;
  }

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
  if (header.alg === 'none') {
    return `${signingInput}.`;
  }
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  return `${signingInput}.${base64UrlEncode(signer.sign(params.privateKeyPem))}`;
}

function makeRequest(
  handler: (req: any, res: any) => any,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: any;
  }
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: any }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => handler(req, res));
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as any).port;
      const postData = options.body !== undefined ? JSON.stringify(options.body) : undefined;
      const headers: Record<string, string> = { ...(options.headers || {}) };
      if (postData !== undefined) {
        headers['Content-Type'] = headers['Content-Type'] || 'application/json';
        headers['Content-Length'] = Buffer.byteLength(postData).toString();
      }
      const req = http.request(
        { hostname: '127.0.0.1', port, path: options.path, method: options.method, headers },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => {
            server.close();
            let parsed: any = raw;
            try {
              parsed = JSON.parse(raw);
            } catch {}
            resolve({ status: res.statusCode || 500, headers: res.headers, body: parsed });
          });
        }
      );
      req.on('error', (err) => {
        server.close();
        reject(err);
      });
      if (postData !== undefined) req.write(postData);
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

const VALID_PAYLOAD = {
  action: 'generateTechSpec',
  args: ['Solar Sensor Module', 'Electronics'],
};

describe('PROTON P0 Security Hardening — Gemini API & Route Regression Suite', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const kid = 'hardening-kid-1';

  it('1. Rejects all unauthenticated requests to /api/gemini and /gemini with 401', async () => {
    const app = createApiApp({ getPublicCerts: async () => ({ [kid]: publicKey }) });

    const paths = ['/api/gemini', '/gemini'];
    for (const p of paths) {
      const noHeader = await makeRequest(app, { method: 'POST', path: p, body: VALID_PAYLOAD });
      assert.equal(noHeader.status, 401);
      assert.equal(noHeader.body.code, 'auth/missing-id-token');

      const emptyBearer = await makeRequest(app, {
        method: 'POST',
        path: p,
        headers: { Authorization: 'Bearer   ' },
        body: VALID_PAYLOAD,
      });
      assert.equal(emptyBearer.status, 401);

      const nonBearer = await makeRequest(app, {
        method: 'POST',
        path: p,
        headers: { Authorization: 'Basic dXNlcjpwYXNz' },
        body: VALID_PAYLOAD,
      });
      assert.equal(nonBearer.status, 401);
    }

    // Compiled Vercel serverless entry also rejects unauthenticated rewrite paths
    const vercelUnauth = await makeRequest(vercelHandler, {
      method: 'POST',
      path: '/api?1=gemini',
      body: VALID_PAYLOAD,
    });
    assert.equal(vercelUnauth.status, 401);
  });

  it('2. Rejects tampered, expired, alg=none, future-nbf, wrong-aud/iss, DB-ID, and API key tokens (401)', async () => {
    const app = createApiApp({ getPublicCerts: async () => ({ [kid]: publicKey }) });

    const validToken = createSignedJwt({ privateKeyPem: privateKey, kid });
    const parts = validToken.split('.');
    const tamperedSig = parts[2].slice(0, -2) + (parts[2].endsWith('AA') ? 'BB' : 'AA');

    const badTokens = [
      'not-even-a-jwt',
      `${parts[0]}.${parts[1]}.${tamperedSig}`,
      createSignedJwt({ privateKeyPem: privateKey, kid, expOffsetSec: -60, iatOffsetSec: -3660 }),
      createSignedJwt({ privateKeyPem: privateKey, kid, alg: 'none' }),
      createSignedJwt({ privateKeyPem: privateKey, kid, nbfOffsetSec: 3600 }),
      createSignedJwt({ privateKeyPem: privateKey, kid, aud: 'other-firebase-project' }),
      createSignedJwt({ privateKeyPem: privateKey, kid, aud: 'proton-core-ai', iss: 'https://securetoken.google.com/other-project' }),
      createSignedJwt({ privateKeyPem: privateKey, kid, aud: 'ai-studio-01dfb83a-da41-4952-8647-6368b0e05d51' }),
      'proton_sk_0123456789abcdef_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    ];

    for (const token of badTokens) {
      const res = await makeRequest(app, {
        method: 'POST',
        path: '/api/gemini',
        headers: { Authorization: `Bearer ${token}` },
        body: VALID_PAYLOAD,
      });
      assert.equal(res.status, 401, `Expected 401 for invalid token prefix ${token.slice(0, 18)}`);
    }
  });

  it('3. Rejects spoofed client userId/uid fields and enforces per-verified-UID rate limit across changing IPs', async () => {
    await withOfflineEnv(async () => {
      const app = createApiApp({
        getPublicCerts: async () => ({ [kid]: publicKey }),
        geminiRateLimitOptions: {
          windowMs: 60_000,
          maxPerUser: 3,
          maxPerIp: 100,
          failedAuthMaxPerIp: 10,
        },
      });

      const user1Token = createSignedJwt({ privateKeyPem: privateKey, kid, sub: 'uid_user_one' });
      const user2Token = createSignedJwt({ privateKeyPem: privateKey, kid, sub: 'uid_user_two' });

      // Attempting to spoof body.userId must fail validation
      const spoofedBodyRes = await makeRequest(app, {
        method: 'POST',
        path: '/api/gemini',
        headers: { Authorization: `Bearer ${user1Token}` },
        body: { ...VALID_PAYLOAD, userId: 'victim_uid' },
      });
      assert.equal(spoofedBodyRes.status, 400);
      assert.equal(spoofedBodyRes.body.code, 'gemini/unexpected-fields');

      // Note: spoofing IP via rotating X-Forwarded-For does NOT bypass user1's per-UID limit (3)
      const r1 = await makeRequest(app, {
        method: 'POST',
        path: '/api/gemini',
        headers: { Authorization: `Bearer ${user1Token}`, 'X-Forwarded-For': '198.51.100.10' },
        body: VALID_PAYLOAD,
      });
      assert.equal(r1.status, 200);

      const r2 = await makeRequest(app, {
        method: 'POST',
        path: '/api/gemini',
        headers: { Authorization: `Bearer ${user1Token}`, 'X-Forwarded-For': '198.51.100.20' },
        body: VALID_PAYLOAD,
      });
      assert.equal(r2.status, 200);

      const r3RateLimited = await makeRequest(app, {
        method: 'POST',
        path: '/api/gemini',
        headers: { Authorization: `Bearer ${user1Token}`, 'X-Forwarded-For': '203.0.113.99' },
        body: VALID_PAYLOAD,
      });
      assert.equal(r3RateLimited.status, 429);
      assert.equal(r3RateLimited.body.code, 'gemini/rate-limited');
      assert.equal(r3RateLimited.body.isQuotaError, true);
      assert.ok(r3RateLimited.headers['retry-after']);

      // Separate verified user is isolated and NOT blocked by user1's exhausted quota
      const otherUserRes = await makeRequest(app, {
        method: 'POST',
        path: '/api/gemini',
        headers: { Authorization: `Bearer ${user2Token}`, 'X-Forwarded-For': '203.0.113.99' },
        body: VALID_PAYLOAD,
      });
      assert.equal(otherUserRes.status, 200);
    });
  });

  it('4. Enforces failed-auth IP brute-force lockout and per-IP multi-account ceiling (429)', async () => {
    await withOfflineEnv(async () => {
      const app = createApiApp({
        getPublicCerts: async () => ({ [kid]: publicKey }),
        geminiRateLimitOptions: {
          windowMs: 60_000,
          maxPerUser: 20,
          maxPerIp: 2,
          failedAuthMaxPerIp: 2,
        },
      });

      // Failed auth attempts from IP 10.1.1.1 lock out after 2 misses
      for (let i = 0; i < 2; i++) {
        const failRes = await makeRequest(app, {
          method: 'POST',
          path: '/api/gemini',
          headers: { 'X-Forwarded-For': '10.1.1.1' },
          body: VALID_PAYLOAD,
        });
        assert.equal(failRes.status, 401);
      }
      const lockedRes = await makeRequest(app, {
        method: 'POST',
        path: '/api/gemini',
        headers: { 'X-Forwarded-For': '10.1.1.1' },
        body: VALID_PAYLOAD,
      });
      assert.equal(lockedRes.status, 429);
      assert.equal(lockedRes.body.code, 'auth/rate-limited');

      // Different IP: multi-account flood hits shared per-IP limit (2) across 3 distinct users
      for (const uid of ['u_a', 'u_b']) {
        const t = createSignedJwt({ privateKeyPem: privateKey, kid, sub: uid });
        const okRes = await makeRequest(app, {
          method: 'POST',
          path: '/api/gemini',
          headers: { Authorization: `Bearer ${t}`, 'X-Forwarded-For': '192.0.2.50' },
          body: VALID_PAYLOAD,
        });
        assert.equal(okRes.status, 200);
      }

      const thirdUserSameIpToken = createSignedJwt({ privateKeyPem: privateKey, kid, sub: 'u_c' });
      const ipLimited = await makeRequest(app, {
        method: 'POST',
        path: '/api/gemini',
        headers: { Authorization: `Bearer ${thirdUserSameIpToken}`, 'X-Forwarded-For': '192.0.2.50' },
        body: VALID_PAYLOAD,
      });
      assert.equal(ipLimited.status, 429);
      assert.equal(ipLimited.body.code, 'gemini/rate-limited');
    });
  });

  it('5. Fails CLOSED (503, never 200) when auth verifier / public certificate authority is unavailable', async () => {
    const validToken = createSignedJwt({ privateKeyPem: privateKey, kid, sub: 'uid_fail_closed' });

    const appCertDown = createApiApp({
      getPublicCerts: async () => {
        throw new Error('Upstream x509 cert service down');
      },
    });
    const resCertDown = await makeRequest(appCertDown, {
      method: 'POST',
      path: '/api/gemini',
      headers: { Authorization: `Bearer ${validToken}` },
      body: VALID_PAYLOAD,
    });
    assert.equal(resCertDown.status, 503);
    assert.equal(resCertDown.body.code, 'auth/service-unavailable');

    const appVerifierDown = createApiApp({
      verifyIdToken: async () => {
        throw new AuthServiceUnavailableError('Auth backend unreachable');
      },
    });
    const resVerifierDown = await makeRequest(appVerifierDown, {
      method: 'POST',
      path: '/api/gemini',
      headers: { Authorization: `Bearer ${validToken}` },
      body: VALID_PAYLOAD,
    });
    assert.equal(resVerifierDown.status, 503);
    assert.equal(resVerifierDown.body.code, 'auth/service-unavailable');

    // Direct getGooglePublicCerts cache must fail closed if upstream breaks after cache invalidation
    resetGooglePublicCertsCacheForTests();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error('Network timeout');
    }) as typeof fetch;
    try {
      await assert.rejects(() => getGooglePublicCerts(), (err: any) => err instanceof AuthServiceUnavailableError);
    } finally {
      globalThis.fetch = originalFetch;
      resetGooglePublicCertsCacheForTests();
    }
  });

  it('6. Prevents secret leakage in responses & logs, rejects combined oversized context, and escapes offline SVG fallback', async () => {
    const fakeSecretKey = 'AIzaSyFakeHardeningSecretKey_9988776655';
    const capturedLogs: string[] = [];
    const origWarn = console.warn;
    const origError = console.error;
    console.warn = (...args: any[]) => {
      capturedLogs.push(args.map((a) => String(a)).join(' '));
    };
    console.error = (...args: any[]) => {
      capturedLogs.push(args.map((a) => String(a)).join(' '));
    };

    try {
      const app = createApiApp({
        verifyIdToken: async () => ({ uid: 'uid_secret_test' }),
      });
      const validHeader = { Authorization: 'Bearer valid-mock-token' };

      // A. Combined chat context budget exceeded (> 240,000 chars) -> 400
      const oversizedContextRes = await makeRequest(app, {
        method: 'POST',
        path: '/api/gemini',
        headers: validHeader,
        body: {
          action: 'chatWithPersona',
          args: [
            { systemInstruction: 'S'.repeat(16_000) },
            'M'.repeat(32_000),
            Array.from({ length: 14 }, () => ({
              role: 'user',
              parts: [{ text: 'H'.repeat(14_000) }],
            })),
            'gemini-3.5-flash',
            false,
            true,
            0.7,
            'G'.repeat(30_000),
            'en',
          ],
        },
      });
      assert.equal(oversizedContextRes.status, 400);
      assert.equal(oversizedContextRes.body.code, 'gemini/input-too-large');

      // B. Upstream error with custom API key never leaks key in HTTP body OR console logs
      const prevFetch = globalThis.fetch;
      await withOfflineEnv(async () => {
        const res = await makeRequest(app, {
          method: 'POST',
          path: '/api/gemini',
          headers: { ...validHeader, 'x-custom-api-key': fakeSecretKey },
          body: { action: 'generateOrEditImage', args: ['<script>alert(1)</script>'] },
        });
        assert.equal(res.status, 200);
        assert.equal(typeof res.body, 'string');
        assert.ok(res.body.startsWith('data:image/svg+xml;utf8,'));
        const decodedSvg = decodeURIComponent(res.body.replace('data:image/svg+xml;utf8,', ''));
        assert.equal(decodedSvg.includes('<script>'), false);
        assert.ok(decodedSvg.includes('&lt;SCRIPT&gt;'));
      });
      void prevFetch;

      // C. Reject invalid trust proxy boolean true
      app.set('trust proxy', true);
      const badProxyRes = await makeRequest(app, {
        method: 'POST',
        path: '/api/gemini',
        headers: validHeader,
        body: VALID_PAYLOAD,
      });
      assert.equal(badProxyRes.status, 500);
      assert.equal(badProxyRes.body.code, 'auth/invalid-trust-proxy-config');
    } finally {
      console.warn = origWarn;
      console.error = origError;
    }

    const joinedLogs = capturedLogs.join('\n');
    assert.equal(joinedLogs.includes(fakeSecretKey), false, 'API key must never appear in console logs');
  });

  it('7. Architectural Regression Guard: all apiRouter endpoints match security policy & /gemini mounts security middleware', () => {
    const serverAppPath = path.join(process.cwd(), 'src', 'serverApp.ts');
    const source = fs.readFileSync(serverAppPath, 'utf8');

    // Verify all routes declared on apiRouter are covered in API_ROUTE_SECURITY_POLICY
    const routeRegex = /apiRouter\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]/g;
    const discoveredRoutes: Array<{ method: string; path: string }> = [];
    let match: RegExpExecArray | null;
    while ((match = routeRegex.exec(source)) !== null) {
      discoveredRoutes.push({ method: match[1].toUpperCase(), path: match[2] });
    }

    assert.ok(discoveredRoutes.length >= 15, `Expected >= 15 apiRouter routes, found ${discoveredRoutes.length}`);

    for (const discovered of discoveredRoutes) {
      const policyEntry = API_ROUTE_SECURITY_POLICY.find(
        (p) => p.method === discovered.method && p.path === discovered.path
      );
      assert.ok(
        policyEntry,
        `Undocumented API route detected: ${discovered.method} ${discovered.path} — add to API_ROUTE_SECURITY_POLICY with explicit auth`
      );
    }

    // Verify /gemini mounts createGeminiSecurityMiddleware strictly before handler
    assert.match(source, /apiRouter\.use\(\s*["']\/gemini["']\s*,\s*\.\.\.geminiSecurityMiddleware\s*\)/);
    assert.match(source, /apiRouter\.post\(\s*["']\/gemini["']\s*,\s*geminiHandler\s*\)/);

    // Verify global error handler does not reflect raw err.message on 500
    assert.doesNotMatch(source, /message:\s*err\?\.message/);
  });

  it('8. Client Security Regression Guard: client /api/gemini callers send Authorization Bearer & zero server secrets exist in client code', () => {
    const clientGemini = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'gemini.ts'), 'utf8');
    const clientService = fs.readFileSync(path.join(process.cwd(), 'src', 'services', 'geminiService.ts'), 'utf8');
    const serverGemini = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'gemini-server.ts'), 'utf8');

    assert.match(clientGemini, /Authorization['"]?\]?\s*=\s*`Bearer \$\{/);
    assert.match(clientService, /['"]Authorization['"]\s*:\s*`Bearer \$\{/);

    // Server Gemini helper must never fall back to VITE_GEMINI_API_KEY
    assert.doesNotMatch(serverGemini, /VITE_GEMINI_API_KEY/);

    // Verify no server secret env vars are read in client UI/service files (and zero VITE_GEMINI_API_KEY anywhere)
    const forbiddenEnvReads = [
      'GEMINI_API_KEY',
      'VITE_GEMINI_API_KEY',
      'CLOUDFLARE_API_TOKEN',
      'SUPABASE_SERVICE_ROLE_KEY',
      'FIREBASE_SERVICE_ACCOUNT_JSON',
    ];

    const clientScanRoots = ['src/components', 'src/contexts', 'src/services', 'src/App.tsx', 'src/lib/gemini.ts'];
    const filesToScan: string[] = [];

    for (const rel of clientScanRoots) {
      const full = path.join(process.cwd(), rel);
      if (!fs.existsSync(full)) continue;
      const stat = fs.statSync(full);
      if (stat.isFile()) {
        filesToScan.push(full);
      } else if (stat.isDirectory()) {
        const walk = (dir: string) => {
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(p);
            else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) filesToScan.push(p);
          }
        };
        walk(full);
      }
    }

    assert.ok(filesToScan.length > 5);
    for (const filePath of filesToScan) {
      const content = fs.readFileSync(filePath, 'utf8');
      assert.equal(
        content.includes('VITE_GEMINI_API_KEY'),
        false,
        `VITE_GEMINI_API_KEY must never exist in client code: ${filePath}`
      );
      for (const secretName of forbiddenEnvReads) {
        const envRegex = new RegExp(`(?:process\\.env|import\\.meta\\.env)\\.${secretName}\\b`);
        assert.equal(
          envRegex.test(content),
          false,
          `Forbidden server secret env read '${secretName}' found in client file: ${filePath}`
        );
      }
    }

    // Sanity check limit constant unchanged/present
    assert.equal(GEMINI_LIMITS.MAX_CHAT_COMBINED_CONTEXT_CHARS, 240_000);
  });
});
