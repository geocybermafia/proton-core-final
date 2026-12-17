import React, { useEffect, useState } from 'react';
import { ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import {
  ConsentPreferences,
  getStoredConsentPreferences,
  subscribeToConsentChange,
} from '../utils/consent';
import {
  denyOptionalCookiesConsent,
  grantAllCookiesConsent,
  grantAnalyticsCookiesConsent,
  updateCustomCookiesConsent,
} from '../utils/analytics';

interface CookieConsentBannerProps {
  language: 'en' | 'ka';
  onOpenPrivacyPolicy: () => void;
  forceOpen?: boolean;
  onCloseForceOpen?: () => void;
}

const BANNER_COPY = {
  en: {
    title: 'Cookie & Storage Preferences',
    summary:
      'PROTON uses strictly necessary browser storage for sign-in sessions, language preferences, and security. Optional analytics storage helps us measure page visits and sign-ups only if you allow it.',
    privacyLink: 'Privacy Policy',
    necessaryLabel: 'Necessary Storage',
    necessaryDesc:
      'Required for core navigation, authentication state, security, and saving your cookie choice. Always active.',
    necessaryBadge: 'Always Active',
    analyticsLabel: 'Analytics (GA4)',
    analyticsDesc:
      'Helps us understand route visits, CTA usage, and account registration conversions without storing emails or UIDs in analytics events.',
    advertisingLabel: 'Advertising & Ad Personalization',
    advertisingDesc:
      'Controls ad storage, ad user data, and ad personalization signals (currently off unless explicitly enabled).',
    rejectOptional: 'Reject Optional',
    acceptAnalytics: 'Accept Analytics',
    customize: 'Customize',
    acceptAll: 'Accept All',
    savePreferences: 'Save Preferences',
    backToSummary: 'Back',
    dismissLabel: 'Dismiss without consenting',
  },
  ka: {
    title: 'Cookie და მეხსიერების პარამეტრები',
    summary:
      'PROTON იყენებს აუცილებელ ბრაუზერის მეხსიერებას ავტორიზაციის, ენისა და უსაფრთხოებისთვის. არჩევითი ანალიტიკა ირთვება მხოლოდ თქვენი თანხმობის შემთხვევაში.',
    privacyLink: 'კონფიდენციალურობის პოლიტიკა',
    necessaryLabel: 'აუცილებელი მეხსიერება',
    necessaryDesc:
      'საჭიროა ნავიგაციისთვის, ავტორიზაციის სესიისთვის, უსაფრთხოებისთვის და თქვენი Cookie არჩევანის შესანახად. მუდმივად აქტიურია.',
    necessaryBadge: 'მუდმივად აქტიური',
    analyticsLabel: 'ანალიტიკა (GA4)',
    analyticsDesc:
      'გვეხმარება გვერდების ნახვების, CTA ღილაკებისა და რეგისტრაციის კონვერსიების გაზომვაში ელფოსტისა და UID-ის გაგზავნის გარეშე.',
    advertisingLabel: 'რეკლამა და პერსონალიზაცია',
    advertisingDesc:
      'მართავს სარეკლამო მეხსიერებისა და პერსონალიზაციის სიგნალებს (გამორთულია, სანამ თავად არ ჩართავთ).',
    rejectOptional: 'არჩევითის უარყოფა',
    acceptAnalytics: 'მხოლოდ ანალიტიკა',
    customize: 'მორგება',
    acceptAll: 'ყველას მიღება',
    savePreferences: 'არჩევანის შენახვა',
    backToSummary: 'უკან',
    dismissLabel: 'დახურვა თანხმობის გარეშე',
  },
} as const;

export const CookieConsentBanner: React.FC<CookieConsentBannerProps> = ({
  language,
  onOpenPrivacyPolicy,
  forceOpen = false,
  onCloseForceOpen,
}) => {
  const currentLang = language === 'ka' ? 'ka' : 'en';
  const copy = BANNER_COPY[currentLang];

  const [storedConsent, setStoredConsent] = useState<ConsentPreferences | null>(() =>
    typeof window === 'undefined' ? null : getStoredConsentPreferences()
  );
  const [dismissedForSession, setDismissedForSession] = useState(false);
  const [isCustomizing, setIsCustomizing] = useState(() => Boolean(forceOpen));
  const [analyticsEnabled, setAnalyticsEnabled] = useState<boolean>(
    () => Boolean(storedConsent?.analytics)
  );
  const [advertisingEnabled, setAdvertisingEnabled] = useState<boolean>(
    () => Boolean(storedConsent?.advertising)
  );

  useEffect(() => {
    const syncStored = (prefs: ConsentPreferences | null) => {
      setStoredConsent(prefs);
      if (prefs) {
        setAnalyticsEnabled(prefs.analytics);
        setAdvertisingEnabled(prefs.advertising);
      }
    };
    syncStored(getStoredConsentPreferences());
    return subscribeToConsentChange(syncStored);
  }, []);

  useEffect(() => {
    if (forceOpen) {
      setDismissedForSession(false);
      setIsCustomizing(true);
      const current = getStoredConsentPreferences();
      setAnalyticsEnabled(Boolean(current?.analytics));
      setAdvertisingEnabled(Boolean(current?.advertising));
    }
  }, [forceOpen]);

  const shouldShow = forceOpen || (storedConsent === null && !dismissedForSession);
  if (!shouldShow) {
    return null;
  }

  const finishAction = () => {
    setIsCustomizing(false);
    setDismissedForSession(false);
    onCloseForceOpen?.();
  };

  const handleAcceptAll = () => {
    grantAllCookiesConsent();
    finishAction();
  };

  const handleAcceptAnalyticsOnly = () => {
    grantAnalyticsCookiesConsent();
    finishAction();
  };

  const handleRejectOptional = () => {
    denyOptionalCookiesConsent();
    finishAction();
  };

  const handleSaveCustom = () => {
    updateCustomCookiesConsent({
      analytics: analyticsEnabled,
      advertising: advertisingEnabled,
    });
    finishAction();
  };

  const handleDismissWithoutConsent = () => {
    // Closing without saving never records consent; Consent Mode remains 'denied'
    setIsCustomizing(false);
    setDismissedForSession(true);
    onCloseForceOpen?.();
  };

  return (
    <aside
      id="cookie-consent-banner"
      role="dialog"
      aria-live="polite"
      aria-label={copy.title}
      className="fixed bottom-3 inset-x-3 sm:bottom-5 sm:left-auto sm:right-5 sm:max-w-[540px] z-[240] rounded-2xl border border-[#CBD5E1] bg-white text-[#0F172A] shadow-[0_20px_50px_-15px_rgba(15,23,42,0.22)] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#DBEAFE] text-[#1D4ED8] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          </span>
          <h2 className="text-sm sm:text-base font-bold tracking-tight text-[#0F172A]">
            {copy.title}
          </h2>
        </div>

        <button
          type="button"
          id="cookie-dismiss-btn"
          onClick={handleDismissWithoutConsent}
          aria-label={copy.dismissLabel}
          className="min-w-[36px] min-h-[36px] -mt-1 -mr-1 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <p className="mt-2.5 text-xs sm:text-[13px] text-[#475569] leading-relaxed">
        {copy.summary}{' '}
        <button
          type="button"
          id="cookie-privacy-link"
          onClick={onOpenPrivacyPolicy}
          className="font-semibold text-[#1D4ED8] hover:text-[#1E40AF] underline underline-offset-2 cursor-pointer"
        >
          {copy.privacyLink}
        </button>
      </p>

      {isCustomizing ? (
        <div className="mt-4 space-y-2.5" id="cookie-customize-panel">
          {/* Necessary Storage — Always active */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#0F172A]">
                {copy.necessaryLabel}
              </div>
              <p className="text-[11px] text-[#475569] mt-0.5 leading-snug">
                {copy.necessaryDesc}
              </p>
            </div>
            <span className="text-[11px] font-semibold text-[#1E40AF] bg-[#EFF6FF] border border-[#BFDBFE] px-2 py-1 rounded-md whitespace-nowrap shrink-0">
              {copy.necessaryBadge}
            </span>
          </div>

          {/* Analytics Storage Toggle */}
          <label className="rounded-xl border border-[#E2E8F0] bg-white p-3 flex items-start justify-between gap-3 cursor-pointer hover:border-[#CBD5E1] transition-colors">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#0F172A]">
                {copy.analyticsLabel}
              </div>
              <p className="text-[11px] text-[#475569] mt-0.5 leading-snug">
                {copy.analyticsDesc}
              </p>
            </div>
            <input
              id="cookie-toggle-analytics"
              type="checkbox"
              checked={analyticsEnabled}
              onChange={(e) => setAnalyticsEnabled(e.target.checked)}
              className="mt-0.5 h-5 w-5 rounded border-[#CBD5E1] text-[#1D4ED8] accent-[#1D4ED8] cursor-pointer shrink-0"
            />
          </label>

          {/* Advertising Toggle */}
          <label className="rounded-xl border border-[#E2E8F0] bg-white p-3 flex items-start justify-between gap-3 cursor-pointer hover:border-[#CBD5E1] transition-colors">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#0F172A]">
                {copy.advertisingLabel}
              </div>
              <p className="text-[11px] text-[#475569] mt-0.5 leading-snug">
                {copy.advertisingDesc}
              </p>
            </div>
            <input
              id="cookie-toggle-advertising"
              type="checkbox"
              checked={advertisingEnabled}
              onChange={(e) => setAdvertisingEnabled(e.target.checked)}
              className="mt-0.5 h-5 w-5 rounded border-[#CBD5E1] text-[#1D4ED8] accent-[#1D4ED8] cursor-pointer shrink-0"
            />
          </label>

          <div className="pt-2 grid grid-cols-2 sm:flex sm:flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              id="cookie-back-btn"
              onClick={() => setIsCustomizing(false)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#334155] transition-colors cursor-pointer"
            >
              {copy.backToSummary}
            </button>
            <button
              type="button"
              id="cookie-reject-custom-btn"
              onClick={handleRejectOptional}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
            >
              {copy.rejectOptional}
            </button>
            <button
              type="button"
              id="cookie-save-custom-btn"
              onClick={handleSaveCustom}
              className="col-span-2 min-h-[44px] px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              {copy.savePreferences}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            id="cookie-reject-btn"
            onClick={handleRejectOptional}
            className="min-h-[44px] px-3 py-2 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
          >
            {copy.rejectOptional}
          </button>

          <button
            type="button"
            id="cookie-customize-btn"
            onClick={() => setIsCustomizing(true)}
            className="min-h-[44px] px-3 py-2 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#334155] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{copy.customize}</span>
          </button>

          <button
            type="button"
            id="cookie-accept-analytics-btn"
            onClick={handleAcceptAnalyticsOnly}
            className="min-h-[44px] px-3 py-2 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-xs font-semibold text-[#1E40AF] transition-colors cursor-pointer"
          >
            {copy.acceptAnalytics}
          </button>

          <button
            type="button"
            id="cookie-accept-all-btn"
            onClick={handleAcceptAll}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-xs font-semibold text-white transition-colors cursor-pointer sm:ml-auto"
          >
            {copy.acceptAll}
          </button>
        </div>
      )}
    </aside>
  );
};
