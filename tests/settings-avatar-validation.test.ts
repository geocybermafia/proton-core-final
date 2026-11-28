import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('SettingsView Avatar Client Validation Test', () => {
  it('1. handleFileChange in SettingsView validates image MIME type and 5MB size limit', () => {
    const filePath = path.resolve(process.cwd(), 'src/components/SettingsView.tsx');
    const content = fs.readFileSync(filePath, 'utf8');

    assert.equal(
      content.includes("file.type.startsWith('image/')"),
      true,
      'handleFileChange must check file.type.startsWith(\'image/\')'
    );
    assert.equal(
      content.includes('5 * 1024 * 1024'),
      true,
      'handleFileChange must check 5 * 1024 * 1024 size limit'
    );
    assert.equal(
      content.includes('გთხოვთ აირჩიოთ მხოლოდ სურათი'),
      true,
      'Georgian error message for invalid type must be present'
    );
    assert.equal(
      content.includes('Please select an image'),
      true,
      'English error message for invalid type must be present'
    );
    assert.equal(
      content.includes('ფაილის ზომა აღემატება 5MB-ს'),
      true,
      'Georgian error message for size excess must be present'
    );
    assert.equal(
      content.includes('File size exceeds 5MB'),
      true,
      'English error message for size excess must be present'
    );
  });
});
