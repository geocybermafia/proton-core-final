import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Menu,
  MessageSquare,
  Play,
  ShoppingBag,
  Sparkles,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { translations } from '../translations';
import { LegalView } from './LegalView';
import { LANDING_CONTENT } from './landing/landingContent';
import { LandingProductPreview, PreviewTab } from './landing/LandingProductPreview';
import { trackCtaClick } from '../utils/analytics';

interface LandingPageProps {
  onGetStarted: () => void;
  onLogin: () => void;
  onExploreMarket?: () => void;
  onExploreClips?: () => void;
  onOpenCookieSettings?: () => void;
  language: 'en' | 'ka';
  onLanguageChange: (lang: 'en' | 'ka') => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onGetStarted,
  onLogin,
  onExploreMarket,
  onExploreClips,
  onOpenCookieSettings,
  language,
  onLanguageChange,
}) => {
  const currentLang = language === 'ka' ? 'ka' : 'en';
  const copy = LANDING_CONTENT[currentLang];
  const legalTranslations = translations[currentLang];

  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [heroPreviewTab, setHeroPreviewTab] = useState<PreviewTab>('market');
  const [platformTab, setPlatformTab] = useState<PreviewTab>('market');
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [legalModalType, setLegalModalType] = useState<'privacy' | 'terms' | null>(null);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 12);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (!legalModalType && !mobileMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLegalModalType(null);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [legalModalType, mobileMenuOpen]);

  const triggerSignUpCta = (ctaLocation: string, ctaName: string) => {
    trackCtaClick({
      target: 'signup',
      ctaName,
      ctaLocation,
      destination: 'auth_signup',
    });
    onGetStarted();
  };

  const triggerLoginCta = (ctaLocation: string, ctaName: string) => {
    trackCtaClick({
      target: 'login',
      ctaName,
      ctaLocation,
      destination: 'auth_login',
    });
    onLogin();
  };

  const triggerMarketCta = (ctaLocation: string, ctaName: string) => {
    if (!onExploreMarket) return;
    trackCtaClick({
      target: 'market',
      ctaName,
      ctaLocation,
      destination: '/market-hub',
    });
    onExploreMarket();
  };

  const triggerClipsCta = (ctaLocation: string, ctaName: string) => {
    if (!onExploreClips) return;
    trackCtaClick({
      target: 'clips',
      ctaName,
      ctaLocation,
      destination: '/clips',
    });
    onExploreClips();
  };

  const handleAction = (
    target?: 'market' | 'clips' | 'signup',
    ctaLocation: string = 'landing_section',
    ctaName: string = 'section_cta'
  ) => {
    if (target === 'market' && onExploreMarket) {
      triggerMarketCta(ctaLocation, ctaName);
      return;
    }
    if (target === 'clips' && onExploreClips) {
      triggerClipsCta(ctaLocation, ctaName);
      return;
    }
    triggerSignUpCta(ctaLocation, ctaName);
  };

  const scrollToSection = (sectionId: string) => {
    setMobileMenuOpen(false);
    const element = document.getElementById(sectionId);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const activeSurface =
    copy.exploreSection.surfaces.find((surface) => surface.id === platformTab) ||
    copy.exploreSection.surfaces[0];

  const navAnchorItems = [
    { id: 'explore-platform', label: copy.nav.explore },
    { id: 'capabilities', label: copy.nav.capabilities },
    { id: 'how-it-works', label: copy.nav.howItWorks },
    { id: 'faq', label: copy.nav.faq },
  ];

  return (
    <div
      id="landing-container"
      className="min-h-screen bg-[#FAFAFA] text-[#0F172A] font-['DM_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] antialiased overflow-x-hidden selection:bg-[#1D4ED8] selection:text-white"
    >
      {/* SECTION A: NAVIGATION */}
      <header
        id="landing-navbar"
        className={`fixed top-0 inset-x-0 z-[100] transition-colors duration-200 border-b ${
          scrolled
            ? 'bg-white/95 backdrop-blur-md border-[#E2E8F0] shadow-[0_1px_12px_rgba(15,23,42,0.04)]'
            : 'bg-[#FAFAFA]/90 backdrop-blur-sm border-[#E2E8F0]/70'
        }`}
      >
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3 sm:gap-6">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#hero-section"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-2.5 min-w-0 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] rounded-lg"
          >
            <span className="w-8 h-8 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4 fill-current" aria-hidden="true" />
            </span>
            <span className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-sm sm:text-base font-bold tracking-tight text-[#0F172A] whitespace-nowrap">
              PROTON <span className="hidden sm:inline font-semibold text-[#475569]">Digital Hub</span>
            </span>
          </a>

          {/* Zone 2: Clean Desktop Navigation Links */}
          <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-7">
            {navAnchorItems.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection(item.id);
                }}
                className="text-sm font-medium text-[#475569] hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
              >
                {item.label}
              </a>
            ))}
          </nav>

          {/* Zone 3: Language Switcher + Sign In + Join Free + Mobile Menu Toggle */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div
              id="lang-switcher-row"
              className="inline-flex items-center rounded-lg p-0.5 bg-[#F1F5F9] border border-[#E2E8F0]"
              role="group"
              aria-label="Language switcher"
            >
              <button
                id="btn-lang-en"
                type="button"
                onClick={() => onLanguageChange('en')}
                className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer min-w-[30px] h-7 flex items-center justify-center whitespace-nowrap ${
                  currentLang === 'en'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                EN
              </button>
              <button
                id="btn-lang-ka"
                type="button"
                onClick={() => onLanguageChange('ka')}
                className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer min-w-[30px] h-7 flex items-center justify-center whitespace-nowrap ${
                  currentLang === 'ka'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                KA
              </button>
            </div>

            <button
              id="nav-login-btn"
              type="button"
              onClick={() => triggerLoginCta('navbar', copy.nav.signIn)}
              className="hidden sm:inline-flex items-center px-3 py-2 text-sm font-medium text-[#334155] hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copy.nav.signIn}
            </button>

            <button
              id="nav-start-btn"
              type="button"
              onClick={() => triggerSignUpCta('navbar', copy.nav.joinFree)}
              className="inline-flex items-center justify-center px-3 sm:px-4 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
            >
              <span className="sm:hidden">
                {currentLang === 'ka' ? 'დაწყება' : copy.nav.joinFree}
              </span>
              <span className="hidden sm:inline">{copy.nav.joinFree}</span>
            </button>

            <button
              id="nav-menu-toggle"
              type="button"
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? copy.nav.menuClose : copy.nav.menuOpen}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC] transition-colors cursor-pointer shrink-0"
            >
              {mobileMenuOpen ? (
                <X className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Menu className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Compact Mobile Menu Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-[#E2E8F0] bg-white px-4 py-4 space-y-3 shadow-md">
            <div className="grid grid-cols-2 gap-2">
              {navAnchorItems.map((item) => (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection(item.id);
                  }}
                  className="px-3 py-2.5 rounded-lg text-sm font-medium text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A] transition-colors"
                >
                  {item.label}
                </a>
              ))}
            </div>

            <div className="pt-3 border-t border-[#F1F5F9] flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  triggerLoginCta('mobile_menu', copy.nav.signIn);
                }}
                className="flex-1 px-4 py-2.5 rounded-lg border border-[#CBD5E1] bg-white text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] transition-colors cursor-pointer"
              >
                {copy.nav.signIn}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  triggerSignUpCta('mobile_menu', copy.nav.joinFree);
                }}
                className="flex-1 px-4 py-2.5 rounded-lg bg-[#1D4ED8] text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors cursor-pointer"
              >
                {copy.nav.joinFree}
              </button>
            </div>
          </div>
        )}
      </header>

      <main>
        {/* SECTION B: HERO */}
        <section
          id="hero-section"
          className="pt-24 pb-16 sm:pt-32 sm:pb-24 lg:pt-36 lg:pb-28 border-b border-[#E2E8F0]"
        >
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              <div className="lg:col-span-6 space-y-6">
                <p className="text-xs sm:text-sm font-semibold text-[#1D4ED8] tracking-tight">
                  {copy.hero.eyebrow}
                </p>

                <h1
                  className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-[clamp(2rem,4.3vw,3.6rem)] font-extrabold tracking-[-0.03em] leading-[1.08] text-[#0F172A]"
                  style={{ textWrap: 'balance' }}
                >
                  {copy.hero.title}
                </h1>

                <p className="text-base sm:text-lg text-[#475569] leading-[1.6] max-w-[54ch]">
                  {copy.hero.subtitle}
                </p>

                <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 pt-1">
                  <button
                    id="hero-cta-btn"
                    type="button"
                    onClick={() => triggerSignUpCta('hero', copy.hero.primaryCta)}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-semibold transition-colors cursor-pointer shadow-sm whitespace-nowrap"
                  >
                    <span>{copy.hero.primaryCta}</span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </button>

                  {onExploreMarket && (
                    <button
                      id="hero-market-cta-btn"
                      type="button"
                      onClick={() => triggerMarketCta('hero', copy.hero.secondaryCta)}
                      className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-white hover:bg-[#F1F5F9] text-[#0F172A] border border-[#CBD5E1] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ShoppingBag className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
                      <span>{copy.hero.secondaryCta}</span>
                    </button>
                  )}

                  {onExploreClips && (
                    <button
                      id="hero-clips-cta-btn"
                      type="button"
                      onClick={() => triggerClipsCta('hero', copy.hero.tertiaryCta)}
                      className="inline-flex items-center justify-center sm:justify-start gap-1.5 px-3 py-2.5 text-sm font-semibold text-[#1D4ED8] hover:text-[#1E40AF] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Video className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{copy.hero.tertiaryCta}</span>
                    </button>
                  )}
                </div>

                <p className="text-xs sm:text-[13px] text-[#64748B] leading-relaxed max-w-xl pt-1">
                  {copy.hero.note}
                </p>
              </div>

              <div className="lg:col-span-6">
                <LandingProductPreview
                  copy={copy.preview}
                  activeTab={heroPreviewTab}
                  onTabChange={setHeroPreviewTab}
                  onExploreMarket={
                    onExploreMarket
                      ? () => triggerMarketCta('hero_preview', copy.preview.marketAction)
                      : undefined
                  }
                  onExploreClips={
                    onExploreClips
                      ? () => triggerClipsCta('hero_preview', copy.preview.clipsAction)
                      : undefined
                  }
                  onSignUp={() => triggerSignUpCta('hero_preview', copy.preview.chatAction)}
                  variant="hero"
                />
              </div>
            </div>
          </div>
        </section>

        {/* SECTION C: WHAT YOU CAN DO WITH PROTON */}
        <section id="capabilities" className="py-16 sm:py-24 bg-white border-b border-[#E2E8F0]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12 sm:mb-14 space-y-3">
              <p className="text-xs sm:text-sm font-semibold text-[#1D4ED8]">
                {copy.capabilitiesSection.eyebrow}
              </p>
              <h2
                className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-2xl sm:text-4xl font-bold tracking-[-0.025em] leading-[1.15] text-[#0F172A]"
                style={{ textWrap: 'balance' }}
              >
                {copy.capabilitiesSection.title}
              </h2>
              <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
                {copy.capabilitiesSection.subtitle}
              </p>
            </div>

            {/* Varied Asymmetric Editorial Composition */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
              {/* 01. Digital Products & Assets — Wide Lead Panel */}
              {(() => {
                const item = copy.capabilitiesSection.items[0];
                return (
                  <div className="md:col-span-7 rounded-2xl border border-[#E2E8F0] bg-[#FAFAFA] p-6 sm:p-8 flex flex-col justify-between">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between gap-4">
                        <span className="font-mono text-xs font-semibold text-[#1D4ED8] tabular-nums">
                          {item.index}
                        </span>
                        <span className="text-xs text-[#64748B]">{item.subtitle}</span>
                      </div>

                      <h3 className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-xl sm:text-2xl font-bold text-[#0F172A] tracking-tight">
                        {item.title}
                      </h3>

                      <p className="text-sm sm:text-base text-[#475569] leading-relaxed max-w-xl">
                        {item.description}
                      </p>

                      {/* Clean structural inline strip showing real digital categories */}
                      <div className="pt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B]">
                        <span>UI Kits</span>
                        <span aria-hidden="true">·</span>
                        <span>Code Templates</span>
                        <span aria-hidden="true">·</span>
                        <span>Creative Packs</span>
                        <span aria-hidden="true">·</span>
                        <span>Documentation</span>
                      </div>
                    </div>

                    {item.actionLabel && (
                      <div className="mt-6 pt-5 border-t border-[#E2E8F0]">
                        <button
                          type="button"
                          onClick={() => handleAction(item.actionTarget, 'capabilities_card_01', item.actionLabel)}
                          className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D4ED8] hover:text-[#1E40AF] transition-colors cursor-pointer"
                        >
                          <span>{item.actionLabel}</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 02. Services & Freelance — Structured Slate Panel */}
              {(() => {
                const item = copy.capabilitiesSection.items[1];
                return (
                  <div className="md:col-span-5 rounded-2xl border border-[#E2E8F0] bg-[#F3F5F8] p-6 sm:p-8 flex flex-col justify-between">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between gap-4">
                        <span className="font-mono text-xs font-semibold text-[#1D4ED8] tabular-nums">
                          {item.index}
                        </span>
                        <span className="text-xs text-[#64748B]">{item.subtitle}</span>
                      </div>

                      <h3 className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-xl sm:text-2xl font-bold text-[#0F172A] tracking-tight">
                        {item.title}
                      </h3>

                      <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
                        {item.description}
                      </p>
                    </div>

                    {item.actionLabel && (
                      <div className="mt-6 pt-5 border-t border-[#DCE3EE]">
                        <button
                          type="button"
                          onClick={() => handleAction(item.actionTarget, 'capabilities_card_02', item.actionLabel)}
                          className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D4ED8] hover:text-[#1E40AF] transition-colors cursor-pointer"
                        >
                          <span>{item.actionLabel}</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 03. Projects & Collaboration */}
              {(() => {
                const item = copy.capabilitiesSection.items[2];
                return (
                  <div className="md:col-span-4 rounded-2xl border border-[#E2E8F0] bg-white p-6 sm:p-7 flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-mono text-xs font-semibold text-[#1D4ED8] tabular-nums">
                          {item.index}
                        </span>
                        <Sparkles className="w-4 h-4 text-[#64748B]" aria-hidden="true" />
                      </div>
                      <h3 className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-lg sm:text-xl font-bold text-[#0F172A] tracking-tight">
                        {item.title}
                      </h3>
                      <p className="text-xs font-medium text-[#64748B]">{item.subtitle}</p>
                      <p className="text-sm text-[#475569] leading-relaxed pt-1">
                        {item.description}
                      </p>
                    </div>
                    {item.actionLabel && (
                      <div className="mt-6 pt-4 border-t border-[#F1F5F9]">
                        <button
                          type="button"
                          onClick={() => handleAction(item.actionTarget, 'capabilities_card_03', item.actionLabel)}
                          className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D4ED8] hover:text-[#1E40AF] transition-colors cursor-pointer"
                        >
                          <span>{item.actionLabel}</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 04. Physical Goods & Rentals */}
              {(() => {
                const item = copy.capabilitiesSection.items[3];
                return (
                  <div className="md:col-span-4 rounded-2xl border border-[#E2E8F0] bg-white p-6 sm:p-7 flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-mono text-xs font-semibold text-[#1D4ED8] tabular-nums">
                          {item.index}
                        </span>
                        <ShoppingBag className="w-4 h-4 text-[#64748B]" aria-hidden="true" />
                      </div>
                      <h3 className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-lg sm:text-xl font-bold text-[#0F172A] tracking-tight">
                        {item.title}
                      </h3>
                      <p className="text-xs font-medium text-[#64748B]">{item.subtitle}</p>
                      <p className="text-sm text-[#475569] leading-relaxed pt-1">
                        {item.description}
                      </p>
                    </div>
                    {item.actionLabel && (
                      <div className="mt-6 pt-4 border-t border-[#F1F5F9]">
                        <button
                          type="button"
                          onClick={() => handleAction(item.actionTarget, 'capabilities_card_04', item.actionLabel)}
                          className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D4ED8] hover:text-[#1E40AF] transition-colors cursor-pointer"
                        >
                          <span>{item.actionLabel}</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 05. Short Video Clips — Clean Architectural Accent Panel */}
              {(() => {
                const item = copy.capabilitiesSection.items[4];
                return (
                  <div className="md:col-span-4 rounded-2xl border border-[#1E293B] bg-[#0F172A] text-white p-6 sm:p-7 flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-mono text-xs font-semibold text-[#93C5FD] tabular-nums">
                          {item.index}
                        </span>
                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-white/10 text-[#93C5FD]">
                          <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        </span>
                      </div>
                      <h3 className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-lg sm:text-xl font-bold text-white tracking-tight">
                        {item.title}
                      </h3>
                      <p className="text-xs font-medium text-[#94A3B8]">{item.subtitle}</p>
                      <p className="text-sm text-[#CBD5E1] leading-relaxed pt-1">
                        {item.description}
                      </p>
                    </div>
                    {item.actionLabel && (
                      <div className="mt-6 pt-4 border-t border-white/15">
                        <button
                          type="button"
                          onClick={() => handleAction(item.actionTarget, 'capabilities_card_05', item.actionLabel)}
                          className="inline-flex items-center gap-2 text-sm font-semibold text-[#93C5FD] hover:text-white transition-colors cursor-pointer"
                        >
                          <span>{item.actionLabel}</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 06. Direct Communication — Full-Width Cobalt-Wash Horizontal Band */}
              {(() => {
                const item = copy.capabilitiesSection.items[5];
                return (
                  <div className="md:col-span-12 rounded-2xl border border-[#DBEAFE] bg-[#EFF6FF] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
                    <div className="space-y-2 max-w-2xl">
                      <div className="flex items-center gap-3 text-xs">
                        <span className="font-mono font-semibold text-[#1D4ED8] tabular-nums">
                          {item.index}
                        </span>
                        <span className="text-[#94A3B8]" aria-hidden="true">·</span>
                        <span className="font-medium text-[#1E40AF]">{item.subtitle}</span>
                      </div>
                      <h3 className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-xl sm:text-2xl font-bold text-[#0F172A] tracking-tight">
                        {item.title}
                      </h3>
                      <p className="text-sm sm:text-base text-[#334155] leading-relaxed">
                        {item.description}
                      </p>
                    </div>

                    {item.actionLabel && (
                      <div className="shrink-0">
                        <button
                          type="button"
                          onClick={() => handleAction(item.actionTarget, 'capabilities_card_06', item.actionLabel)}
                          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-[#F8FAFC] text-[#1D4ED8] border border-[#BFDBFE] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <MessageSquare className="w-4 h-4" aria-hidden="true" />
                          <span>{item.actionLabel}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </section>

        {/* SECTION D: BUILT FOR DIFFERENT PEOPLE */}
        <section className="py-16 sm:py-24 bg-[#FAFAFA] border-b border-[#E2E8F0]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12 space-y-3">
              <p className="text-xs sm:text-sm font-semibold text-[#1D4ED8]">
                {copy.audiencesSection.eyebrow}
              </p>
              <h2
                className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-2xl sm:text-4xl font-bold tracking-[-0.025em] leading-[1.15] text-[#0F172A]"
                style={{ textWrap: 'balance' }}
              >
                {copy.audiencesSection.title}
              </h2>
              <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
                {copy.audiencesSection.subtitle}
              </p>
            </div>

            <div className="rounded-2xl border border-[#E2E8F0] bg-white grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E8F0]">
              {copy.audiencesSection.columns.map((col, idx) => (
                <div key={idx} className="p-6 sm:p-8 flex flex-col justify-between">
                  <div>
                    <h3 className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-lg sm:text-xl font-bold text-[#0F172A] tracking-tight">
                      {col.role}
                    </h3>
                    <p className="text-sm text-[#475569] mt-2 leading-relaxed">
                      {col.summary}
                    </p>

                    <ul className="mt-6 space-y-3">
                      {col.bullets.map((bullet, bIdx) => (
                        <li key={bIdx} className="flex items-start gap-2.5 text-sm text-[#334155]">
                          <Check className="w-4 h-4 text-[#1D4ED8] mt-0.5 shrink-0" aria-hidden="true" />
                          <span className="leading-snug">{bullet}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-8 pt-5 border-t border-[#F1F5F9]">
                    <button
                      type="button"
                      onClick={() => handleAction(col.actionTarget, 'audiences', col.actionLabel)}
                      className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D4ED8] hover:text-[#1E40AF] transition-colors cursor-pointer"
                    >
                      <span>{col.actionLabel}</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION E: EXPLORE THE PLATFORM */}
        <section id="explore-platform" className="py-16 sm:py-24 bg-white border-b border-[#E2E8F0]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-10 sm:mb-12 space-y-3">
              <p className="text-xs sm:text-sm font-semibold text-[#1D4ED8]">
                {copy.exploreSection.eyebrow}
              </p>
              <h2
                className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-2xl sm:text-4xl font-bold tracking-[-0.025em] leading-[1.15] text-[#0F172A]"
                style={{ textWrap: 'balance' }}
              >
                {copy.exploreSection.title}
              </h2>
              <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
                {copy.exploreSection.subtitle}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
              {/* Surface Selector & Details */}
              <div className="lg:col-span-5 space-y-5">
                <div className="divide-y divide-[#E2E8F0] border-y border-[#E2E8F0]">
                  {copy.exploreSection.surfaces.map((surface) => {
                    const isSelected = platformTab === surface.id;
                    return (
                      <button
                        key={surface.id}
                        type="button"
                        onClick={() => setPlatformTab(surface.id)}
                        className={`w-full text-left py-4 px-3 transition-colors cursor-pointer flex items-center justify-between gap-4 ${
                          isSelected ? 'bg-[#F8FAFC]' : 'hover:bg-[#FAFAFA]'
                        }`}
                      >
                        <div>
                          <div
                            className={`text-base font-semibold ${
                              isSelected ? 'text-[#1D4ED8]' : 'text-[#0F172A]'
                            }`}
                          >
                            {surface.title}
                          </div>
                          {isSelected && (
                            <p className="text-sm text-[#475569] mt-1.5 leading-relaxed">
                              {surface.description}
                            </p>
                          )}
                        </div>
                        <ArrowRight
                          className={`w-4 h-4 shrink-0 transition-transform ${
                            isSelected ? 'text-[#1D4ED8] translate-x-0.5' : 'text-[#94A3B8]'
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2.5 px-1">
                  {activeSurface.highlights.map((highlight, idx) => (
                    <div key={idx} className="flex items-start gap-2.5 text-sm text-[#334155]">
                      <Check className="w-4 h-4 text-[#1D4ED8] mt-0.5 shrink-0" aria-hidden="true" />
                      <span>{highlight}</span>
                    </div>
                  ))}
                </div>

                <div className="pt-2 px-1">
                  <button
                    type="button"
                    onClick={() => handleAction(activeSurface.actionTarget, 'explore_section', activeSurface.actionLabel)}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <span>{activeSurface.actionLabel}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Synchronized Interactive Preview */}
              <div className="lg:col-span-7">
                <LandingProductPreview
                  copy={copy.preview}
                  activeTab={platformTab}
                  onTabChange={setPlatformTab}
                  onExploreMarket={
                    onExploreMarket
                      ? () => triggerMarketCta('explore_preview', copy.preview.marketAction)
                      : undefined
                  }
                  onExploreClips={
                    onExploreClips
                      ? () => triggerClipsCta('explore_preview', copy.preview.clipsAction)
                      : undefined
                  }
                  onSignUp={() => triggerSignUpCta('explore_preview', copy.preview.chatAction)}
                  variant="platform"
                />
              </div>
            </div>
          </div>
        </section>

        {/* SECTION F: HOW IT WORKS */}
        <section id="how-it-works" className="py-16 sm:py-24 bg-[#FAFAFA] border-b border-[#E2E8F0]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12 sm:mb-14 space-y-3">
              <p className="text-xs sm:text-sm font-semibold text-[#1D4ED8]">
                {copy.howItWorksSection.eyebrow}
              </p>
              <h2
                className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-2xl sm:text-4xl font-bold tracking-[-0.025em] leading-[1.15] text-[#0F172A]"
                style={{ textWrap: 'balance' }}
              >
                {copy.howItWorksSection.title}
              </h2>
              <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
                {copy.howItWorksSection.subtitle}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
              {copy.howItWorksSection.steps.map((step) => (
                <div key={step.number} className="border-t-2 border-[#E2E8F0] pt-5 space-y-3">
                  <div className="font-mono text-xs font-semibold text-[#1D4ED8] tabular-nums">
                    {step.number}
                  </div>
                  <h3 className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-lg font-bold text-[#0F172A] tracking-tight">
                    {step.title}
                  </h3>
                  <p className="text-sm text-[#475569] leading-relaxed">
                    {step.description}
                  </p>
                </div>
              ))}
            </div>

            {/* Quiet, Transparent P2P / No-Escrow Notice */}
            <div className="mt-12 rounded-xl border border-[#E2E8F0] bg-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6">
              <div className="text-xs font-semibold text-[#0F172A] whitespace-nowrap shrink-0">
                {copy.howItWorksSection.disclosureTitle}
              </div>
              <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                {copy.howItWorksSection.disclosureText}
              </p>
            </div>
          </div>
        </section>

        {/* SECTION G: FAQ */}
        <section id="faq" className="py-16 sm:py-24 bg-white border-b border-[#E2E8F0]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12">
              <div className="lg:col-span-4 space-y-3">
                <p className="text-xs sm:text-sm font-semibold text-[#1D4ED8]">
                  {copy.faqSection.eyebrow}
                </p>
                <h2
                  className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-2xl sm:text-3xl font-bold tracking-[-0.025em] leading-[1.15] text-[#0F172A]"
                  style={{ textWrap: 'balance' }}
                >
                  {copy.faqSection.title}
                </h2>
                <p className="text-sm text-[#475569] leading-relaxed">
                  {copy.faqSection.subtitle}
                </p>
              </div>

              <div className="lg:col-span-8">
                <div className="divide-y divide-[#E2E8F0] border-y border-[#E2E8F0]">
                  {copy.faqSection.items.map((item, idx) => {
                    const isOpen = openFaqIndex === idx;
                    return (
                      <div key={idx}>
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                          className="w-full py-5 text-left flex items-center justify-between gap-4 cursor-pointer hover:text-[#1D4ED8] transition-colors"
                        >
                          <span className="text-base font-semibold text-[#0F172A] leading-snug">
                            {item.question}
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-[#64748B] shrink-0 transition-transform duration-200 ${
                              isOpen ? 'rotate-180 text-[#1D4ED8]' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>

                        {isOpen && (
                          <div className="pb-5 pr-8">
                            <p className="text-sm sm:text-[15px] text-[#475569] leading-relaxed">
                              {item.answer}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION H: FINAL CTA */}
        <section id="bottom-cta-banner" className="py-16 sm:py-24 bg-[#FAFAFA]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="rounded-2xl border border-[#DBEAFE] bg-[#EFF6FF] px-6 py-12 sm:px-12 sm:py-16 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
              <div className="space-y-3 max-w-2xl">
                <p className="text-xs sm:text-sm font-semibold text-[#1D4ED8]">
                  {copy.finalCta.eyebrow}
                </p>
                <h2
                  className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-2xl sm:text-4xl font-bold tracking-[-0.025em] leading-[1.12] text-[#0F172A]"
                  style={{ textWrap: 'balance' }}
                >
                  {copy.finalCta.title}
                </h2>
                <p className="text-sm sm:text-base text-[#334155] leading-relaxed">
                  {copy.finalCta.subtitle}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
                <button
                  id="bottom-cta-btn"
                  type="button"
                  onClick={() => triggerSignUpCta('final_cta', copy.finalCta.primaryCta)}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-semibold transition-colors cursor-pointer shadow-sm whitespace-nowrap"
                >
                  <span>{copy.finalCta.primaryCta}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>

                {onExploreMarket && (
                  <button
                    id="bottom-market-cta-btn"
                    type="button"
                    onClick={() => triggerMarketCta('final_cta', copy.finalCta.secondaryCta)}
                    className="inline-flex items-center justify-center px-5 py-3.5 rounded-xl bg-white hover:bg-[#F8FAFC] text-[#0F172A] border border-[#BFDBFE] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {copy.finalCta.secondaryCta}
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* SECTION I: MINIMALIST FOOTER */}
      <footer id="landing-footer" className="bg-white border-t border-[#E2E8F0] py-10 sm:py-12">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6 pb-8 border-b border-[#F1F5F9]">
            <div className="space-y-1.5 max-w-sm">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-md bg-[#1D4ED8] text-white flex items-center justify-center shrink-0">
                  <Zap className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                </span>
                <span className="font-['Plus_Jakarta_Sans','Noto_Sans_Georgian',ui-sans-serif,system-ui,sans-serif] text-sm font-bold text-[#0F172A]">
                  {copy.footer.brand}
                </span>
              </div>
              <p className="text-xs text-[#64748B] leading-relaxed">
                {copy.footer.tagline}
              </p>
            </div>

            <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-6 gap-y-2.5 text-sm text-[#475569]">
              <a
                href="#explore-platform"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('explore-platform');
                }}
                className="hover:text-[#0F172A] transition-colors whitespace-nowrap"
              >
                {copy.footer.explore}
              </a>

              {onExploreMarket && (
                <button
                  type="button"
                  onClick={() => triggerMarketCta('footer', copy.footer.marketHub)}
                  className="hover:text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copy.footer.marketHub}
                </button>
              )}

              {onExploreClips && (
                <button
                  type="button"
                  onClick={() => triggerClipsCta('footer', copy.footer.clips)}
                  className="hover:text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copy.footer.clips}
                </button>
              )}

              <button
                type="button"
                onClick={() => triggerLoginCta('footer', copy.footer.signIn)}
                className="hover:text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap"
              >
                {copy.footer.signIn}
              </button>

              <button
                type="button"
                onClick={() => triggerSignUpCta('footer', copy.footer.joinFree)}
                className="font-medium text-[#1D4ED8] hover:text-[#1E40AF] transition-colors cursor-pointer whitespace-nowrap"
              >
                {copy.footer.joinFree}
              </button>

              <button
                type="button"
                onClick={() => setLegalModalType('privacy')}
                className="hover:text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap"
              >
                {copy.footer.privacy}
              </button>

              <button
                type="button"
                onClick={() => setLegalModalType('terms')}
                className="hover:text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap"
              >
                {copy.footer.terms}
              </button>

              {onOpenCookieSettings && (
                <button
                  type="button"
                  id="footer-cookie-settings-btn"
                  onClick={onOpenCookieSettings}
                  className="hover:text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {currentLang === 'ka' ? 'Cookie პარამეტრები' : 'Cookie Preferences'}
                </button>
              )}
            </nav>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-[#64748B]">
            <p>{copy.footer.copyright}</p>
            <p>{currentLang === 'ka' ? 'პირდაპირი Peer-to-Peer პლატფორმა' : 'Direct Peer-to-Peer Platform'}</p>
          </div>
        </div>
      </footer>

      {/* EXISTING LEGAL VIEW MODAL (NO INVENTED ROUTES) */}
      {legalModalType && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={legalModalType === 'privacy' ? copy.footer.privacy : copy.footer.terms}
          className="fixed inset-0 z-[220] bg-[#0F172A]/60 backdrop-blur-xs overflow-y-auto p-4"
          onClick={() => setLegalModalType(null)}
        >
          <div
            className="max-w-4xl mx-auto my-8 rounded-2xl bg-[#FAFAFA] border border-[#E2E8F0] shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <LegalView
              type={legalModalType}
              language={currentLang}
              t={legalTranslations}
              currentTheme={{
                card: 'bg-white border-[#E2E8F0]',
                text: 'text-[#0F172A]',
                muted: 'text-[#475569]',
                accent: 'text-[#1D4ED8]',
              }}
              onBack={() => setLegalModalType(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
