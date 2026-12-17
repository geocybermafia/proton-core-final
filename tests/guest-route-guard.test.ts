import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearPendingAuthRedirect,
  consumePendingAuthRedirect,
  evaluateRouteAccess,
  isProtectedRoutePathname,
  isPublicRoutePathname,
  PENDING_AUTH_REDIRECT_KEY,
  peekPendingAuthRedirect,
  resolveHomeNavigationTarget,
  resolvePostAuthTarget,
  sanitizeInternalRedirectPath,
  savePendingAuthRedirect,
  shouldPersistLastRoute,
} from '../src/lib/routeGuard.js';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

const PUBLIC_PATHS = [
  '/',
  '/market-hub',
  '/market-hub/',
  '/market-hub/item/123',
  '/market',
  '/clips',
  '/clips/',
  '/reels',
  '/u/alex',
  '/u/dev-studio',
];

const PROTECTED_PATHS = [
  '/dashboard',
  '/organizer',
  '/blueprints',
  '/workflows',
  '/profile',
  '/settings',
  '/commercial',
  '/business-hub',
  '/business',
  '/magnifier',
  '/personas',
  '/creative-studio',
  '/image',
  '/copywriting',
  '/translator',
  '/compute',
  '/finance',
  '/documentation',
  '/non-existent-route',
];

describe('PROTON Guest Isolation & Route Authorization Guard', () => {
  it('1. Public allowlist permits only /, /market-hub(/market), /clips(/reels), and /u/:handle', () => {
    for (const p of PUBLIC_PATHS) {
      assert.equal(isPublicRoutePathname(p), true, `Expected public route: ${p}`);
      assert.equal(isProtectedRoutePathname(p), false, `Expected not protected: ${p}`);
    }

    // Prefix boundary checks (must not match /market-hub-admin or /clipss)
    assert.equal(isPublicRoutePathname('/market-hub-admin'), false);
    assert.equal(isPublicRoutePathname('/clips-private'), false);
    assert.equal(isPublicRoutePathname('/user'), false);
  });

  it('2. Fail-closed protection blocks all private workspace routes and unknown paths for guests', () => {
    for (const p of PROTECTED_PATHS) {
      assert.equal(isProtectedRoutePathname(p), true, `Expected protected route: ${p}`);
      const decision = evaluateRouteAccess({
        pathname: p,
        search: '?tab=security',
        hash: '#top',
        authInitialized: true,
        isAuthenticated: false,
      });
      assert.equal(decision.status, 'redirect_auth', `Guest must be blocked on ${p}`);
      assert.equal(decision.redirectTo, '/');
      assert.equal(decision.intendedUrl, `${p}?tab=security#top`);
    }
  });

  it('3. Pending auth initialization (!authInitialized) never triggers premature redirect', () => {
    for (const p of [...PUBLIC_PATHS, ...PROTECTED_PATHS]) {
      const decision = evaluateRouteAccess({
        pathname: p,
        authInitialized: false,
        isAuthenticated: false,
      });
      assert.equal(decision.status, 'loading', `Must hold loading state for ${p} before auth initializes`);
      assert.equal(decision.redirectTo, undefined);
    }
  });

  it('4. Authenticated users are allowed on both public and protected routes', () => {
    for (const p of [...PUBLIC_PATHS, ...PROTECTED_PATHS]) {
      const decision = evaluateRouteAccess({
        pathname: p,
        authInitialized: true,
        isAuthenticated: true,
      });
      assert.equal(decision.status, 'allow', `Authenticated user must be allowed on ${p}`);
    }
  });

  it('5. Sanitizer rejects open redirects and malformed URLs', () => {
    assert.equal(sanitizeInternalRedirectPath('//evil.com'), null);
    assert.equal(sanitizeInternalRedirectPath('/\\evil.com'), null);
    assert.equal(sanitizeInternalRedirectPath('https://evil.com/dashboard'), null);
    assert.equal(sanitizeInternalRedirectPath('/http://evil.com'), null);
    assert.equal(sanitizeInternalRedirectPath('/settings\nLocation: https://evil.com'), null);
    assert.equal(sanitizeInternalRedirectPath('settings'), null);
    assert.equal(sanitizeInternalRedirectPath('/settings?tab=billing#plan'), '/settings?tab=billing#plan');
  });

  it('6. Intended destination survives redirect and is consumed once after login', () => {
    const storage = new MemoryStorage();

    // Public routes must not be saved as pending protected redirect
    assert.equal(savePendingAuthRedirect('/market-hub', storage), null);
    assert.equal(storage.getItem(PENDING_AUTH_REDIRECT_KEY), null);

    // Protected route is saved cleanly
    assert.equal(savePendingAuthRedirect('/organizer?view=focus', storage), '/organizer?view=focus');
    assert.equal(peekPendingAuthRedirect(storage), '/organizer?view=focus');

    // Post-auth priority picks intended route over stale proton_last_route
    const postAuth = resolvePostAuthTarget({
      pendingAuthRedirect: consumePendingAuthRedirect(storage),
      lastRoute: '/blueprints',
    });
    assert.equal(postAuth, '/organizer?view=focus');

    // Consumed once -> empty afterward
    assert.equal(peekPendingAuthRedirect(storage), null);

    // Clear removes pending redirect on manual modal dismissal
    savePendingAuthRedirect('/settings', storage);
    clearPendingAuthRedirect(storage);
    assert.equal(peekPendingAuthRedirect(storage), null);

    // Fallback defaults to /dashboard when neither pending nor lastRoute exists
    assert.equal(resolvePostAuthTarget({ pendingAuthRedirect: null, lastRoute: null }), '/dashboard');
  });

  it('7. Home navigation and last-route persistence respect authentication state', () => {
    assert.equal(resolveHomeNavigationTarget(false), '/');
    assert.equal(resolveHomeNavigationTarget(true), '/dashboard');

    assert.equal(shouldPersistLastRoute('/settings', false), false);
    assert.equal(shouldPersistLastRoute('/market-hub', false), false);
    assert.equal(shouldPersistLastRoute('/', true), false);
    assert.equal(shouldPersistLastRoute('/settings', true), true);
  });

  it('8. App.tsx enforces shell separation, guest Home redirect, and Sidebar Sign In modal trigger', () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');

    assert.ok(appSrc.includes('evaluateRouteAccess('), 'App.tsx must evaluate route access');
    assert.ok(appSrc.includes("routeAccess.status === 'redirect_auth'"), 'App.tsx must block redirect_auth routes');
    assert.ok(appSrc.includes('{user && (\n            <motion.aside'), 'Desktop sidebar must render only for authenticated users');
    assert.ok(appSrc.includes('{user && (\n        <MobileBottomNav'), 'MobileBottomNav must render only for authenticated users');
    assert.ok(appSrc.includes('if (!isAuthenticated) {\n    return null;\n  }'), 'MobileBottomNav must also guard internally');
    assert.ok(appSrc.includes('{user && isMobileNavDrawerOpen && ('), 'MobileNavDrawer must render only for authenticated users');
    assert.ok(appSrc.includes('{user && isMobileControlOpen && ('), 'MobileControlHub must render only for authenticated users');
    assert.ok(appSrc.includes('openAuthModal(\'login\')'), 'App.tsx must trigger openAuthModal for guest sign in');
  });
});
