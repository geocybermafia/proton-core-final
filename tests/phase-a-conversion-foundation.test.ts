import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AuthFlow } from '../src/components/AuthFlow.js';
import { LandingPage } from '../src/components/LandingPage.js';
import { resolveRouteSeoMetadata } from '../src/lib/seo.js';

describe('PROTON Phase A — Conversion Foundation', () => {
  it('1. AuthFlow opens directly in Sign Up mode when initialMode="signup" and Login mode when initialMode="login"', () => {
    const signupHtml = renderToStaticMarkup(
      React.createElement(AuthFlow, {
        onGoogleSignIn: () => {},
        onBack: () => {},
        language: 'en',
        initialMode: 'signup',
      })
    );
    assert.match(signupHtml, />Sign Up<\/h1>/);
    assert.match(signupHtml, /Confirm Password/);
    assert.match(signupHtml, /Terms of Service/);
    assert.match(signupHtml, /role="tab" aria-selected="true"[^>]*>Sign Up<\/button>/);
    assert.doesNotMatch(signupHtml, /Forgot Password\?/);

    const loginHtml = renderToStaticMarkup(
      React.createElement(AuthFlow, {
        onGoogleSignIn: () => {},
        onBack: () => {},
        language: 'en',
        initialMode: 'login',
      })
    );
    assert.match(loginHtml, />Login<\/h1>/);
    assert.match(loginHtml, /Forgot Password\?/);
    assert.match(loginHtml, /role="tab" aria-selected="true"[^>]*>Login<\/button>/);
    assert.doesNotMatch(loginHtml, /Confirm Password/);
  });

  it('2. LandingPage exposes Create Free Account, Sign In, Explore Market Hub, Explore Clips and honest P2P disclosure', () => {
    const htmlEn = renderToStaticMarkup(
      React.createElement(LandingPage, {
        onGetStarted: () => {},
        onLogin: () => {},
        onExploreMarket: () => {},
        onExploreClips: () => {},
        language: 'en',
        onLanguageChange: () => {},
      })
    );

    assert.match(htmlEn, /Create Free Account/);
    assert.match(htmlEn, /Sign In/);
    assert.match(htmlEn, /Explore Market Hub/);
    assert.match(htmlEn, /Explore Clips/);
    assert.match(htmlEn, /direct peer-to-peer communication/);
    assert.match(htmlEn, /does not hold (user )?funds/);
    assert.match(htmlEn, /does not provide escrow/i);

    // Ensure removed false promises are not present
    assert.doesNotMatch(htmlEn, /advanced cloud encryption/i);
    assert.doesNotMatch(htmlEn, /peace of mind/i);
    assert.doesNotMatch(htmlEn, /Make triggers to automate routines/i);
    assert.doesNotMatch(htmlEn, /PROTON Enterprise/);

    const htmlKa = renderToStaticMarkup(
      React.createElement(LandingPage, {
        onGetStarted: () => {},
        onLogin: () => {},
        onExploreMarket: () => {},
        onExploreClips: () => {},
        language: 'ka',
        onLanguageChange: () => {},
      })
    );

    assert.match(htmlKa, /შექმენი უფასო ანგარიში/);
    assert.match(htmlKa, /მარკეტის დათვალიერება/);
    assert.match(htmlKa, /კლიპების ნახვა/);
    assert.match(htmlKa, /PROTON არ ფლობს/);
    assert.match(htmlKa, /Escrow/);
  });

  it('3. index.html and seo.ts root metadata use natural English SEO tags without Georgian defaults', () => {
    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    const enSeo = resolveRouteSeoMetadata({ pathname: '/', language: 'en' });

    assert.match(indexHtml, /<html lang="en">/);
    assert.match(
      indexHtml,
      /<title>PROTON Digital Hub — Peer-to-Peer Marketplace, Clips &amp;|<title>PROTON Digital Hub — Peer-to-Peer Marketplace, Clips & AI Workspace<\/title>/
    );
    assert.match(indexHtml, /<meta property="og:site_name" content="PROTON Digital Hub"/);
    assert.match(
      indexHtml,
      /<meta property="og:title" content="PROTON Digital Hub — Peer-to-Peer Marketplace, Clips & AI Workspace"/
    );
    assert.match(
      indexHtml,
      /<meta name="twitter:title" content="PROTON Digital Hub — Peer-to-Peer Marketplace, Clips & AI Workspace"/
    );
    assert.match(
      indexHtml,
      /connecting buyers and sellers via direct peer-to-peer communication/
    );
    assert.equal(enSeo.title, 'PROTON Digital Hub — Peer-to-Peer Marketplace, Clips & AI Workspace');
    assert.match(enSeo.description, /direct peer-to-peer communication/);
  });

  it('4. App.tsx routes LandingPage CTAs directly to AuthFlow signup/login and guest Market Hub / Clips', () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');

    assert.match(appSrc, /onGetStarted=\{\(\) => openAuthModal\('signup'\)\}/);
    assert.match(appSrc, /onLogin=\{\(\) => openAuthModal\('login'\)\}/);
    assert.match(appSrc, /onExploreMarket=\{\(\) => navigate\('\/market-hub'\)\}/);
    assert.match(appSrc, /onExploreClips=\{\(\) => navigate\('\/clips'\)\}/);
    assert.match(appSrc, /initialMode=\{authMode\}/);
  });
});
