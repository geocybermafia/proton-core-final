import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Show Commercial Hub Sync Test', () => {
  it('1. SettingsView syncs showCommercialHub to Firestore with merge: true when user is present', () => {
    const filePath = path.resolve(process.cwd(), 'src/components/SettingsView.tsx');
    const content = fs.readFileSync(filePath, 'utf8');

    assert.equal(
      content.includes("setDoc(userDocRef, { showCommercialHub: next }, { merge: true })"),
      true,
      'SettingsView must call setDoc with { showCommercialHub: next }, { merge: true }'
    );
    assert.equal(
      content.includes("if (user)"),
      true,
      'SettingsView must check if user is authenticated before calling setDoc'
    );
  });
});
