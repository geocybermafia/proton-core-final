import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('MAG-VIS-01 — AI Expiry modal height constraint and internal scrolling', () => {
  const viewPath = path.resolve(process.cwd(), 'src/components/SmartMagnifierView.tsx');
  const source = fs.readFileSync(viewPath, 'utf8');

  const modalMarker = '{/* AI Expiry Confirmation Modal */}';
  const modalStart = source.indexOf(modalMarker);
  const modalEnd = source.indexOf('{/* Large Ergonomic Mobile Control Bar');
  const modalBlock =
    modalStart !== -1 && modalEnd !== -1 ? source.slice(modalStart, modalEnd) : '';

  it('1. Modal dialog caps height at max-h-[90dvh] with flex-col and overflow-hidden', () => {
    assert.ok(modalStart !== -1 && modalEnd !== -1, 'AI Expiry Confirmation Modal block must exist');

    const dialogMatch = modalBlock.match(
      /role="dialog"\s+aria-modal="true"\s+className="([^"]+)"/
    );
    assert.ok(dialogMatch, 'Modal dialog element with role="dialog" and aria-modal="true" must exist');

    const classes = dialogMatch[1].split(/\s+/);
    assert.ok(classes.includes('max-h-[90dvh]'), 'Dialog must constrain height with max-h-[90dvh]');
    assert.ok(classes.includes('flex'), 'Dialog must use flex layout');
    assert.ok(classes.includes('flex-col'), 'Dialog must use flex-col layout');
    assert.ok(classes.includes('overflow-hidden'), 'Dialog must clip outer overflow so body scrolls inside');
    assert.ok(classes.includes('max-w-md'), 'Dialog must preserve max-w-md styling');
    assert.ok(classes.includes('rounded-2xl'), 'Dialog must preserve rounded-2xl styling');
    assert.ok(classes.includes('p-6'), 'Dialog must preserve p-6 styling');
  });

  it('2. Modal header and bottom action footer are pinned with shrink-0', () => {
    assert.ok(modalBlock.includes('className="flex items-center justify-between gap-2 shrink-0"'));
    assert.ok(modalBlock.includes('className="flex items-center gap-2 pt-2 shrink-0"'));

    // Retry and Confirm action buttons remain inside the pinned footer
    const footerStart = modalBlock.indexOf('className="flex items-center gap-2 pt-2 shrink-0"');
    const footerBlock = modalBlock.slice(footerStart);
    assert.ok(footerBlock.includes('handleRecognizeExpiry()'), 'Retry button must stay wired to handleRecognizeExpiry()');
    assert.ok(footerBlock.includes('{t.retry}'), 'Retry button label translation must stay intact');
    assert.ok(footerBlock.includes('onClick={handleConfirmExpiry}'), 'Confirm button must stay wired to handleConfirmExpiry');
    assert.ok(footerBlock.includes('disabled={!confirmationEvaluation.canConfirm}'), 'Confirm disabled guard must stay intact');
    assert.ok(footerBlock.includes('{t.confirm}'), 'Confirm button label translation must stay intact');
  });

  it('3. Modal main body scrolls internally with flex-1 min-h-0 overflow-y-auto', () => {
    const bodyMatch = modalBlock.match(
      /<div className="([^"]*overflow-y-auto[^"]*)">/
    );
    assert.ok(bodyMatch, 'Scrollable modal body container must exist');

    const bodyClasses = bodyMatch[1].split(/\s+/);
    assert.ok(bodyClasses.includes('flex-1'), 'Scrollable body must fill remaining modal height (flex-1)');
    assert.ok(bodyClasses.includes('min-h-0'), 'Scrollable body must include min-h-0 so flex child can shrink and scroll');
    assert.ok(bodyClasses.includes('overflow-y-auto'), 'Scrollable body must enable vertical scrolling');

    // Long content fields live inside the scrollable body, above the pinned footer
    const bodyStart = modalBlock.indexOf(bodyMatch[0]);
    const footerStart = modalBlock.indexOf('className="flex items-center gap-2 pt-2 shrink-0"');
    const bodyBlock = modalBlock.slice(bodyStart, footerStart);

    assert.ok(bodyBlock.includes('{aiExpiryResult.originalText}'), 'originalText must live in scrollable body');
    assert.ok(bodyBlock.includes('{aiExpiryResult.explanation}'), 'explanation must live in scrollable body');
    assert.ok(bodyBlock.includes('manualVerificationChecked'), 'manual verification checkbox must live in scrollable body');
    assert.ok(bodyBlock.includes('editableDate'), 'editableDate input must live in scrollable body');
  });

  it('4. Open/close logic, translations, and safety guards remain unchanged', () => {
    assert.ok(modalBlock.includes('{showExpiryModal && aiExpiryResult && ('));
    assert.ok(modalBlock.includes('onClick={() => setShowExpiryModal(false)}'));
    assert.ok(modalBlock.includes('aria-label={t.close}'));
    assert.ok(modalBlock.includes('{t.aiResultTitle}'));
    assert.ok(modalBlock.includes('{t.aiDateType}'));
    assert.ok(modalBlock.includes('{t.aiConfidence}'));
    assert.ok(modalBlock.includes('{t.aiEditableDate}'));
    assert.ok(modalBlock.includes('{t.aiOriginalText}'));
    assert.ok(modalBlock.includes('{t.aiExplanation}'));
  });
});
