import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Sign Out Storage Cleanup Test', () => {
  it('1. handleSignOut in App.tsx removes user-profile and proton_ai_settings from safeStorage before logout', () => {
    const filePath = path.resolve(process.cwd(), 'src/App.tsx');
    const content = fs.readFileSync(filePath, 'utf8');

    const handleSignOutMatch = content.match(/const handleSignOut = async \(\) => \{([\s\S]*?\n  \};)/);
    assert.ok(handleSignOutMatch, 'handleSignOut function must exist in App.tsx');

    const body = handleSignOutMatch[1];
    
    assert.equal(
      body.includes("safeStorage.remove('user-profile')"),
      true,
      'handleSignOut must call safeStorage.remove(\'user-profile\')'
    );
    assert.equal(
      body.includes("safeStorage.remove('proton_ai_settings')"),
      true,
      'handleSignOut must call safeStorage.remove(\'proton_ai_settings\')'
    );

    const removeUserIdx = body.indexOf("safeStorage.remove('user-profile')");
    const removeAiIdx = body.indexOf("safeStorage.remove('proton_ai_settings')");
    const logoutIdx = body.indexOf('await logout()');

    assert.ok(removeUserIdx < logoutIdx, 'safeStorage.remove(\'user-profile\') must be called before logout()');
    assert.ok(removeAiIdx < logoutIdx, 'safeStorage.remove(\'proton_ai_settings\') must be called before logout()');
    assert.equal(
      body.includes('try') && body.includes('catch'),
      true,
      'handleSignOut must preserve try/catch logic'
    );
  });
});
