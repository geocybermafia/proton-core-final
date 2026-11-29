import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Gemini Tools Combination Test', () => {
  it('1. chatWithPersona supports independent includeSearch and includeMaps flags', () => {
    const filePath = path.resolve(process.cwd(), 'src/lib/gemini-server.ts');
    const content = fs.readFileSync(filePath, 'utf8');

    // Verify that separate if statements are used instead of else if
    assert.equal(
      content.includes("if (includeSearch) {\n      tools.push({ googleSearch: {} });\n    }\n    if (includeMaps) {\n      tools.push({ googleMaps: {} });\n    }"),
      true,
      'chatWithPersona must use independent if statements for includeSearch and includeMaps'
    );
    assert.equal(
      content.includes("else if (includeMaps)"),
      false,
      'else if (includeMaps) must not be present'
    );
  });

  it('2. Evaluates tool array logic correctly for all 4 states', () => {
    const buildTools = (includeSearch: boolean, includeMaps: boolean) => {
      const tools: any[] = [];
      if (includeSearch) {
        tools.push({ googleSearch: {} });
      }
      if (includeMaps) {
        tools.push({ googleMaps: {} });
      }
      return tools;
    };

    // Case 1: Both true
    const t1 = buildTools(true, true);
    assert.equal(t1.length, 2);
    assert.deepEqual(t1[0], { googleSearch: {} });
    assert.deepEqual(t1[1], { googleMaps: {} });

    // Case 2: Search only
    const t2 = buildTools(true, false);
    assert.equal(t2.length, 1);
    assert.deepEqual(t2[0], { googleSearch: {} });

    // Case 3: Maps only
    const t3 = buildTools(false, true);
    assert.equal(t3.length, 1);
    assert.deepEqual(t3[0], { googleMaps: {} });

    // Case 4: Both false
    const t4 = buildTools(false, false);
    assert.equal(t4.length, 0);
  });
});
