import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Fetch User Stats Merge Test', () => {
  it('1. setDoc in fetchUserStats uses { merge: true }', () => {
    const filePath = path.resolve(process.cwd(), 'src/App.tsx');
    const content = fs.readFileSync(filePath, 'utf8');

    assert.equal(
      content.includes("await setDoc(docRef, sanitizeForFirestore(defaultProfile), { merge: true })"),
      true,
      'fetchUserStats must call setDoc with { merge: true }'
    );
  });
});
