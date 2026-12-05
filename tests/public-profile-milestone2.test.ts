import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  evaluatePublicProfileCompleteness,
  getEnabledPublicContactLinks,
  resolveLocalizedPublicBio,
  sanitizePublicProfileInput,
} from '../src/lib/publicProfile';
import type { PublicProfile as PublicProfileType } from '../src/types';

// NOTE: These are unit and static security tests for Milestone 2 UI/helpers.
// They do NOT replace real Firebase Firestore Rules Emulator testing
// (which requires Java JDK/JRE + @firebase/rules-unit-testing).

test('resolveLocalizedPublicBio prefers active language and falls back cleanly', () => {
  const bilingual = {
    bio: 'Legacy bio',
    bioKa: 'ქართული ბიოგრაფია',
    bioEn: 'English biography',
  };

  const ka = resolveLocalizedPublicBio(bilingual, 'ka');
  assert.equal(ka.text, 'ქართული ბიოგრაფია');
  assert.equal(ka.activeLanguage, 'ka');
  assert.equal(ka.hasBilingualPair, true);

  const en = resolveLocalizedPublicBio(bilingual, 'en');
  assert.equal(en.text, 'English biography');
  assert.equal(en.activeLanguage, 'en');
  assert.equal(en.hasBilingualPair, true);

  // Fallback to legacy bio when bioKa/bioEn omitted
  const legacyOnly = resolveLocalizedPublicBio({ bio: 'Single bio' }, 'ka');
  assert.equal(legacyOnly.text, 'Single bio');
  assert.equal(legacyOnly.hasBilingualPair, false);

  // Fallback to other language if preferred is empty
  const kaOnly = resolveLocalizedPublicBio({ bio: '', bioKa: 'მხოლოდ ქართული' }, 'en');
  assert.equal(kaOnly.text, 'მხოლოდ ქართული');
  assert.equal(kaOnly.activeLanguage, 'ka');
  assert.equal(kaOnly.hasBilingualPair, false);
});

test('getEnabledPublicContactLinks hides disabled contacts and rejects unsafe URLs', () => {
  const links = getEnabledPublicContactLinks(
    {
      website: 'https://studio.example.com',
      email: 'hello@example.com',
      phone: '+995 555 12 34 56',
      whatsapp: '+995555123456',
      telegram: '@nino_studio',
      instagram: 'javascript:alert(1)',
      linkedin: 'data:text/html,<script>alert(1)</script>',
      github: 'https://github.com/nino',
    },
    {
      email: false, // explicitly disabled -> MUST NOT appear
      phone: false, // explicitly disabled -> MUST NOT appear
      website: true,
      github: true,
    }
  );

  const keys = links.map((l) => l.key);
  assert.deepEqual(keys, ['website', 'whatsapp', 'telegram', 'github']);
  assert.equal(links.find((l) => l.key === 'email'), undefined);
  assert.equal(links.find((l) => l.key === 'phone'), undefined);
  assert.equal(links.find((l) => l.key === 'instagram'), undefined);
  assert.equal(links.find((l) => l.key === 'linkedin'), undefined);
  assert.equal(links.find((l) => l.key === 'whatsapp')?.href, 'https://wa.me/995555123456');
  assert.equal(links.find((l) => l.key === 'telegram')?.href, 'https://t.me/nino_studio');
});

test('getEnabledPublicContactLinks blocks phishing redirect domains for whatsapp/telegram URLs', () => {
  const links = getEnabledPublicContactLinks({
    whatsapp: 'https://evil.example.com/wa',
    telegram: 'https://evil.example.com/tg',
  });
  assert.equal(links.length, 0);

  const validUrls = getEnabledPublicContactLinks({
    whatsapp: 'https://wa.me/995555123456',
    telegram: 'https://t.me/nino_studio',
  });
  assert.deepEqual(
    validUrls.map((l) => l.key),
    ['whatsapp', 'telegram']
  );
});

