import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('SettingsView Profile Save Role Exclusion Test', () => {
  it('1. executeSave in SettingsView does not include the role field in setDoc profile payload', () => {
    const settingsViewPath = path.resolve(process.cwd(), 'src/components/SettingsView.tsx');
    const content = fs.readFileSync(settingsViewPath, 'utf8');

    // Find executeSave function definition
    const executeSaveIndex = content.indexOf('const executeSave');
    assert.notEqual(executeSaveIndex, -1, 'executeSave function must exist in SettingsView.tsx');

    // Extract executeSave block up to the next major function or end
    const executeSaveBlock = content.slice(executeSaveIndex, executeSaveIndex + 2500);

    // Verify that role is not sent in setDoc
    const hasRoleInSetDoc = /role\s*:\s*userProfile\.role/.test(executeSaveBlock);
    assert.equal(
      hasRoleInSetDoc,
      false,
      'executeSave must NOT send role: userProfile.role in Firestore profile update to prevent permission-denied errors.'
    );
  });
});
