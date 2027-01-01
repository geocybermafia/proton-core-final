import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  EXPIRY_HIGH_CONFIDENCE_THRESHOLD,
  EXPIRY_MEDIUM_CONFIDENCE_THRESHOLD,
  evaluateExpiryConfirmation,
} from '../src/lib/magnifierUtils.js';
import { translations } from '../src/translations.js';

describe('EXP-04 — Safe confirmation guard for ambiguous / low-confidence AI results', () => {
  it('1. Reuses the app existing confidence scale (0.8 high / 0.5 medium)', () => {
    assert.equal(EXPIRY_HIGH_CONFIDENCE_THRESHOLD, 0.8);
    assert.equal(EXPIRY_MEDIUM_CONFIDENCE_THRESHOLD, 0.5);
  });

  it('2. Allows confirming high-confidence valid EXP (and BB) without extra checkbox when needsConfirmation is false', () => {
    const exp = evaluateExpiryConfirmation(
      {
        detectedDate: '15.10.2026',
        dateType: 'EXP',
        confidence: 0.92,
        needsConfirmation: false,
      },
      '15.10.2026',
      false
    );
    assert.deepEqual(exp, {
      canConfirm: true,
      requiresManualVerification: false,
      value: '15.10.2026',
      format: 'DD.MM.YYYY',
      normalizedKey: '2026-10-15',
    });

    const boundary = evaluateExpiryConfirmation(
      {
        detectedDate: '10.2026',
        dateType: 'BB',
        confidence: 0.8,
        needsConfirmation: false,
      },
      '10.2026',
      false
    );
    assert.deepEqual(boundary, {
      canConfirm: true,
      requiresManualVerification: false,
      value: '10.2026',
      format: 'MM.YYYY',
      normalizedKey: '2026-10',
    });
  });

  it('3. Requires explicit manual verification for low/medium/invalid confidence valid EXP', () => {
    for (const badConfidence of [0.79, 0.55, 0.2, 0, -0.5, 1.5, Number.NaN]) {
      const blocked = evaluateExpiryConfirmation(
        {
          detectedDate: '2026-10-15',
          dateType: 'EXP',
          confidence: badConfidence,
          needsConfirmation: false,
        },
        '2026-10-15',
        false
      );
      assert.deepEqual(blocked, {
        canConfirm: false,
        requiresManualVerification: true,
        reason: 'low_confidence',
      });

      const verified = evaluateExpiryConfirmation(
        {
          detectedDate: '2026-10-15',
          dateType: 'EXP',
          confidence: badConfidence,
          needsConfirmation: false,
        },
        '2026-10-15',
        true
      );
      assert.equal(verified.canConfirm, true);
      assert.equal(verified.requiresManualVerification, true);
    }
  });

  it('4. Blocks automatic confirmation when needsConfirmation === true until explicitly verified', () => {
    const blocked = evaluateExpiryConfirmation(
      {
        detectedDate: '15.10.2026',
        dateType: 'EXP',
        confidence: 0.95,
        needsConfirmation: true,
      },
      '15.10.2026',
      false
    );
    assert.deepEqual(blocked, {
      canConfirm: false,
      requiresManualVerification: true,
      reason: 'needs_confirmation',
    });

    const verified = evaluateExpiryConfirmation(
      {
        detectedDate: '15.10.2026',
        dateType: 'EXP',
        confidence: 0.95,
        needsConfirmation: true,
      },
      '15.10.2026',
      true
    );
    assert.equal(verified.canConfirm, true);
    assert.equal(verified.requiresManualVerification, true);
  });

  it('5. Hard-blocks AMBIGUOUS, MFG, and OTHER/unknown date types even with high confidence and userVerified=true', () => {
    assert.deepEqual(
      evaluateExpiryConfirmation(
        { detectedDate: '15.10.2026', dateType: 'AMBIGUOUS', confidence: 0.99, needsConfirmation: false },
        '15.10.2026',
        true
      ),
      {
        canConfirm: false,
        requiresManualVerification: false,
        reason: 'ambiguous_date',
      }
    );

    assert.deepEqual(
      evaluateExpiryConfirmation(
        { detectedDate: '15.10.2026', dateType: 'MFG', confidence: 0.99, needsConfirmation: false },
        '15.10.2026',
        true
      ),
      {
        canConfirm: false,
        requiresManualVerification: false,
        reason: 'mfg_date',
      }
    );

    assert.deepEqual(
      evaluateExpiryConfirmation(
        { detectedDate: '15.10.2026', dateType: 'OTHER', confidence: 0.99, needsConfirmation: false },
        '15.10.2026',
        true
      ),
      {
        canConfirm: false,
        requiresManualVerification: false,
        reason: 'unsupported_date_type',
      }
    );
  });

  it('6. Rejects empty or invalid detectedDate and empty/invalid editableDate even when userVerified=true', () => {
    // Missing AI result
    assert.deepEqual(evaluateExpiryConfirmation(null, '15.10.2026', true), {
      canConfirm: false,
      requiresManualVerification: false,
      reason: 'missing_result',
    });

    // Empty detectedDate (even if user types a valid date)
    assert.deepEqual(
      evaluateExpiryConfirmation(
        { detectedDate: '', dateType: 'EXP', confidence: 0.95, needsConfirmation: false },
        '15.10.2026',
        true
      ),
      {
        canConfirm: false,
        requiresManualVerification: false,
        reason: 'empty_detected_date',
      }
    );

    // Invalid detectedDate
    assert.deepEqual(
      evaluateExpiryConfirmation(
        { detectedDate: '13.2026', dateType: 'EXP', confidence: 0.95, needsConfirmation: false },
        '15.10.2026',
        true
      ),
      {
        canConfirm: false,
        requiresManualVerification: false,
        reason: 'invalid_detected_date',
      }
    );

    // Valid detectedDate, empty editableDate
    assert.deepEqual(
      evaluateExpiryConfirmation(
        { detectedDate: '15.10.2026', dateType: 'EXP', confidence: 0.95, needsConfirmation: false },
        '   ',
        true
      ),
      {
        canConfirm: false,
        requiresManualVerification: false,
        reason: 'empty_date',
      }
    );

    // Valid detectedDate, invalid editableDate
    assert.deepEqual(
      evaluateExpiryConfirmation(
        { detectedDate: '15.10.2026', dateType: 'EXP', confidence: 0.95, needsConfirmation: false },
        '2025-02-29',
        true
      ),
      {
        canConfirm: false,
        requiresManualVerification: false,
        reason: 'invalid_date',
      }
    );
  });

  it('7. SmartMagnifierView re-validates inside handleConfirmExpiry() and provides bilingual EN/KA messages', () => {
    const viewSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/SmartMagnifierView.tsx'),
      'utf8'
    );

    // Direct re-validation inside handleConfirmExpiry (not just disabled button)
    const confirmStart = viewSource.indexOf('const handleConfirmExpiry = () => {');
    assert.ok(confirmStart !== -1);
    const confirmBody = viewSource.slice(confirmStart, confirmStart + 700);
    assert.equal(confirmBody.includes('evaluateExpiryConfirmation('), true);
    assert.equal(viewSource.includes('disabled={!confirmationEvaluation.canConfirm}'), true);
    assert.equal(viewSource.includes('setManualVerificationChecked(false)'), true);

    const requiredKeys = [
      'errConfirmAmbiguous',
      'errConfirmMfg',
      'errConfirmUnsupportedType',
      'errConfirmInvalidDetectedDate',
      'errConfirmVerificationRequired',
      'manualVerifyTitleLowConfidence',
      'manualVerifyTitleNeedsConfirmation',
      'manualVerifyCheckbox',
    ] as const;

    for (const key of requiredKeys) {
      assert.equal(typeof translations.en.magnifier[key], 'string', `Missing EN ${key}`);
      assert.equal(translations.en.magnifier[key].length > 0, true, `Empty EN ${key}`);
      assert.equal(typeof translations.ka.magnifier[key], 'string', `Missing KA ${key}`);
      assert.equal(translations.ka.magnifier[key].length > 0, true, `Empty KA ${key}`);
    }
  });
});
