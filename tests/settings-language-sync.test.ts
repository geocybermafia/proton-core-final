import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('SettingsView Language Synchronization Test', () => {
  it('1. handleSettingsLanguageChange in SettingsView writes language to Firestore with merge: true', () => {
    const filePath = path.resolve(process.cwd(), 'src/components/SettingsView.tsx');
    const content = fs.readFileSync(filePath, 'utf8');

    assert.equal(
      content.includes('handleSettingsLanguageChange'),
      true,
      'SettingsView must define handleSettingsLanguageChange'
    );
    assert.equal(
      content.includes("setDoc(userDocRef, { language: newLang }, { merge: true })"),
      true,
      'handleSettingsLanguageChange must call setDoc with { language: newLang }, { merge: true }'
    );
    assert.equal(
      content.includes("console.error(\"Error writing language to Firestore:\""),
      true,
      'handleSettingsLanguageChange must log errors to console.error'
    );
    assert.equal(
      content.includes("Language changed to English successfully!"),
      true,
      'Success toast for English must be present'
    );
    assert.equal(
      content.includes("ინტერფეისის ენა შეიცვალა ქართულად!"),
      true,
      'Success toast for Georgian must be present'
    );
  });
});
