import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { translations } from '../src/translations.js';

describe('MAG-VIS-04 — Quick Tools mobile label readability (EN & KA)', () => {
  const viewPath = path.resolve(process.cwd(), 'src/components/SmartMagnifierView.tsx');
  const source = fs.readFileSync(viewPath, 'utf8');

  const rowMarker = '{/* Quick Preset, Inspection Tools & Compact Saved Checks Toggle */}';
  const rowStart = source.indexOf(rowMarker);
  const rowEnd = source.indexOf('{/* Compact Integrated Saved Checks Toggle');
  const quickToolsBlock =
    rowStart !== -1 && rowEnd !== -1 ? source.slice(rowStart, rowEnd) : '';

  it('1. Defines concise EN & KA short labels that fit 360px Quick Tools cells without clipping', () => {
    const keys = [
      'smartReadabilityShort',
      'readingAreaShort',
      'adjustmentsShort',
    ] as const;

    for (const key of keys) {
      const enVal = translations.en.magnifier[key];
      const kaVal = translations.ka.magnifier[key];
      assert.equal(typeof enVal, 'string', `Missing EN ${key}`);
      assert.equal(typeof kaVal, 'string', `Missing KA ${key}`);
      assert.ok(enVal.length > 0 && enVal.length <= 8, `EN ${key} ("${enVal}") should be concise (<= 8 chars)`);
      assert.ok(kaVal.length > 0 && kaVal.length <= 8, `KA ${key} ("${kaVal}") should be concise (<= 8 chars)`);
    }

    // Standardized full terms remain intact for desktop, tooltips, and screen readers
    assert.equal(translations.en.magnifier.smartReadability, 'Smart Readability');
    assert.equal(translations.en.magnifier.readingArea, 'Reading Area');
    assert.equal(translations.en.magnifier.adjustments, 'Adjustments');
    assert.equal(translations.ka.magnifier.smartReadability, 'სმარტ წაკითხვა');
    assert.equal(translations.ka.magnifier.readingArea, 'წაკითხვის ზონა');
    assert.equal(translations.ka.magnifier.adjustments, 'პარამეტრები');
  });

  it('2. Removes truncate from the three Quick Tools labels and uses responsive short/full spans', () => {
    assert.ok(quickToolsBlock.length > 0, 'Quick Tools block must exist');
    assert.equal(
      quickToolsBlock.includes('truncate max-w-full'),
      false,
      'Quick Tools buttons must not truncate labels on narrow mobile viewports'
    );

    for (const pair of [
      ['smartReadabilityShort', 'smartReadability'],
      ['readingAreaShort', 'readingArea'],
      ['adjustmentsShort', 'adjustments'],
    ] as const) {
      const [shortKey, fullKey] = pair;
      assert.ok(
        quickToolsBlock.includes(`<span className="sm:hidden whitespace-nowrap leading-none">{t.${shortKey}}</span>`),
        `Missing mobile short label for ${shortKey}`
      );
      assert.ok(
        quickToolsBlock.includes(`<span className="hidden sm:inline whitespace-nowrap">{t.${fullKey}}</span>`),
        `Missing desktop full label for ${fullKey}`
      );
    }
  });

  it('3. Preserves full aria-label accessibility, >= 44px touch targets, and existing click handlers', () => {
    assert.ok(quickToolsBlock.includes('aria-label={t.smartReadability}'));
    assert.ok(quickToolsBlock.includes('aria-label={t.readingArea}'));
    assert.ok(quickToolsBlock.includes('aria-label={t.adjustments}'));

    const minH44Matches = quickToolsBlock.match(/min-h-\[44px\]/g) || [];
    assert.equal(minH44Matches.length, 3, 'All three Quick Tools buttons must keep min-h-[44px]');

    assert.ok(quickToolsBlock.includes("handleSelectMode('smart_readability')"));
    assert.ok(quickToolsBlock.includes('setReadingAreaActive((prev) => !prev)'));
    assert.ok(quickToolsBlock.includes('setShowAdjustments('));
  });

  it('4. Keeps MAG-VIS-02 mobile modes collapse layout intact without regression', () => {
    assert.ok(source.includes('const [showModesMobile, setShowModesMobile] = useState(false);'));
    assert.ok(source.includes('aria-controls="magnifier-readability-modes"'));
    assert.ok(source.includes("showModesMobile ? 'flex pt-0.5' : 'hidden sm:flex'"));
    assert.ok(source.includes('flex-wrap items-center gap-1.5 sm:gap-2'));
  });
});
