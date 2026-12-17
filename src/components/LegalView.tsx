import React from 'react';
import { motion } from 'framer-motion';
import { Shield, FileText, ArrowLeft } from 'lucide-react';
import { cn } from '../lib/utils';

interface LegalViewProps {
  type: 'privacy' | 'terms';
  language: 'en' | 'ka';
  t: any;
  currentTheme: any;
  onBack: () => void;
}

export function LegalView({ type, language, t, currentTheme, onBack }: LegalViewProps) {
  const content = type === 'privacy' ? t.market.legal.privacy_content : t.market.legal.terms_content;
  const title = type === 'privacy' ? t.market.legal.privacy_policy : t.market.legal.terms_of_service;

  return (
    <div className="max-w-4xl mx-auto px-6 py-12 lg:py-24 animate-in fade-in slide-in-from-bottom-8 duration-700">
      <button 
        onClick={onBack}
        className={cn(
          "flex items-center gap-3 text-[10px] font-black uppercase tracking-[0.2em] mb-12 hover:translate-x-[-4px] transition-transform",
          currentTheme.accent
        )}
      >
        <ArrowLeft size={16} />
        {language === 'ka' ? 'უკან' : 'Back'}
      </button>

      <div className={cn("p-12 md:p-20 rounded-[48px] border", currentTheme.card)}>
        <div className="flex items-center gap-6 mb-12">
          <div className={cn("p-5 rounded-3xl bg-proton-bg border border-proton-border", currentTheme.accent)}>
            {type === 'privacy' ? <Shield size={32} /> : <FileText size={32} />}
          </div>
          <div>
            <h1 className={cn("text-3xl md:text-5xl font-black uppercase tracking-tighter", currentTheme.text)}>
              {title}
            </h1>
            <p className={cn("text-[10px] font-black uppercase tracking-[0.3em] opacity-70 mt-2", currentTheme.muted)}>
              {language === 'ka' ? 'ოფიციალური დოკუმენტაცია' : 'Official Documentation'}
            </p>
          </div>
        </div>

        <div className="space-y-8 leading-relaxed">
          <p className={cn("text-lg font-medium opacity-90 whitespace-pre-line", currentTheme.muted)}>
            {content}
          </p>
          <div className="pt-8 border-t border-proton-border">
            <h3 className={cn("font-black uppercase text-xs mb-4 tracking-widest", currentTheme.text)}>
              {language === 'ka' ? 'ბოლო განახლება' : 'Last Updated'}
            </h3>
            <p className={cn("text-xs font-bold", currentTheme.muted)}>
              {(() => {
                const now = new Date();
                if (language === 'ka') {
                  const kaMonths = [
                    'იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი',
                    'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'
                  ];
                  return `${now.getDate()} ${kaMonths[now.getMonth()]}, ${now.getFullYear()}`;
                }
                return now.toLocaleDateString('en-US', {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric'
                });
              })()}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
