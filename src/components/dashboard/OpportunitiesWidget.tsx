import React from 'react';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { Opportunity } from '../../hooks/useOpportunities';

interface OpportunitiesWidgetProps {
  opportunities: Opportunity[];
  onAction: (opportunity: Opportunity) => void;
  language: 'en' | 'ka';
}

export const OpportunitiesWidget: React.FC<OpportunitiesWidgetProps> = React.memo(({
  opportunities,
  onAction,
  language = 'en'
}) => {
  if (!opportunities || opportunities.length === 0) {
    return null;
  }

  const isKa = language === 'ka';

  return (
    <div className="pt-6 border-t border-white/[0.06] space-y-4 max-w-5xl">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-widest text-zinc-400 font-bold">
          <Sparkles size={13} className="text-amber-400/90" />
          <span>{isKa ? 'შესაძლებლობები' : 'Open Opportunities'}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {opportunities.map((opp) => (
          <div
            key={opp.id}
            className="p-5 rounded-xl bg-zinc-900/40 backdrop-blur-md border border-white/[0.08] hover:border-amber-400/40 transition-all duration-200 flex flex-col justify-between gap-4 shadow-xl shadow-black/40"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-amber-300 bg-amber-400/10 border border-amber-400/20 px-2 py-0.5 rounded">
                  {opp.listingTitle || (isKa ? 'მარკეტის ობიექტი' : 'Store Listing')}
                </span>
                {opp.stock !== undefined && (
                  <span className="text-[10px] font-mono text-zinc-400">
                    {isKa ? `დარჩენილია: ${opp.stock}` : `Stock: ${opp.stock}`}
                  </span>
                )}
              </div>

              <h3 className="text-sm font-bold text-white tracking-tight leading-snug">
                {opp.headline}
              </h3>

              <p className="text-xs text-zinc-400 leading-relaxed font-sans">
                {opp.reasoning}
              </p>
            </div>

            <div className="pt-3 border-t border-white/[0.06] flex items-center justify-end">
              <button
                type="button"
                onClick={() => onAction(opp)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/[0.04] hover:bg-amber-400/15 border border-white/10 hover:border-amber-400/40 text-xs font-mono text-zinc-200 hover:text-amber-200 transition-all cursor-pointer focus:outline-none focus:ring-1 focus:ring-amber-400 shadow-sm"
              >
                <span>{opp.ctaLabel}</span>
                <ArrowUpRight size={13} className="text-zinc-400 transition-transform" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
});

OpportunitiesWidget.displayName = 'OpportunitiesWidget';
