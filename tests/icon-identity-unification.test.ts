import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as lucide from 'lucide-react';

function readSrc(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('PROTON — Icon Identity Unification & Duplication Cleanup', () => {
  it('1. exports all replacement icons from lucide-react', () => {
    const required = [
      'Palette',
      'Sparkles',
      'LogIn',
      'ShoppingBag',
      'HardDrive',
      'Send',
      'ShieldCheck',
      'Info',
      'SlidersHorizontal',
    ] as const;

    for (const name of required) {
      assert.ok(Boolean((lucide as Record<string, unknown>)[name]), `lucide-react must export ${name}`);
    }
  });

  it('2. Stage A: uses Palette in all 6 Creative Studio locations and keeps Dashboard card untouched', () => {
    const appSrc = readSrc('src/App.tsx');
    assert.ok(appSrc.includes("{ id: 'creative-studio', icon: Palette, label: language === 'ka' ? 'კრეატივი' : 'Creative' }"));
    assert.ok(appSrc.includes("icon={Palette} \n                      label={language === 'ka' ? 'კრეატიული სტუდია' : 'Creative Studio'}"));
    const creativePaletteEntries = appSrc.match(/id:\s*'creative-studio'[^}\n]*icon:\s*Palette/g) ?? [];
    assert.equal(creativePaletteEntries.length, 3, 'Mobile Bottom Nav, Mobile Nav Drawer, and Header Desktop Sub-Nav must all use Palette');

    const quickSearchSrc = readSrc('src/components/HeaderQuickSearch.tsx');
    assert.ok(quickSearchSrc.includes("case 'creative': return <Palette size={14} className=\"text-cyan-400\" />;"));
    assert.ok(!/\bSparkles\b/.test(quickSearchSrc), 'HeaderQuickSearch should no longer import or use Sparkles');

    const studioHubSrc = readSrc('src/components/CreativeStudioHub.tsx');
    assert.ok(studioHubSrc.includes('<Palette size={12} />'));
    assert.ok(!/\bSparkles\b/.test(studioHubSrc), 'CreativeStudioHub should no longer import or use Sparkles');

    const dashboardSrc = readSrc('src/components/DashboardView.tsx');
    assert.ok(dashboardSrc.includes('<Palette size={22} />'));
    assert.ok(dashboardSrc.includes('<Sparkles size={22} />'));
  });

  it('3. Stage B: replaces all 8 semantically incorrect icons while preserving classes and sizes', () => {
    const clipsSrc = readSrc('src/components/ClipsView.tsx');
    assert.ok(clipsSrc.includes('<LogIn size={16} />'));
    assert.ok(clipsSrc.includes('<ShoppingBag size={14} className="text-proton-accent" />'));
    assert.ok(clipsSrc.includes('<HardDrive size={14} className="text-emerald-400" />'));
    assert.ok(!/\bSparkles\b/.test(clipsSrc), 'ClipsView should no longer import or use Sparkles');

    const drawerSrc = readSrc('src/components/clips/ClipStoreDrawer.tsx');
    assert.ok(drawerSrc.includes('<ShieldCheck size={12} className="text-proton-accent" />'));
    assert.ok(drawerSrc.includes('<Send size={14} />'));
    assert.ok(drawerSrc.includes('<Sparkles size={11} />'), 'ClipStoreDrawer line 379 badge should remain untouched');

    const buyerOrdersSrc = readSrc('src/components/market-hub/BuyerOrders.tsx');
    assert.ok(buyerOrdersSrc.includes('<ShoppingBag size={14} />'));
    assert.ok(!/\bSparkles\b/.test(buyerOrdersSrc), 'BuyerOrders should no longer import or use Sparkles');

    const confirmSrc = readSrc('src/components/market-hub/ConfirmActionModal.tsx');
    assert.ok(confirmSrc.includes('{isDanger ? <AlertTriangle size={20} /> : <Info size={20} />}'));
    assert.ok(!/\bSparkles\b/.test(confirmSrc), 'ConfirmActionModal should no longer import or use Sparkles');

    const settingsSrc = readSrc('src/components/SettingsView.tsx');
    assert.ok(settingsSrc.includes('icon: SlidersHorizontal'));
    assert.ok(!/\bPalette\b/.test(settingsSrc), 'SettingsView should no longer import or use Palette');
  });

  it('4. Stage C: removes verified unused Sparkles/Palette imports', () => {
    const cabinetSrc = readSrc('src/components/CabinetView.tsx');
    assert.ok(!/\bSparkles\b/.test(cabinetSrc));
    assert.ok(!/\bPalette\b/.test(cabinetSrc));

    for (const file of [
      'src/components/BusinessHubView.tsx',
      'src/components/FocusTimerWidget.tsx',
      'src/components/EnterpriseWorkflowBuilder.tsx',
    ]) {
      assert.ok(!/\bSparkles\b/.test(readSrc(file)), `${file} should not import unused Sparkles`);
    }
  });

  it('5. preserves AI-semantic Sparkles usages and CommercialHub Sparkle element', () => {
    assert.ok(readSrc('src/App.tsx').includes('<Sparkles size={12} />'));
    assert.ok(readSrc('src/components/PersonasView.tsx').includes('<Sparkles size={32} className="text-cyan-400" />'));
    assert.ok(readSrc('src/components/WorkflowsView.tsx').includes('<Sparkles size={28} />'));
    assert.ok(readSrc('src/components/AvatarEditorModal.tsx').includes('<Sparkles size={14} />'));
    assert.ok(readSrc('src/components/market-hub/CreateListingWizard.tsx').includes('<Sparkles size={14} className="stroke-[2.5] text-proton-accent shrink-0" />'));
    assert.ok(readSrc('src/components/OrganizerView.tsx').includes('<Sparkles size={10} className="text-proton-accent" />'));
    assert.ok(readSrc('src/components/NotificationCenter.tsx').includes('return <Sparkles size={14} className="text-proton-accent" />;'));
    assert.ok(readSrc('src/components/dashboard/OpportunitiesWidget.tsx').includes('<Sparkles size={13} className="text-amber-400/90" />'));
    assert.ok(readSrc('src/components/CommercialHub.tsx').includes('<Sparkle size={14} className="animate-spin" />'));
  });
});
