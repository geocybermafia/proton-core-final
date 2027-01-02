import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('MAG-VIS-02 — Compact Smart Magnifier toolbar layout', () => {
  const viewPath = path.resolve(process.cwd(), 'src/components/SmartMagnifierView.tsx');
  const source = fs.readFileSync(viewPath, 'utf8');

  it('1. Removes the separate standalone bottom Saved Checks bar and integrates toggle into Quick Tools', () => {
    assert.equal(
      source.includes('{/* Compact Collapsible Toggle Bar for Saved Expiry Checks */}'),
      false,
      'Standalone bottom Saved Checks toggle bar must be removed'
    );
    assert.ok(
      source.includes('onClick={toggleSavedChecks}'),
      'Saved Checks toggle button must remain wired to toggleSavedChecks'
    );
    assert.ok(
      source.includes('aria-expanded={showSavedChecks}'),
      'Saved Checks toggle must preserve aria-expanded state'
    );
    assert.ok(
      source.includes('aria-label={t.savedChecksTitle}'),
      'Saved Checks toggle must preserve accessible label'
    );
    assert.ok(
      source.includes('{savedChecks.length}'),
      'Saved Checks toggle must display count badge'
    );
  });

  it('2. Collapses 5 readability modes on mobile (< sm) while keeping them always inline on sm+', () => {
    assert.ok(
      source.includes('const [showModesMobile, setShowModesMobile] = useState(false);'),
      'Mobile modes collapse state must default to false'
    );
    assert.ok(
      source.includes('aria-controls="magnifier-readability-modes"'),
      'Mobile modes toggle must reference the modes group via aria-controls'
    );
    assert.ok(
      source.includes('id="magnifier-readability-modes"'),
      'Modes container must have matching id'
    );
    assert.ok(
      source.includes("showModesMobile ? 'flex pt-0.5' : 'hidden sm:flex'"),
      'Modes must collapse cleanly on mobile and stay visible inline on sm+'
    );
    assert.ok(
      source.includes('flex-wrap items-center gap-1.5 sm:gap-2'),
      'Modes must wrap cleanly without hidden horizontal scrollbars'
    );
    assert.equal(
      source.includes('overflow-x-auto no-scrollbar'),
      false,
      'Must not introduce hidden horizontal scrollbars'
    );
  });

  it('3. Keeps AI Expiry button easily accessible on mobile and inline inside primary bar on sm+', () => {
    assert.ok(
      source.includes('const renderAiRecognizeButton ='),
      'Shared AI recognize button helper must exist'
    );
    assert.ok(
      source.includes("sm:hidden shrink-0 bg-proton-card border-t border-proton-border px-2 py-1 flex items-center justify-center"),
      'Mobile frozen AI button row must be compact and visible only below sm'
    );
    assert.ok(
      source.includes("{isFrozen && renderAiRecognizeButton('hidden sm:flex flex-1 min-w-0')}"),
      'Tablet/desktop frozen AI button must sit inline in the primary control bar'
    );
  });

  it('4. Preserves all primary controls, error banner, and >= 48px primary touch targets with reduced height', () => {
    assert.ok(source.includes('onClick={handleZoomOut}'));
    assert.ok(source.includes('onClick={handleResetZoom}'));
    assert.ok(source.includes('onClick={handleZoomIn}'));
    assert.ok(source.includes('onClick={handleFreezeToggle}'));
    assert.ok(source.includes('onClick={() => handleSelectMode(\'smart_readability\')}'));
    assert.ok(source.includes('onClick={() => setReadingAreaActive((prev) => !prev)}'));
    assert.ok(source.includes('role="alert"'));
    assert.ok(source.includes('{expiryError}'));
    assert.ok(source.includes('min-w-[48px] min-h-[48px]'));
    assert.ok(source.includes('h-12 min-h-[48px]'));
  });
});
