import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CATEGORY_EMOJIS,
  PROJECT_CATEGORY_IDS,
  getCategoryLabel,
  getGroupedCategoriesForListingType,
} from '../src/components/market-hub/MarketConstants.js';
import { getCategoryFormSchema } from '../src/components/market-hub/ListingSchemas.js';
import {
  PROJECT_CATEGORY_ICON_MAP,
  ProjectDirectionHeaderIcon,
  getProjectCategoryIcon,
} from '../src/components/market-hub/ProjectCategoryIcons.js';
import { ProjectCategorySelector } from '../src/components/market-hub/ProjectCategorySelector.js';
import { translations } from '../src/translations.js';

describe('Project Category Geometric Icons & Selector UI', () => {
  it('provides five distinct geometric SVG icons and preserves CATEGORY_EMOJIS globally', () => {
    assert.deepEqual(Object.keys(PROJECT_CATEGORY_ICON_MAP).sort(), [...PROJECT_CATEGORY_IDS].sort());

    const renderedSvgs = new Set<string>();
    for (const id of PROJECT_CATEGORY_IDS) {
      const Icon = getProjectCategoryIcon(id);
      const markup = renderToStaticMarkup(React.createElement(Icon, { size: 20 }));
      assert.match(markup, /^<svg\b/);
      assert.match(markup, /viewBox="0 0 24 24"/);
      assert.match(markup, /aria-hidden="true"/);
      renderedSvgs.add(markup);
    }
    assert.equal(renderedSvgs.size, 5, 'Each of the 5 Project categories must have a unique SVG icon');

    const fallbackMarkup = renderToStaticMarkup(React.createElement(getProjectCategoryIcon('project'), { size: 20 }));
    const headerMarkup = renderToStaticMarkup(React.createElement(ProjectDirectionHeaderIcon, { size: 20 }));
    assert.equal(fallbackMarkup, headerMarkup);

    // Ensure CATEGORY_EMOJIS remains intact for Product/Service/Filter consumers
    assert.equal(CATEGORY_EMOJIS['youtube-channels'], '▶️');
    assert.equal(CATEGORY_EMOJIS['social-accounts'], '📣');
    assert.equal(CATEGORY_EMOJIS['digital-projects'], '🚀');
    assert.equal(CATEGORY_EMOJIS['project-jobs'], '🧑‍💻');
    assert.equal(CATEGORY_EMOJIS.collaboration, '🤝');
    assert.equal(CATEGORY_EMOJIS.phones, '📱');
    assert.equal(CATEGORY_EMOJIS.service, '⚡');
  });

  it('renders both Project groups, all 5 data-testids, zero emojis, and proper aria-pressed in EN and KA', () => {
    for (const lang of ['en', 'ka'] as const) {
      const t = translations[lang];
      const groups = getGroupedCategoriesForListingType('project', t, lang);
      assert.equal(groups.length, 2);
      assert.deepEqual(groups.map(g => g.groupId), ['digital_assets', 'jobs_collaboration']);

      for (const selectedId of PROJECT_CATEGORY_IDS) {
        const html = renderToStaticMarkup(
          React.createElement(ProjectCategorySelector, {
            language: lang,
            directionTitle: lang === 'ka' ? 'პროექტი' : 'Project',
            categoryGroups: groups,
            selectedCategory: selectedId,
            isUnmatchedLegacyCategory: false,
            legacyCategoryLabel: '',
            onSelectCategory: () => {},
          })
        );

        assert.match(html, /data-testid="category-select"/);
        for (const id of PROJECT_CATEGORY_IDS) {
          assert.match(html, new RegExp(`data-testid="category-option-${id}"`));
          const escapedPattern = new RegExp(
            `data-testid="category-option-${id}"[^>]*aria-pressed="${id === selectedId ? 'true' : 'false'}"`
          );
          assert.match(html, escapedPattern);
        }

        // Verify zero category/header emojis leaked into ProjectCategorySelector
        for (const forbiddenEmoji of ['📁', '📣', '▶️', '🚀', '🧑‍💻', '🤝', '🏷️']) {
          assert.equal(html.includes(forbiddenEmoji), false, `Found emoji ${forbiddenEmoji} in ProjectCategorySelector`);
        }

        // Verify Georgian/English labels render cleanly without truncation classes
        const decodedHtml = html.replace(/&amp;/g, '&');
        for (const id of PROJECT_CATEGORY_IDS) {
          const expectedLabel = getCategoryLabel(id, t, lang);
          assert.equal(decodedHtml.includes(expectedLabel), true, `Missing label ${expectedLabel} in ${lang}`);
        }
      }
    }
  });

  it('resolves unique dynamic title labels and placeholders in EN and KA for all 5 Project categories', () => {
    const expectedTitles: Record<string, { en: string; ka: string }> = {
      'social-accounts': { en: 'Account / Page Name', ka: 'ანგარიშის / გვერდის დასახელება' },
      'youtube-channels': { en: 'Channel Name', ka: 'არხის სახელი' },
      'digital-projects': { en: 'Digital Project Name', ka: 'ციფრული პროექტის დასახელება' },
      'project-jobs': { en: 'Job / Task Title', ka: 'ვაკანსიის / დავალების სათაური' },
      collaboration: { en: 'Collaboration / Partnership Title', ka: 'თანამშრომლობის / პარტნიორობის სათაური' },
    };

    for (const id of PROJECT_CATEGORY_IDS) {
      const schema = getCategoryFormSchema('project', id);
      assert.equal(schema.categoryId, id);
      assert.equal(schema.titleLabelEn, expectedTitles[id].en);
      assert.equal(schema.titleLabelKa, expectedTitles[id].ka);
      assert.ok(schema.titlePlaceholderEn.trim().length > 0);
      assert.ok(schema.titlePlaceholderKa.trim().length > 0);
    }
  });
});