test('sanitizePublicProfileInput preserves sanitized optional bioKa, bioEn, enabledContacts', () => {
  const cleaned = sanitizePublicProfileInput({
    handle: 'nino_dev',
    displayName: 'Nino',
    headline: 'Engineer',
    professionKey: 'developer',
    bio: 'Fallback',
    bioKa: '  ქართული ტექსტი  ',
    bioEn: '  English text  ',
    location: 'Tbilisi',
    avatarUrl: '',
    coverUrl: '',
    skills: [],
    portfolioItems: [],
    contacts: { email: 'nino@example.com' },
    enabledContacts: { email: false, website: true },
    availability: 'available',
    themePreset: 'minimal',
    isPublished: true,
    showListings: true,
    showReviews: true,
  });

  assert.equal(cleaned.bioKa, 'ქართული ტექსტი');
  assert.equal(cleaned.bioEn, 'English text');
  assert.deepEqual(cleaned.enabledContacts, { email: false, website: true });
});

test('evaluatePublicProfileCompleteness identifies incomplete vs complete profiles', () => {
  const minimal: PublicProfileType = {
    uid: 'u1',
    handle: 'nino_dev',
    displayName: 'Nino',
    headline: '',
    professionKey: 'developer',
    bio: '',
    location: '',
    avatarUrl: '',
    coverUrl: '',
    skills: [],
    portfolioItems: [],
    contacts: { email: 'nino@example.com' },
    enabledContacts: { email: false },
    availability: 'available',
    themePreset: 'minimal',
    isPublished: true,
    showListings: true,
    showReviews: true,
  };
  const minimalCheck = evaluatePublicProfileCompleteness(minimal);
  assert.equal(minimalCheck.isComplete, false);
  assert.deepEqual(minimalCheck.missingFields, [
    'headline',
    'bio',
    'contacts',
    'skills',
    'portfolio',
  ]);

  const complete: PublicProfileType = {
    ...minimal,
    headline: 'Product Designer',
    bioKa: 'დიზაინერი თბილისიდან',
    enabledContacts: { email: true },
    skills: ['Figma'],
    portfolioItems: [{ id: 'p1', title: 'Brand System' }],
  };
  assert.equal(evaluatePublicProfileCompleteness(complete).isComplete, true);
});

test('PublicProfileView and publicProfileService static security invariants', () => {
  const viewSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/public-profile/PublicProfileView.tsx'),
    'utf8'
  );
  const serviceSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/publicProfileService.ts'),
    'utf8'
  );

  // Never read private users/{uid} collection
  assert.equal(/collection\s*\([^)]*['"]users['"]/.test(viewSource), false);
  assert.equal(/doc\s*\([^)]*['"]users['"]/.test(viewSource), false);
  assert.equal(/collection\s*\([^)]*['"]users['"]/.test(serviceSource), false);
  assert.equal(/doc\s*\([^)]*['"]users['"]/.test(serviceSource), false);

  // Never use dangerouslySetInnerHTML, window.alert, or window.open
  assert.equal(viewSource.includes('dangerouslySetInnerHTML'), false);
  assert.equal(viewSource.includes('window.alert'), false);
  assert.equal(viewSource.includes('window.open'), false);

  // Prevents mobile horizontal overflow
  assert.equal(viewSource.includes('overflow-x-hidden'), true);

  // Uses PROTON design system tokens
  assert.equal(viewSource.includes('bg-proton-bg'), true);
  assert.equal(viewSource.includes('bg-proton-card'), true);
  assert.equal(viewSource.includes('text-proton-text'), true);
  assert.equal(viewSource.includes('bg-proton-accent'), true);

  // Uses existing URL sanitizer
  assert.equal(viewSource.includes('sanitizePublicExternalUrl'), true);
  assert.equal(viewSource.includes('getEnabledPublicContactLinks'), true);
});

test('firestore.rules allows optional bioKa, bioEn, and boolean enabledContacts', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rulesText, /function isValidEnabledContacts\(enabled\)/);
  assert.match(rulesText, /'bio', 'bioKa', 'bioEn'/);
  assert.match(rulesText, /'contacts', 'enabledContacts'/);
});
