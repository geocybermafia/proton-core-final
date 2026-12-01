import React from 'react';
import { cn } from '../../lib/utils';
import { CategorySubgroup } from './MarketConstants';
import {
  ProjectDirectionHeaderIcon,
  getProjectCategoryIcon,
} from './ProjectCategoryIcons';

export interface ProjectCategorySelectorProps {
  language: string;
  directionTitle: string;
  categoryGroups: CategorySubgroup[];
  selectedCategory: string;
  isUnmatchedLegacyCategory: boolean;
  legacyCategoryLabel: string;
  onSelectCategory: (categoryId: string) => void;
}

export const ProjectCategorySelector: React.FC<ProjectCategorySelectorProps> = ({
  language,
  directionTitle,
  categoryGroups,
  selectedCategory,
  isUnmatchedLegacyCategory,
  legacyCategoryLabel,
  onSelectCategory,
}) => {
  const isKa = language === 'ka';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <label className="text-[13px] sm:text-sm font-bold text-proton-project-text flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-full bg-proton-project-icon-bg border border-proton-project-border text-proton-project-accent flex items-center justify-center shrink-0">
            <ProjectDirectionHeaderIcon size={17} />
          </span>
          <span className="leading-snug">
            {isKa
              ? `${directionTitle} — აირჩიეთ კატეგორია`
              : `${directionTitle} — Select Category`}
          </span>
          <span className="text-rose-500">*</span>
        </label>
        <span className="text-xs font-medium text-proton-project-muted">
          {isKa
            ? `ნაჩვენებია მხოლოდ „${directionTitle}“-ის კატეგორიები`
            : `Showing ${directionTitle} categories only`}
        </span>
      </div>

      {isUnmatchedLegacyCategory && (
        <div
          data-testid="legacy-listing-type-selector"
          className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="text-xs font-semibold text-proton-project-text flex items-center gap-2">
            <span className="font-bold text-amber-600 dark:text-amber-400">
              {isKa ? 'ძველი კატეგორია შენარჩუნებულია:' : 'Legacy category preserved:'}
            </span>
            <span>{legacyCategoryLabel}</span>
          </div>
          <span className="text-xs text-proton-project-muted">
            {isKa
              ? 'შეგიძლიათ დატოვოთ ან აირჩიოთ ახალი კატეგორია ქვემოთ'
              : 'Keep it as-is or select a new category below'}
          </span>
        </div>
      )}

      <div
        className="rounded-2xl bg-proton-project-surface border border-proton-project-border p-4 sm:p-5 space-y-5"
        data-testid="category-select"
      >
        {categoryGroups.map((group, groupIdx) => {
          const isTwoColumnGroup = group.categories.length === 2;
          return (
            <div
              key={group.groupId}
              className={cn(
                'space-y-3',
                groupIdx > 0 && 'pt-4 border-t border-proton-project-border'
              )}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-0.5">
                <h4 className="text-[13px] font-bold tracking-tight text-proton-project-group-title">
                  {group.title}
                </h4>
                {group.subtitle && (
                  <span className="text-xs font-medium text-proton-project-muted leading-snug">
                    {group.subtitle}
                  </span>
                )}
              </div>

              <div
                className={cn(
                  'grid grid-cols-1 gap-3',
                  isTwoColumnGroup
                    ? 'sm:grid-cols-2'
                    : 'sm:grid-cols-2 lg:grid-cols-3'
                )}
              >
                {group.categories.map((cat) => {
                  const isSelected = selectedCategory === cat.id;
                  const CategoryIcon = getProjectCategoryIcon(cat.id);

                  return (
                    <button
                      key={cat.id}
                      type="button"
                      data-testid={`category-option-${cat.id}`}
                      aria-pressed={isSelected}
                      onClick={() => onSelectCategory(cat.id)}
                      className={cn(
                        'relative min-h-[64px] h-full w-full px-3.5 py-3 rounded-xl border text-left transition-colors duration-150 flex items-center gap-3 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-proton-project-accent-ring',
                        !isTwoColumnGroup && 'lg:flex-col lg:items-start lg:justify-between lg:p-4 lg:gap-3',
                        isSelected
                          ? 'bg-proton-project-card-selected border-proton-project-border-selected ring-1 ring-proton-project-accent-ring text-proton-project-text-selected shadow-sm font-bold'
                          : 'bg-proton-project-card border-proton-project-border text-proton-project-text hover:bg-proton-project-card-hover hover:border-proton-project-border-hover font-semibold'
                      )}
                    >
                      <span
                        className={cn(
                          'w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors duration-150',
                          isSelected
                            ? 'bg-proton-project-icon-bg-selected border-proton-project-border-selected/35 text-proton-project-accent'
                            : 'bg-proton-project-icon-bg border-proton-project-border text-proton-project-accent'
                        )}
                      >
                        <CategoryIcon size={20} />
                      </span>

                      <span
                        className={cn(
                          'flex-1 min-w-0 text-[13px] sm:text-sm leading-snug',
                          !isTwoColumnGroup && 'lg:w-full lg:flex-none'
                        )}
                      >
                        {cat.label}
                      </span>

                      <span
                        aria-hidden="true"
                        className={cn(
                          'w-5 h-5 rounded-full shrink-0 transition-colors duration-150',
                          !isTwoColumnGroup && 'lg:absolute lg:top-4 lg:right-4',
                          isSelected
                            ? 'border-[5px] border-proton-project-border-selected bg-white'
                            : 'border-[1.75px] border-proton-project-radio bg-proton-project-card'
                        )}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
