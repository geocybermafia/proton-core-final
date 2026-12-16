import React from 'react';
import { ArrowUpRight, MessageSquare, Play, ShoppingBag, Video } from 'lucide-react';
import { LandingCopy } from './landingContent';

export type PreviewTab = 'market' | 'clips' | 'chat';

interface LandingProductPreviewProps {
  copy: LandingCopy['preview'];
  activeTab: PreviewTab;
  onTabChange: (tab: PreviewTab) => void;
  onExploreMarket?: () => void;
  onExploreClips?: () => void;
  onSignUp: () => void;
  variant?: 'hero' | 'platform';
}

export const LandingProductPreview: React.FC<LandingProductPreviewProps> = ({
  copy,
  activeTab,
  onTabChange,
  onExploreMarket,
  onExploreClips,
  onSignUp,
  variant = 'hero',
}) => {
  const handlePrimaryPreviewAction = () => {
    if (activeTab === 'market' && onExploreMarket) {
      onExploreMarket();
      return;
    }
    if (activeTab === 'clips' && onExploreClips) {
      onExploreClips();
      return;
    }
    onSignUp();
  };

  const actionText =
    activeTab === 'market'
      ? copy.marketAction
      : activeTab === 'clips'
        ? copy.clipsAction
        : copy.chatAction;

  return (
    <div className="w-full rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_18px_48px_-24px_rgba(15,23,42,0.12)] overflow-hidden">
      {/* Window chrome + Segmented Surface Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[#E2E8F0] bg-[#F8FAFC]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-[#0F172A] tracking-tight truncate">
            PROTON
          </span>
          <span className="text-[#CBD5E1]" aria-hidden="true">/</span>
          <span className="text-xs text-[#64748B] truncate">
            {activeTab === 'market'
              ? copy.tabMarket
              : activeTab === 'clips'
                ? copy.tabClips
                : copy.tabChat}
          </span>
        </div>

        <div
          role="tablist"
          aria-label="Product preview switcher"
          className="inline-flex items-center p-0.5 rounded-lg bg-[#E9EEF5] border border-[#DCE3EE]"
        >
          {(
            [
              { id: 'market', label: copy.tabMarket },
              { id: 'clips', label: copy.tabClips },
              { id: 'chat', label: copy.tabChat },
            ] as const
          ).map((tab) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => onTabChange(tab.id)}
                className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Preview Body */}
      <div className={variant === 'hero' ? 'p-4 sm:p-5 min-h-[320px] flex flex-col justify-between' : 'p-5 sm:p-6 min-h-[360px] flex flex-col justify-between'}>
        {activeTab === 'market' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F1F5F9]">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
                <ShoppingBag className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
                <span>{copy.marketHeading}</span>
              </div>
              <div className="flex items-center gap-3 text-xs text-[#64748B]">
                <span className="font-semibold text-[#1D4ED8]">{copy.marketFilterAll}</span>
                <span aria-hidden="true">·</span>
                <span>{copy.marketFilterDigital}</span>
                <span aria-hidden="true">·</span>
                <span>{copy.marketFilterServices}</span>
              </div>
            </div>

            <div className="divide-y divide-[#F1F5F9]">
              {copy.marketSampleItems.map((item, index) => (
                <div
                  key={index}
                  className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-[#1D4ED8] mb-0.5">
                      {item.category}
                    </div>
                    <div className="text-sm font-semibold text-[#0F172A] truncate">
                      {item.title}
                    </div>
                    <div className="text-xs text-[#64748B] truncate mt-0.5">
                      {item.meta}
                    </div>
                  </div>
                  <div className="text-xs font-medium text-[#334155] whitespace-nowrap shrink-0 tabular-nums">
                    {item.priceLabel}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'clips' && (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch">
            {/* Vertical 9:16 Illustrative Clip Frame */}
            <div className="sm:col-span-5 rounded-xl bg-[#0F172A] text-white p-4 flex flex-col justify-between min-h-[220px] relative overflow-hidden">
              <div className="flex items-center justify-between text-[11px] text-[#CBD5E1]">
                <span className="inline-flex items-center gap-1.5">
                  <Video className="w-3.5 h-3.5 text-[#60A5FA]" aria-hidden="true" />
                  <span>{copy.clipsBadge}</span>
                </span>
                <span className="tabular-nums font-mono text-[10px]">00:24</span>
              </div>

              {/* Clean architectural vector visual instead of blank box */}
              <div className="my-4 flex items-center justify-center">
                <div className="w-full max-w-[148px] aspect-[4/3] rounded-lg border border-white/15 bg-white/5 p-3 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="w-6 h-1.5 rounded-full bg-[#60A5FA]" />
                    <span className="w-3 h-3 rounded-full bg-white/20 flex items-center justify-center">
                      <Play className="w-2 h-2 text-white fill-white" aria-hidden="true" />
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <div className="h-2 w-4/5 rounded bg-white/25" />
                    <div className="h-2 w-3/5 rounded bg-white/15" />
                  </div>
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-white truncate">
                  {copy.clipsSampleTitle}
                </div>
                <div className="mt-2 h-1 w-full rounded-full bg-white/15 overflow-hidden">
                  <div className="h-full w-2/3 bg-[#3B82F6] rounded-full" />
                </div>
              </div>
            </div>

            {/* Linked Listing Context */}
            <div className="sm:col-span-7 flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
              <div>
                <div className="text-xs font-medium text-[#1D4ED8] mb-1">
                  {copy.clipsHeading}
                </div>
                <h4 className="text-base font-semibold text-[#0F172A] leading-snug">
                  {copy.clipsSampleTitle}
                </h4>
                <p className="text-xs text-[#64748B] mt-1.5 leading-relaxed">
                  {copy.clipsSampleMeta}
                </p>
              </div>

              <div className="mt-5 pt-3 border-t border-[#E2E8F0]">
                <div className="text-xs font-medium text-[#334155]">
                  {copy.clipsLinkedLabel}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'chat' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F1F5F9]">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
                <MessageSquare className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
                <span>{copy.chatHeading}</span>
              </div>
              <span className="text-xs text-[#64748B]">{copy.chatMeta}</span>
            </div>

            <div className="space-y-3">
              {copy.chatMessages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`p-3.5 rounded-xl border ${
                    msg.sender === 'buyer'
                      ? 'bg-[#F8FAFC] border-[#E2E8F0]'
                      : 'bg-[#EFF6FF] border-[#DBEAFE]'
                  }`}
                >
                  <div className="text-[11px] font-medium text-[#475569] mb-1">
                    {msg.label}
                  </div>
                  <p className="text-sm text-[#0F172A] leading-relaxed">
                    {msg.text}
                  </p>
                </div>
              ))}
            </div>

            <div className="text-xs text-[#64748B] pt-1">
              {copy.chatNotice}
            </div>
          </div>
        )}

        {/* Footer Caption + Action */}
        <div className="mt-5 pt-3.5 border-t border-[#F1F5F9] flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-[#64748B] leading-snug">
            {copy.caption}
          </p>
          <button
            type="button"
            onClick={handlePrimaryPreviewAction}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] hover:text-[#1E40AF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>{actionText}</span>
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
