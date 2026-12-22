import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('PersonasView Mobile List-First Behavior', () => {
  const filePath = path.resolve(process.cwd(), 'src/components/PersonasView.tsx');
  const content = fs.readFileSync(filePath, 'utf8');

  it('1. mobileShowChat initializes to false so mobile opens on the assistants list', () => {
    assert.ok(
      content.includes('const [mobileShowChat, setMobileShowChat] = useState(false);'),
      'mobileShowChat must initialize to false'
    );
    assert.ok(
      !content.includes('useState(!!initialPersonaId || !!selectedPersona)'),
      'mobileShowChat must not auto-open because selectedPersona defaults to Store Manager'
    );
  });

  it('2. mobile sidebar visibility depends only on mobileShowChat while preserving Desktop md:flex', () => {
    assert.ok(
      content.includes('mobileShowChat ? "hidden md:flex" : "flex"'),
      'Sidebar must stay visible on mobile when mobileShowChat is false and remain md:flex on desktop'
    );
    assert.ok(
      !content.includes('(mobileShowChat || selectedPersona) ? "hidden md:flex" : "flex"'),
      'Sidebar must not be hidden on mobile merely because selectedPersona is set'
    );
  });

  it('3. selecting a persona opens chat on mobile and keeps selectedPersona updated', () => {
    assert.match(
      content,
      /onClick=\{\(\) => \{\s*setSelectedPersona\(p\);\s*setMobileShowChat\(true\);\s*\}\}/,
      'Clicking a persona card must select it and set mobileShowChat(true)'
    );
  });

  it('4. back button in chat header closes mobile chat and returns to the assistants list', () => {
    assert.match(
      content,
      /onClick=\{\(\) => setMobileShowChat\(false\)\}/,
      'Back button must set mobileShowChat(false) to return to the assistants list'
    );
  });

  it('5. Desktop Split View classes and default Store Manager pre-selection remain intact', () => {
    assert.ok(
      content.includes("return personas.find(p => p.id === 'proton-store-manager') || personas[0] || null;"),
      'Default selectedPersona pre-selection for Desktop Split View must remain intact'
    );
    assert.ok(
      content.includes('"hidden md:flex md:relative"'),
      'Chat pane must remain hidden on mobile when mobileShowChat is false and stay visible in Desktop Split View'
    );
    assert.ok(
      content.includes('md:relative md:inset-auto md:z-auto md:bg-black/70 md:border md:border-cyan-500/30 md:rounded-2xl h-[100dvh] md:h-full'),
      'Desktop chat pane layout classes must remain intact when mobileShowChat is true'
    );
  });

  it('6. App.tsx does not auto-pass a non-null selectedPersonaId on initial mount', () => {
    const appPath = path.resolve(process.cwd(), 'src/App.tsx');
    const appContent = fs.readFileSync(appPath, 'utf8');
    assert.ok(
      appContent.includes('const [selectedPersonaId, setSelectedPersonaId] = useState<string | null>(null);'),
      'App.tsx selectedPersonaId must default to null'
    );
  });
});
