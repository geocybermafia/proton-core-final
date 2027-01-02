import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SUPPORTED_EXPIRY_DATE_FORMATS,
  isDuplicateExpiryCheck,
  validateExpiryDateInput,
} from '../src/lib/magnifierUtils.js';
import { analyzeExpiryDate } from '../src/lib/gemini-server.js';

const SAMPLE_IMAGE = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

function createMockAiClient(impl: (args: any) => Promise<{ text?: string }>) {
  return {
    models: {
      generateContent: impl,
    },
  } as any;
}

describe('EXP-03 — Gemini expiry date formats & validator alignment', () => {
  it('1. Supports DD.MM.YYYY, YYYY-MM-DD, MM/YYYY, and MM.YYYY without inventing days', () => {
    assert.deepEqual([...SUPPORTED_EXPIRY_DATE_FORMATS], [
      'DD.MM.YYYY',
      'YYYY-MM-DD',
      'MM/YYYY',
      'MM.YYYY',
    ]);

    assert.deepEqual(validateExpiryDateInput('15.10.2026'), {
      valid: true,
      value: '15.10.2026',
      format: 'DD.MM.YYYY',
      normalizedKey: '2026-10-15',
    });

    assert.deepEqual(validateExpiryDateInput('2026-10-15'), {
      valid: true,
      value: '2026-10-15',
      format: 'YYYY-MM-DD',
      normalizedKey: '2026-10-15',
    });

    assert.deepEqual(validateExpiryDateInput('10/2026'), {
      valid: true,
      value: '10/2026',
      format: 'MM/YYYY',
      normalizedKey: '2026-10',
    });

    assert.deepEqual(validateExpiryDateInput(' 10.2026 '), {
      valid: true,
      value: '10.2026',
      format: 'MM.YYYY',
      normalizedKey: '2026-10',
    });

    // Month/year formats must never invent a day component
    const slashResult = validateExpiryDateInput('08/2027');
    const dotResult = validateExpiryDateInput('08.2027');
    assert.equal(slashResult.valid && slashResult.normalizedKey, '2027-08');
    assert.equal(dotResult.valid && dotResult.normalizedKey, '2027-08');

    // Leap year valid dates
    assert.equal(validateExpiryDateInput('29.02.2024').valid, true);
    assert.equal(validateExpiryDateInput('2024-02-29').valid, true);
  });

  it('2. Rejects invalid calendar dates, non-existent months, incomplete dates, and unapproved formats', () => {
    const invalidCases = [
      // Invalid months
      '13.2026',
      '00.2026',
      '13/2026',
      '00/2026',
      '15.13.2026',
      '15.00.2026',
      '2026-13-01',
      '2026-00-15',
      // Invalid calendar dates
      '32.01.2026',
      '31.04.2026',
      '29.02.2025',
      '2025-02-29',
      '2026-02-30',
      '2026-04-31',
      '15.10.1899',
      '15.10.2101',
      '01.2101',
      '01/1899',
      // Incomplete / ambiguous dates
      '08/27',
      '08.27',
      '1.2026',
      '1/2026',
      '2026-10',
      '2026',
      '1.1.2026',
      '1?.08.2026',
      'EXP 10.2026',
      'OCT 2026',
      // Unsupported formats
      '10-2026',
      '15/10/2026',
      '2026.10.15',
      '2026/10/15',
      '15-10-2026',
      'not-a-date',
    ];

    for (const raw of invalidCases) {
      assert.deepEqual(
        validateExpiryDateInput(raw),
        { valid: false, reason: 'invalid' },
        `Expected invalid for "${raw}"`
      );
    }

    assert.deepEqual(validateExpiryDateInput(''), { valid: false, reason: 'empty' });
    assert.deepEqual(validateExpiryDateInput('   '), { valid: false, reason: 'empty' });
  });

  it('3. Distinguishes formats and normalizes duplicates without conflating month-only and full dates', () => {
    const rDotFull = validateExpiryDateInput('15.10.2026');
    const rIsoFull = validateExpiryDateInput('2026-10-15');
    const rSlashMY = validateExpiryDateInput('10/2026');
    const rDotMY = validateExpiryDateInput('10.2026');

    assert.ok(rDotFull.valid && rIsoFull.valid && rSlashMY.valid && rDotMY.valid);
    assert.equal(rDotFull.format, 'DD.MM.YYYY');
    assert.equal(rIsoFull.format, 'YYYY-MM-DD');
    assert.equal(rSlashMY.format, 'MM/YYYY');
    assert.equal(rDotMY.format, 'MM.YYYY');

    // Equivalent full dates normalize identically; equivalent month/year dates normalize identically
    assert.equal(rDotFull.normalizedKey, rIsoFull.normalizedKey);
    assert.equal(rSlashMY.normalizedKey, rDotMY.normalizedKey);
    // Month-only date must NOT equal the first day of that month
    assert.notEqual(rDotMY.normalizedKey, '2026-10-01');

    const saved = [{ expDate: '10/2026', rawText: 'BB 10.2026' }];
    assert.equal(isDuplicateExpiryCheck(saved, { expDate: '10.2026', rawText: 'BB 10.2026' }), true);
    assert.equal(isDuplicateExpiryCheck(saved, { expDate: '01.10.2026', rawText: 'BB 10.2026' }), false);
  });

  it('4. Both KA and EN Gemini prompts enforce the exact 4 supported formats and forbid MM-YYYY or day fabrication', async () => {
    for (const lang of ['ka', 'en'] as const) {
      let capturedPrompt = '';
      const mockAi = createMockAiClient(async (args) => {
        capturedPrompt = args.contents.parts[1].text;
        return {
          text: JSON.stringify({
            detectedDate: '',
            dateType: 'AMBIGUOUS',
            confidence: 0.2,
            originalText: '',
            explanation: 'Unreadable.',
            needsConfirmation: true,
          }),
        };
      });

      await analyzeExpiryDate(SAMPLE_IMAGE, lang, undefined, { aiClient: mockAi });

      for (const fmt of SUPPORTED_EXPIRY_DATE_FORMATS) {
        assert.equal(
          capturedPrompt.includes(fmt),
          true,
          `Prompt (${lang}) must explicitly include ${fmt}`
        );
      }
      assert.equal(
        capturedPrompt.includes('similar string'),
        false,
        `Prompt (${lang}) must not invite loose "similar string" date formats`
      );
      assert.equal(
        capturedPrompt.includes('MM-YYYY'),
        true,
        `Prompt (${lang}) must explicitly forbid MM-YYYY`
      );
    }
  });

  it('5. analyzeExpiryDate accepts all 4 supported formats from Gemini and keeps them validator-compatible', async () => {
    const validResponses = [
      { detectedDate: '15.10.2026', expectedFormat: 'DD.MM.YYYY', expectedKey: '2026-10-15' },
      { detectedDate: '2026-10-15', expectedFormat: 'YYYY-MM-DD', expectedKey: '2026-10-15' },
      { detectedDate: '10/2026', expectedFormat: 'MM/YYYY', expectedKey: '2026-10' },
      { detectedDate: '10.2026', expectedFormat: 'MM.YYYY', expectedKey: '2026-10' },
    ];

    for (const item of validResponses) {
      const mockAi = createMockAiClient(async () => ({
        text: JSON.stringify({
          detectedDate: ` ${item.detectedDate} `,
          dateType: 'EXP',
          confidence: 0.94,
          originalText: `EXP ${item.detectedDate}`,
          explanation: 'Clear label.',
          needsConfirmation: false,
        }),
      }));

      const result = await analyzeExpiryDate(SAMPLE_IMAGE, 'en', undefined, { aiClient: mockAi });
      assert.equal(result.detectedDate, item.detectedDate);
      assert.equal(result.dateType, 'EXP');
      assert.equal(result.confidence, 0.94);
      assert.equal(result.needsConfirmation, false);

      const validation = validateExpiryDateInput(result.detectedDate);
      assert.equal(validation.valid, true);
      if (validation.valid) {
        assert.equal(validation.format, item.expectedFormat);
        assert.equal(validation.normalizedKey, item.expectedKey);
      }
    }
  });

  it('6. analyzeExpiryDate downgrades invalid, incomplete, or unapproved Gemini dates to unconfirmed AMBIGUOUS', async () => {
    const badAiDates = ['13.2026', '10-2026', '2025-02-29', '08/27', '2026-10', 'OCT 2026'];

    for (const badDate of badAiDates) {
      const mockAi = createMockAiClient(async () => ({
        text: JSON.stringify({
          detectedDate: badDate,
          dateType: 'EXP',
          confidence: 0.91,
          originalText: `EXP ${badDate}`,
          explanation: 'Model attempted to read label.',
          needsConfirmation: false,
        }),
      }));

      const result = await analyzeExpiryDate(SAMPLE_IMAGE, 'ka', undefined, { aiClient: mockAi });
      assert.equal(result.detectedDate, '', `Should reject "${badDate}"`);
      assert.equal(result.dateType, 'AMBIGUOUS', `Should mark "${badDate}" as AMBIGUOUS`);
      assert.equal(result.confidence, 0, `Should zero confidence for invalid "${badDate}"`);
      assert.equal(result.needsConfirmation, true, `Should require confirmation for "${badDate}"`);
      assert.equal(result.originalText, `EXP ${badDate}`);
      assert.equal(result.explanation.includes(badDate), true);
    }
  });

  it('7. Preserves genuine AMBIGUOUS results and prevents empty detectedDate from being treated as confirmed EXP', async () => {
    const genuineAmbiguous = createMockAiClient(async () => ({
      text: JSON.stringify({
        detectedDate: '',
        dateType: 'AMBIGUOUS',
        confidence: 0.25,
        originalText: '1?.0?.202?',
        explanation: 'Printed ink is faded.',
        needsConfirmation: true,
      }),
    }));

    const r1 = await analyzeExpiryDate(SAMPLE_IMAGE, 'en', undefined, { aiClient: genuineAmbiguous });
    assert.deepEqual(r1, {
      detectedDate: '',
      dateType: 'AMBIGUOUS',
      confidence: 0,
      originalText: '1?.0?.202?',
      explanation: 'Printed ink is faded.',
      needsConfirmation: true,
    });

    const emptyClaimedExp = createMockAiClient(async () => ({
      text: JSON.stringify({
        detectedDate: '   ',
        dateType: 'EXP',
        confidence: 0.8,
        originalText: 'EXP',
        explanation: 'Date digits missing.',
        needsConfirmation: false,
      }),
    }));

    const r2 = await analyzeExpiryDate(SAMPLE_IMAGE, 'en', undefined, { aiClient: emptyClaimedExp });
    assert.equal(r2.detectedDate, '');
    assert.equal(r2.dateType, 'AMBIGUOUS');
    assert.equal(r2.confidence, 0);
    assert.equal(r2.needsConfirmation, true);
  });
});
