import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Briefcase,
  Check,
  ExternalLink,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  Send,
  Share2,
  ShoppingBag,
  Star,
  UserX,
  X,
} from 'lucide-react';
import type {
  PortfolioItem,
  PublicProfile,
  PublicProfileContactKey,
  PublicProfileThemePreset,
} from '../../types';
import {
  AVAILABILITY_LABELS,
  PROFESSION_LABELS,
  evaluatePublicProfileCompleteness,
  extractPublicHandleFromPathname,
  getEnabledPublicContactLinks,
  resolveLocalizedPublicBio,
  sanitizePublicExternalUrl,
  validatePublicHandle,
} from '../../lib/publicProfile';
import {
  PublicProfileListingSummary,
  PublicProfileReviewStats,
  PublicProfileReviewSummary,
  PublicProfileServerLookupResult,
  computePublicProfileReviewStats,
  fetchPublicProfileByHandle,
  fetchPublicProfileListings,
  fetchPublicProfileReviewsWithStats,
  getPublicProfileListingCoverImage,
  getPublicProfileReviewText,
} from '../../services/publicProfileService';
import { applyPublicProfileSeoMetadataToDom, getClientCanonicalBaseUrl } from '../../lib/seo';
import { cn } from '../../lib/utils';

export interface PublicProfileViewProps {
  pathname: string;
  language: 'en' | 'ka';
  onLanguageChange?: (lang: 'en' | 'ka') => void;
  currentUid?: string | null;
  cameFromMarket?: boolean;
  onBackToMarket?: () => void;
  onNavigateHome: () => void;
  onOpenMarket: () => void;
  onOpenListing?: (listingId: string) => void;
  /** Optional in-memory profile for live editor preview (reuses renderer without fetching by handle or mutating document SEO). */
  previewProfile?: PublicProfile | null;
  onClosePreview?: () => void;
}

type ProfileLoadState = 'loading' | 'invalid' | 'not_found' | 'error' | 'ready';

const THEME_COVER_STYLES: Record<PublicProfileThemePreset, string> = {
  minimal: 'from-proton-accent/15 via-proton-card to-proton-bg',
  editorial: 'from-proton-secondary/20 via-proton-card to-proton-bg',
  'dark-studio': 'from-zinc-800/70 via-proton-card to-proton-bg',
  emerald: 'from-emerald-500/20 via-proton-card to-proton-bg',
};

const AVAILABILITY_DOT_STYLES = {
  available: 'bg-emerald-500',
  busy: 'bg-amber-500',
  unavailable: 'bg-proton-muted',
} as const;

function getContactIcon(key: PublicProfileContactKey) {
  switch (key) {
    case 'email':
      return Mail;
    case 'phone':
      return Phone;
    case 'whatsapp':
      return MessageCircle;
    case 'telegram':
      return Send;
    case 'website':
    case 'instagram':
    case 'linkedin':
    case 'facebook':
    case 'behance':
    case 'github':
    default:
      return Globe;
  }
}

function formatListingPrice(
  listing: PublicProfileListingSummary,
  isKa: boolean
): string {
  if (listing.priceUnspecified || (listing.isNegotiable && (!listing.price || listing.price <= 0))) {
    return isKa ? 'შეთანხმებით' : 'Negotiable';
  }
  if (typeof listing.price !== 'number' || !Number.isFinite(listing.price)) {
    return isKa ? 'შეთანხმებით' : 'Negotiable';
  }
  if (listing.price <= 0) {
    return isKa ? 'უფასო / შეთანხმებით' : 'Free / Negotiable';
  }
  const currency = (listing.currency || 'GEL').toUpperCase();
  const formatted = listing.price.toLocaleString(isKa ? 'ka-GE' : 'en-US', {
    maximumFractionDigits: 2,
  });
  if (currency === 'GEL') return `${formatted} ₾`;
  if (currency === 'USD') return `$${formatted}`;
  if (currency === 'EUR') return `€${formatted}`;
  return `${formatted} ${currency}`;
}

function formatReviewDate(value: any, isKa: boolean): string {
  if (!value) return '';
  let ms = 0;
  if (typeof value === 'number') ms = value;
  else if (typeof value?.toMillis === 'function') ms = value.toMillis();
  else if (typeof value?.seconds === 'number') ms = value.seconds * 1000;
  else {
    const parsed = Date.parse(String(value));
    if (!Number.isNaN(parsed)) ms = parsed;
  }
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleDateString(isKa ? 'ka-GE' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

function getListingCoverImage(listing: PublicProfileListingSummary): string {
  return getPublicProfileListingCoverImage(listing);
}

const MISSING_FIELD_LABELS = {
  headline: { ka: 'მოკლე სათაური', en: 'headline' },
  bio: { ka: 'ბიოგრაფია', en: 'bio' },
  contacts: { ka: 'საკონტაქტო ღილაკი', en: 'contact link' },
  skills: { ka: 'უნარები', en: 'skills' },
  portfolio: { ka: 'პორტფოლიო', en: 'portfolio' },
} as const;

export const PublicProfileView: React.FC<PublicProfileViewProps> = ({
  pathname,
  language,
  onLanguageChange,
  currentUid,
  cameFromMarket = false,
  onBackToMarket,
  onNavigateHome,
  onOpenMarket,
  onOpenListing,
  previewProfile = null,
  onClosePreview,
}) => {
  const isPreviewMode = Boolean(previewProfile);
  const isKa = language === 'ka';
  const rawHandle = useMemo(() => extractPublicHandleFromPathname(pathname), [pathname]);
  const validation = useMemo(
    () => (rawHandle ? validatePublicHandle(rawHandle) : null),
    [rawHandle]
  );

  const [loadState, setLoadState] = useState<ProfileLoadState>('loading');
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [serverExtras, setServerExtras] = useState<PublicProfileServerLookupResult['serverExtras']>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [listings, setListings] = useState<PublicProfileListingSummary[]>([]);
  const [listingsLoading, setListingsLoading] = useState(false);
  const [listingsError, setListingsError] = useState(false);

  const [reviews, setReviews] = useState<PublicProfileReviewSummary[]>([]);
  const [reviewStatsMeta, setReviewStatsMeta] = useState<PublicProfileReviewStats>({
    count: 0,
    average: 0,
    isTruncated: false,
  });
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsError, setReviewsError] = useState(false);

  const [bioLangOverride, setBioLangOverride] = useState<'ka' | 'en' | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  const [activePortfolioItem, setActivePortfolioItem] = useState<PortfolioItem | null>(null);
  const [shareState, setShareState] = useState<'idle' | 'copied' | 'error'>('idle');

  const isOwner = Boolean(profile && currentUid && currentUid === profile.uid);

  // Sync bio override when global language switches
  useEffect(() => {
    setBioLangOverride(null);
  }, [language, rawHandle]);

  // 1. Fetch public profile via server endpoint /api/public-profile/:handle (no direct usernames/{handle} read, no UID leak).
  //    Never reads users/{uid}. In previewMode, render the supplied draft directly.
  useEffect(() => {
    let active = true;
    setAvatarFailed(false);
    setCoverFailed(false);
    setActivePortfolioItem(null);

    if (previewProfile) {
      setServerExtras(null);
      setProfile(previewProfile);
      setLoadState('ready');
      return () => {
        active = false;
      };
    }

    if (!rawHandle || !validation || !validation.valid) {
      setServerExtras(null);
      setProfile(null);
      setLoadState('invalid');
      return () => {
        active = false;
      };
    }

    setLoadState('loading');
    setServerExtras(null);
    setProfile(null);

    fetchPublicProfileByHandle(validation.normalized, currentUid)
      .then((result) => {
        if (!active) return;
        if (!result) {
          setLoadState('not_found');
          return;
        }
        setServerExtras(result.serverExtras);
        setProfile(result.profile);
        setLoadState('ready');
      })
      .catch(() => {
        if (!active) return;
        setLoadState('error');
      });

    return () => {
      active = false;
    };
  }, [rawHandle, validation, reloadNonce, previewProfile, currentUid]);

  // 2. Fetch active listings & seller reviews independently once profile loads
  useEffect(() => {
    if (!profile) {
      setListings([]);
      setReviews([]);
      setReviewStatsMeta({ count: 0, average: 0, isTruncated: false });
      setListingsLoading(false);
      setReviewsLoading(false);
      setListingsError(false);
      setReviewsError(false);
      return;
    }

    if (!isPreviewMode && serverExtras) {
      setListings(profile.showListings !== false ? serverExtras.listings : []);
      setListingsError(profile.showListings !== false ? serverExtras.listingsError : false);
      setListingsLoading(false);
      setReviews(profile.showReviews !== false ? serverExtras.reviews : []);
      setReviewStatsMeta(
        profile.showReviews !== false
          ? serverExtras.reviewStats
          : { count: 0, average: 0, isTruncated: false }
      );
      setReviewsError(profile.showReviews !== false ? serverExtras.reviewsError : false);
      setReviewsLoading(false);
      return;
    }

    let active = true;

    if (profile.showListings !== false) {
      setListingsLoading(true);
      setListingsError(false);
      fetchPublicProfileListings(profile.uid, 24)
        .then((items) => {
          if (!active) return;
          setListings(items);
          setListingsLoading(false);
        })
        .catch(() => {
          if (!active) return;
          setListings([]);
          setListingsError(true);
          setListingsLoading(false);
        });
    } else {
      setListings([]);
      setListingsLoading(false);
      setListingsError(false);
    }

    if (profile.showReviews !== false) {
      setReviewsLoading(true);
      setReviewsError(false);
      fetchPublicProfileReviewsWithStats(profile.uid, 24)
        .then(({ reviews: pageItems, stats }) => {
          if (!active) return;
          setReviews(pageItems);
          setReviewStatsMeta(stats);
          setReviewsLoading(false);
        })
        .catch(() => {
          if (!active) return;
          setReviews([]);
          setReviewStatsMeta({ count: 0, average: 0, isTruncated: false });
          setReviewsError(true);
          setReviewsLoading(false);
        });
    } else {
      setReviews([]);
      setReviewStatsMeta({ count: 0, average: 0, isTruncated: false });
      setReviewsLoading(false);
      setReviewsError(false);
    }

    return () => {
      active = false;
    };
  }, [profile, serverExtras, isPreviewMode]);

  // 3. Dynamic SEO metadata (strictly noindex for invalid / not_found / error / draft; skipped in editor preview)
  useEffect(() => {
    if (isPreviewMode) return;
    if (loadState === 'ready' && profile) {
      const resolvedBio = resolveLocalizedPublicBio(profile, language);
      applyPublicProfileSeoMetadataToDom({
        handle: profile.handle,
        displayName: profile.displayName,
        description: profile.headline || resolvedBio.text,
        coverUrl: profile.coverUrl,
        avatarUrl: profile.avatarUrl,
        isIndexable: profile.isPublished === true,
        language,
      });
    } else if (loadState === 'invalid' || loadState === 'not_found' || loadState === 'error') {
      applyPublicProfileSeoMetadataToDom({
        isIndexable: false,
        language,
      });
    }
  }, [loadState, profile, language, isPreviewMode]);

  // Close portfolio modal on Escape
  useEffect(() => {
    if (!activePortfolioItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActivePortfolioItem(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePortfolioItem]);

  const safeAvatarUrl = useMemo(
    () => (profile && !avatarFailed ? sanitizePublicExternalUrl(profile.avatarUrl, 2000) : ''),
    [profile, avatarFailed]
  );

  const safeCoverUrl = useMemo(
    () => (profile && !coverFailed ? sanitizePublicExternalUrl(profile.coverUrl, 2000) : ''),
    [profile, coverFailed]
  );

  const contactLinks = useMemo(
    () => (profile ? getEnabledPublicContactLinks(profile.contacts, profile.enabledContacts) : []),
    [profile]
  );

  const bioInfo = useMemo(() => {
    if (!profile) {
      return { text: '', activeLanguage: language, hasKa: false, hasEn: false, hasBilingualPair: false };
    }
    return resolveLocalizedPublicBio(profile, bioLangOverride || language);
  }, [profile, bioLangOverride, language]);

  const completeness = useMemo(
    () => (profile ? evaluatePublicProfileCompleteness(profile) : null),
    [profile]
  );

  const reviewStats = useMemo(() => {
    if (reviewStatsMeta.count > 0 || reviewStatsMeta.isTruncated) {
      return reviewStatsMeta;
    }
    return computePublicProfileReviewStats(reviews);
  }, [reviewStatsMeta, reviews]);

  const shareUrl = useMemo(() => {
    if (!profile) return '';
    if (typeof window !== 'undefined' && window.location?.href) {
      return window.location.href;
    }
    return `${getClientCanonicalBaseUrl()}/u/${profile.handle}`;
  }, [profile]);

  const handleShare = useCallback(async () => {
    if (!profile || !shareUrl) return;
    const shareTitle = `${profile.displayName} (@${profile.handle}) — PROTON`;
    const shareText =
      profile.headline ||
      (isKa
        ? `იხილეთ ${profile.displayName}-ის პროფესიული პროფილი PROTON-ზე`
        : `Check out ${profile.displayName}'s professional profile on PROTON`);

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        // Fall through to clipboard copy
      }
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setShareState('copied');
        window.setTimeout(() => setShareState('idle'), 2400);
        return;
      }
    } catch {
      // Fall through to error feedback
    }

    setShareState('error');
    window.setTimeout(() => setShareState('idle'), 2400);
  }, [profile, shareUrl, isKa]);

  const professionLabel = profile
    ? (PROFESSION_LABELS[profile.professionKey] || PROFESSION_LABELS.other)[language]
    : '';
  const availabilityLabel = profile
    ? (AVAILABILITY_LABELS[profile.availability] || AVAILABILITY_LABELS.available)[language]
    : '';
  const coverGradient = profile
    ? THEME_COVER_STYLES[profile.themePreset] || THEME_COVER_STYLES.minimal
    : THEME_COVER_STYLES.minimal;

  const hasVisibleBodySections = Boolean(
    profile &&
      (bioInfo.text ||
        profile.skills.length > 0 ||
        contactLinks.length > 0 ||
        profile.portfolioItems.length > 0 ||
        (profile.showListings !== false && (listingsLoading || listings.length > 0)) ||
        (profile.showReviews !== false && (reviewsLoading || reviews.length > 0)))
  );

  return (
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-hidden theme-bg-main bg-proton-bg text-proton-text font-sans flex flex-col">
      {/* Compact Standalone Header (zero Dashboard Workspace Shell) */}
      <header className="sticky top-0 z-30 w-full border-b border-proton-border bg-proton-bg/85 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-2 min-w-0">
          <button
            type="button"
            onClick={
              isPreviewMode
                ? (onClosePreview || onNavigateHome)
                : cameFromMarket
                  ? (onBackToMarket || onOpenMarket)
                  : onNavigateHome
            }
            className="inline-flex items-center gap-2 text-xs font-mono tracking-widest uppercase font-semibold text-proton-text hover:text-proton-accent transition-colors shrink-0 min-h-[36px]"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>
              {isPreviewMode
                ? (isKa ? 'რედაქტორში დაბრუნება' : 'Back to Editor')
                : cameFromMarket
                  ? (isKa ? 'Market Hub' : 'Back to Market')
                  : 'PROTON'}
            </span>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            {onLanguageChange && (
              <div
                className="inline-flex items-center rounded-lg border border-proton-border bg-proton-card p-0.5 shrink-0"
                role="group"
                aria-label={isKa ? 'ენის არჩევა' : 'Select language'}
              >
                <button
                  type="button"
                  onClick={() => onLanguageChange('ka')}
                  className={cn(
                    'px-2 py-1 text-[11px] font-mono rounded-md transition-colors',
                    language === 'ka'
                      ? 'bg-proton-accent text-proton-on-accent font-semibold'
                      : 'text-proton-muted hover:text-proton-text'
                  )}
                >
                  KA
                </button>
                <button
                  type="button"
                  onClick={() => onLanguageChange('en')}
                  className={cn(
                    'px-2 py-1 text-[11px] font-mono rounded-md transition-colors',
                    language === 'en'
                      ? 'bg-proton-accent text-proton-on-accent font-semibold'
                      : 'text-proton-muted hover:text-proton-text'
                  )}
                >
                  EN
                </button>
              </div>
            )}

            {!isPreviewMode && (
              <button
                type="button"
                onClick={onOpenMarket}
                className="hidden xs:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-proton-border bg-proton-card text-xs text-proton-muted hover:text-proton-text transition-colors shrink-0"
              >
                <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                <span>Market Hub</span>
              </button>
            )}

            {isPreviewMode && onClosePreview ? (
              <button
                type="button"
                onClick={onClosePreview}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-proton-border bg-proton-card hover:border-proton-accent/50 text-proton-text text-xs font-medium transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5 shrink-0" />
                <span>{isKa ? 'დახურვა' : 'Close'}</span>
              </button>
            ) : (
              loadState === 'ready' && profile && (
                <button
                  type="button"
                  onClick={handleShare}
                  aria-label={isKa ? 'პროფილის გაზიარება' : 'Share profile'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-xs font-medium transition-colors shrink-0"
                >
                  {shareState === 'copied' ? (
                    <>
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>{isKa ? 'დაკოპირდა' : 'Copied'}</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden sm:inline">
                        {isKa ? 'გაზიარება' : 'Share'}
                      </span>
                    </>
                  )}
                </button>
              )
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 min-w-0">
        {/* LOADING SKELETON */}
        {loadState === 'loading' && (
          <div className="space-y-6 animate-pulse" aria-busy="true" aria-live="polite">
            <div className="rounded-2xl border border-proton-border bg-proton-card overflow-hidden">
              <div className="h-28 sm:h-36 bg-proton-border/40" />
              <div className="px-5 sm:px-8 pb-6 -mt-10 sm:-mt-12 space-y-4">
                <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-proton-bg border-4 border-proton-card" />
                <div className="space-y-2.5 max-w-md">
                  <div className="h-7 w-48 rounded-md bg-proton-border/60" />
                  <div className="h-4 w-28 rounded-md bg-proton-border/40" />
                  <div className="h-4 w-full rounded-md bg-proton-border/40" />
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-11 rounded-xl border border-proton-border bg-proton-card" />
              ))}
            </div>
            <div className="h-32 rounded-2xl border border-proton-border bg-proton-card" />
          </div>
        )}

        {/* INVALID / NOT FOUND / UNPUBLISHED (FOR GUEST) */}
        {(loadState === 'invalid' || loadState === 'not_found') && (
          <div className="min-h-[60vh] flex flex-col items-center justify-center text-center max-w-md mx-auto gap-4 px-2">
            <div className="w-14 h-14 rounded-2xl bg-proton-card border border-proton-border flex items-center justify-center text-proton-muted">
              <UserX className="w-7 h-7" />
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold text-proton-text">
              {isKa ? 'პროფილი ვერ მოიძებნა' : 'Profile not found'}
            </h1>
            <p className="text-sm text-proton-muted leading-relaxed">
              {loadState === 'invalid'
                ? isKa
                  ? 'მითითებული მისამართი არასწორია. username უნდა შეიცავდეს 3–30 სიმბოლოს (a-z, 0-9, _ ან -) წერტილის გარეშე.'
                  : 'This profile URL is invalid. Usernames must be 3–30 characters (a-z, 0-9, _ or -) without dots.'
                : isKa
                  ? 'ეს საჯარო პროფილი არ არსებობს ან ჯერ არ არის გამოქვეყნებული.'
                  : 'This public profile does not exist or has not been published yet.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2 w-full">
              <button
                type="button"
                onClick={onNavigateHome}
                className="px-4 py-2.5 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-sm font-medium transition-colors"
              >
                {isKa ? 'მთავარ გვერდზე დაბრუნება' : 'Back to PROTON'}
              </button>
              <button
                type="button"
                onClick={onOpenMarket}
                className="px-4 py-2.5 rounded-xl border border-proton-border bg-proton-card text-proton-text hover:border-proton-accent/50 text-sm font-medium transition-colors"
              >
                Market Hub
              </button>
            </div>
          </div>
        )}

        {/* TEMPORARY ERROR */}
        {loadState === 'error' && (
          <div className="min-h-[60vh] flex flex-col items-center justify-center text-center max-w-md mx-auto gap-4 px-2">
            <div className="w-14 h-14 rounded-2xl bg-proton-card border border-proton-border flex items-center justify-center text-amber-400">
              <AlertCircle className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-semibold text-proton-text">
              {isKa ? 'დროებითი შეფერხება' : 'Temporary error'}
            </h1>
            <p className="text-sm text-proton-muted leading-relaxed">
              {isKa
                ? 'პროფილის ჩატვირთვა ვერ მოხერხდა. შეამოწმეთ კავშირი და სცადეთ თავიდან.'
                : 'Could not load this profile right now. Please check your connection and try again.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-sm font-medium transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{isKa ? 'თავიდან ცდა' : 'Try again'}</span>
              </button>
              <button
                type="button"
                onClick={onNavigateHome}
                className="px-4 py-2.5 rounded-xl border border-proton-border bg-proton-card text-proton-text text-sm font-medium transition-colors"
              >
                {isKa ? 'მთავარი' : 'Home'}
              </button>
            </div>
          </div>
        )}

        {/* READY: PUBLISHED PROFILE OR OWNER DRAFT PREVIEW */}
        {loadState === 'ready' && profile && (
          <article className="space-y-6 sm:space-y-8 min-w-0">
            {/* Editor Live Preview Banner */}
            {isPreviewMode && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-proton-accent/40 bg-proton-accent/10 text-proton-text text-xs sm:text-sm"
              >
                <div className="min-w-0 break-words">
                  <span className="font-semibold text-proton-accent">
                    {isKa ? 'წინასწარი ნახვა: ' : 'Live Preview: '}
                  </span>
                  {isKa
                    ? 'ნაჩვენებია რედაქტორში შეტანილი მიმდინარე მონაცემები (შეუნახავი ცვლილებების ჩათვლით).'
                    : 'Showing your current editor state, including any unsaved edits.'}
                </div>
              </div>
            )}

            {/* Owner-only Unpublished / Draft Banner */}
            {!isPreviewMode && !profile.isPublished && isOwner && (
              <div
                role="status"
                className="flex items-start gap-3 px-4 py-3 rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-200 text-xs sm:text-sm"
              >
                <EyeOff className="w-4 h-4 mt-0.5 shrink-0" />
                <div className="min-w-0 break-words">
                  <span className="font-semibold">
                    {isKa ? 'გამოუქვეყნებელი (მონახაზი): ' : 'Unpublished (Draft): '}
                  </span>
                  {isKa
                    ? 'ამ გვერდს მხოლოდ თქვენ ხედავთ. სტუმრებს გამოუჩნდებათ "პროფილი ვერ მოიძებნა".'
                    : 'Only you can view this preview. Guests will see "Profile not found" until you publish.'}
                </div>
              </div>
            )}

            {/* Owner-only Incomplete Profile Hint */}
            {isOwner && completeness && !completeness.isComplete && (
              <div
                role="status"
                className="flex items-start gap-3 px-4 py-3 rounded-xl border border-proton-border bg-proton-card text-proton-muted text-xs sm:text-sm"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 text-proton-accent shrink-0" />
                <p className="min-w-0 break-words">
                  {isKa
                    ? `პროფილი ჯერ სრულად შევსებული არ არის. დამატება შეგიძლიათ: ${completeness.missingFields
                        .map((f) => MISSING_FIELD_LABELS[f].ka)
                        .join(', ')}.`
                    : `Your profile is still incomplete. Consider adding: ${completeness.missingFields
                        .map((f) => MISSING_FIELD_LABELS[f].en)
                        .join(', ')}.`}
                </p>
              </div>
            )}

            {/* HERO / IDENTITY CARD */}
            <section className="rounded-2xl border border-proton-border bg-proton-card overflow-hidden">
              {/* Cover Banner */}
              <div
                className={cn(
                  'relative h-28 sm:h-40 w-full bg-gradient-to-br overflow-hidden border-b border-proton-border/60',
                  coverGradient
                )}
              >
                {safeCoverUrl && (
                  <img
                    src={safeCoverUrl}
                    alt=""
                    aria-hidden="true"
                    loading="eager"
                    onError={() => setCoverFailed(true)}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>

              <div className="px-4 sm:px-8 pb-6 sm:pb-8">
                {/* Avatar + Desktop Share Row */}
                <div className="flex items-end justify-between gap-4 -mt-11 sm:-mt-14 mb-4">
                  <div className="relative shrink-0">
                    {safeAvatarUrl ? (
                      <img
                        src={safeAvatarUrl}
                        alt={profile.displayName}
                        onError={() => setAvatarFailed(true)}
                        className="w-22 h-22 sm:w-28 sm:h-28 rounded-2xl object-cover border-4 border-proton-card bg-proton-bg shadow-sm"
                      />
                    ) : (
                      <div className="w-22 h-22 sm:w-28 sm:h-28 rounded-2xl border-4 border-proton-card bg-proton-bg flex items-center justify-center text-2xl sm:text-3xl font-semibold text-proton-accent shadow-sm">
                        {profile.displayName.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                  </div>

                  {/* Availability Status Badge */}
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-proton-border bg-proton-bg text-xs text-proton-text max-w-full min-w-0">
                    <span
                      className={cn(
                        'w-2 h-2 rounded-full shrink-0',
                        AVAILABILITY_DOT_STYLES[profile.availability] ||
                          AVAILABILITY_DOT_STYLES.available
                      )}
                    />
                    <span className="truncate">{availabilityLabel}</span>
                  </div>
                </div>

                {/* Identity & Meta */}
                <div className="space-y-2.5 min-w-0">
                  <div className="space-y-1 min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-proton-text break-words">
                      {profile.displayName}
                    </h1>
                    <p className="text-sm font-mono text-proton-muted break-all">
                      @{profile.handle}
                    </p>
                  </div>

                  {profile.headline && (
                    <p className="text-sm sm:text-base text-proton-text/90 leading-relaxed break-words max-w-2xl">
                      {profile.headline}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs sm:text-sm text-proton-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <Briefcase className="w-4 h-4 text-proton-accent shrink-0" />
                      <span>{professionLabel}</span>
                    </span>

                    {profile.location && (
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <MapPin className="w-4 h-4 shrink-0" />
                        <span className="break-words">{profile.location}</span>
                      </span>
                    )}

                    {profile.showReviews !== false && reviewStats.count > 0 && (
                      <a
                        href="#reviews"
                        className="inline-flex items-center gap-1.5 text-proton-text hover:text-proton-accent transition-colors"
                      >
                        <Star className="w-4 h-4 fill-amber-400 text-amber-400 shrink-0" />
                        <span className="font-medium">{reviewStats.average.toFixed(1)}</span>
                        <span className="text-proton-muted">
                          ({reviewStats.count}{reviewStats.isTruncated ? '+' : ''})
                        </span>
                      </a>
                    )}
                  </div>
                </div>

                {/* Enabled Contact Buttons (Strictly user-enabled & URL-validated only) */}
                {contactLinks.length > 0 && (
                  <div className="mt-6 pt-5 border-t border-proton-border">
                    <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5">
                      {contactLinks.map((link, idx) => {
                        const Icon = getContactIcon(link.key);
                        const label = isKa ? link.labelKa : link.labelEn;
                        const isPrimary = idx === 0;
                        return (
                          <a
                            key={link.key}
                            href={link.href}
                            target={link.isExternal ? '_blank' : undefined}
                            rel={link.isExternal ? 'noopener noreferrer' : undefined}
                            className={cn(
                              'inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium transition-colors min-w-0',
                              isPrimary
                                ? 'bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent'
                                : 'border border-proton-border bg-proton-bg hover:border-proton-accent/50 text-proton-text'
                            )}
                          >
                            <Icon className="w-4 h-4 shrink-0" />
                            <span className="truncate">{label}</span>
                            {link.isExternal && (
                              <ArrowUpRight className="w-3.5 h-3.5 opacity-70 shrink-0" />
                            )}
                          </a>
                        );
                      })}
                    </div>
                  </div>
                )}

                {shareState === 'error' && (
                  <p className="mt-3 text-xs text-amber-400" role="alert">
                    {isKa
                      ? 'ბმულის კოპირება ვერ მოხერხდა. დააკოპირეთ მისამართის ველიდან.'
                      : 'Could not copy link. Please copy it from the address bar.'}
                  </p>
                )}
              </div>
            </section>

            {/* BIOGRAPHY (KA / EN) */}
            {bioInfo.text && (
              <section className="rounded-2xl border border-proton-border bg-proton-card p-5 sm:p-7 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-xs font-mono uppercase tracking-wider text-proton-muted">
                    {isKa ? 'შესახებ' : 'About'}
                  </h2>
                  {bioInfo.hasBilingualPair && (
                    <div className="inline-flex items-center rounded-lg border border-proton-border bg-proton-bg p-0.5">
                      <button
                        type="button"
                        onClick={() => setBioLangOverride('ka')}
                        className={cn(
                          'px-2 py-0.5 text-[11px] rounded-md transition-colors',
                          bioInfo.activeLanguage === 'ka'
                            ? 'bg-proton-accent text-proton-on-accent font-medium'
                            : 'text-proton-muted hover:text-proton-text'
                        )}
                      >
                        KA
                      </button>
                      <button
                        type="button"
                        onClick={() => setBioLangOverride('en')}
                        className={cn(
                          'px-2 py-0.5 text-[11px] rounded-md transition-colors',
                          bioInfo.activeLanguage === 'en'
                            ? 'bg-proton-accent text-proton-on-accent font-medium'
                            : 'text-proton-muted hover:text-proton-text'
                        )}
                      >
                        EN
                      </button>
                    </div>
                  )}
                </div>
                <p className="text-sm sm:text-[15px] text-proton-text/90 leading-relaxed whitespace-pre-line break-words">
                  {bioInfo.text}
                </p>
              </section>
            )}

            {/* SKILLS */}
            {profile.skills.length > 0 && (
              <section className="rounded-2xl border border-proton-border bg-proton-card p-5 sm:p-7 space-y-3">
                <h2 className="text-xs font-mono uppercase tracking-wider text-proton-muted">
                  {isKa ? 'უნარები და მიმართულებები' : 'Skills & Expertise'}
                </h2>
                <div className="flex flex-wrap gap-2">
                  {profile.skills.map((skill) => (
                    <span
                      key={skill}
                      className="px-3 py-1.5 rounded-lg bg-proton-bg border border-proton-border text-xs sm:text-sm text-proton-text break-words max-w-full"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </section>
            )}

            {/* PORTFOLIO GALLERY */}
            {profile.portfolioItems.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h2 className="text-xs font-mono uppercase tracking-wider text-proton-muted">
                    {isKa ? 'პორტფოლიო' : 'Portfolio'}
                  </h2>
                  <span className="text-xs font-mono text-proton-muted">
                    {profile.portfolioItems.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {profile.portfolioItems.map((item) => {
                    const safeImg = sanitizePublicExternalUrl(item.imageUrl, 2000);
                    const safeExt = sanitizePublicExternalUrl(item.externalUrl, 500);
                    return (
                      <div
                        key={item.id}
                        className="group rounded-2xl border border-proton-border bg-proton-card overflow-hidden flex flex-col min-w-0 hover:border-proton-accent/50 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => setActivePortfolioItem(item)}
                          className="text-left flex-1 flex flex-col min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-proton-accent"
                        >
                          <div className="aspect-[16/10] w-full bg-proton-bg border-b border-proton-border/60 overflow-hidden flex items-center justify-center">
                            {safeImg ? (
                              <img
                                src={safeImg}
                                alt={item.title}
                                loading="lazy"
                                className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                              />
                            ) : (
                              <ImageIcon className="w-8 h-8 text-proton-muted/50" />
                            )}
                          </div>
                          <div className="p-4 space-y-1.5 min-w-0 w-full">
                            {item.category && (
                              <p className="text-[11px] font-mono uppercase tracking-wider text-proton-accent truncate">
                                {item.category}
                              </p>
                            )}
                            <h3 className="text-sm sm:text-base font-semibold text-proton-text break-words line-clamp-2">
                              {item.title}
                            </h3>
                            {item.description && (
                              <p className="text-xs sm:text-sm text-proton-muted leading-relaxed break-words line-clamp-2">
                                {item.description}
                              </p>
                            )}
                          </div>
                        </button>

                        {safeExt && (
                          <div className="px-4 pb-4 pt-1 mt-auto">
                            <a
                              href={safeExt}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-proton-accent hover:underline"
                            >
                              <span>{isKa ? 'პროექტის ნახვა' : 'View project'}</span>
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            </a>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* ACTIVE MARKET LISTINGS */}
            {profile.showListings !== false &&
              (listingsLoading || listings.length > 0 || listingsError) && (
                <section className="space-y-4">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <h2 className="text-xs font-mono uppercase tracking-wider text-proton-muted">
                      {isKa ? 'აქტიური განცხადებები და სერვისები' : 'Active Listings & Services'}
                    </h2>
                    {!listingsLoading && listings.length > 0 && (
                      <span className="text-xs font-mono text-proton-muted">
                        {listings.length}
                      </span>
                    )}
                  </div>

                  {listingsLoading && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 animate-pulse">
                      {[0, 1].map((i) => (
                        <div
                          key={i}
                          className="h-56 rounded-2xl border border-proton-border bg-proton-card"
                        />
                      ))}
                    </div>
                  )}

                  {!listingsLoading && listingsError && (
                    <div className="rounded-xl border border-proton-border bg-proton-card p-4 text-xs sm:text-sm text-proton-muted">
                      {isKa
                        ? 'განცხადებების ჩატვირთვა დროებით ვერ მოხერხდა.'
                        : 'Could not load active listings right now.'}
                    </div>
                  )}

                  {!listingsLoading && !listingsError && listings.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {listings.map((listing) => {
                        const cover = getListingCoverImage(listing);
                        const priceText = formatListingPrice(listing, isKa);
                        return (
                          <button
                            key={listing.id}
                            type="button"
                            onClick={() =>
                              onOpenListing ? onOpenListing(listing.id) : onOpenMarket()
                            }
                            className="group text-left rounded-2xl border border-proton-border bg-proton-card overflow-hidden flex flex-col min-w-0 hover:border-proton-accent/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-proton-accent"
                          >
                            <div className="aspect-[16/10] w-full bg-proton-bg border-b border-proton-border/60 overflow-hidden flex items-center justify-center">
                              {cover ? (
                                <img
                                  src={cover}
                                  alt={listing.title}
                                  loading="lazy"
                                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                                />
                              ) : (
                                <ShoppingBag className="w-7 h-7 text-proton-muted/50" />
                              )}
                            </div>
                            <div className="p-4 flex-1 flex flex-col gap-2 min-w-0 w-full">
                              <div className="flex items-start justify-between gap-2 min-w-0">
                                <h3 className="text-sm sm:text-base font-semibold text-proton-text break-words line-clamp-2 min-w-0">
                                  {listing.title}
                                </h3>
                                <ArrowUpRight className="w-4 h-4 text-proton-muted group-hover:text-proton-accent shrink-0 mt-0.5 transition-colors" />
                              </div>
                              {listing.description && (
                                <p className="text-xs text-proton-muted line-clamp-2 break-words">
                                  {listing.description}
                                </p>
                              )}
                              <div className="mt-auto pt-2 flex items-center justify-between gap-2 border-t border-proton-border/60">
                                <span className="text-sm font-semibold text-proton-accent">
                                  {priceText}
                                </span>
                                {listing.location && (
                                  <span className="text-[11px] text-proton-muted truncate">
                                    {listing.location}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

            {/* SELLER REVIEWS */}
            {profile.showReviews !== false &&
              (reviewsLoading || reviews.length > 0 || reviewsError) && (
                <section id="reviews" className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <h2 className="text-xs font-mono uppercase tracking-wider text-proton-muted">
                      {isKa ? 'შეფასებები' : 'Verified Reviews'}
                    </h2>
                    {!reviewsLoading && reviewStats.count > 0 && (
                      <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-proton-text">
                        <Star className="w-4 h-4 fill-amber-400 text-amber-400 shrink-0" />
                        <span className="font-semibold">{reviewStats.average.toFixed(1)}</span>
                        <span className="text-proton-muted">
                          · {reviewStats.count}{reviewStats.isTruncated ? '+' : ''}{' '}
                          {isKa
                            ? 'შეფასება'
                            : reviewStats.count === 1 && !reviewStats.isTruncated
                              ? 'review'
                              : 'reviews'}
                        </span>
                      </div>
                    )}
                  </div>

                  {!reviewsLoading && !reviewsError && reviewStats.count > reviews.length && reviews.length > 0 && (
                    <p className="text-xs text-proton-muted px-1">
                      {isKa
                        ? `ნაჩვენებია ბოლო ${reviews.length} შეფასება (სულ ${reviewStats.count}${reviewStats.isTruncated ? '+' : ''})`
                        : `Showing latest ${reviews.length} of ${reviewStats.count}${reviewStats.isTruncated ? '+' : ''} reviews`}
                    </p>
                  )}

                  {reviewsLoading && (
                    <div className="space-y-3 animate-pulse">
                      {[0, 1].map((i) => (
                        <div
                          key={i}
                          className="h-24 rounded-2xl border border-proton-border bg-proton-card"
                        />
                      ))}
                    </div>
                  )}

                  {!reviewsLoading && reviewsError && (
                    <div className="rounded-xl border border-proton-border bg-proton-card p-4 text-xs sm:text-sm text-proton-muted">
                      {isKa
                        ? 'შეფასებების ჩატვირთვა დროებით ვერ მოხერხდა.'
                        : 'Could not load reviews right now.'}
                    </div>
                  )}

                  {!reviewsLoading && !reviewsError && reviews.length > 0 && (
                    <div className="space-y-3">
                      {reviews.map((review) => {
                        const rating =
                          typeof review.rating === 'number' && Number.isFinite(review.rating)
                            ? Math.max(0, Math.min(5, Math.round(review.rating)))
                            : 0;
                        const dateLabel = formatReviewDate(review.createdAt, isKa);
                        const reviewerName =
                          review.buyerName?.trim() || (isKa ? 'მყიდველი' : 'Buyer');
                        return (
                          <div
                            key={review.id}
                            className="rounded-2xl border border-proton-border bg-proton-card p-4 sm:p-5 space-y-2.5 min-w-0"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-proton-text truncate">
                                  {reviewerName}
                                </p>
                                {review.listingTitle && (
                                  <p className="text-xs text-proton-muted truncate">
                                    {review.listingTitle}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <div
                                  className="inline-flex items-center gap-0.5"
                                  aria-label={`${rating} / 5`}
                                >
                                  {[1, 2, 3, 4, 5].map((star) => (
                                    <Star
                                      key={star}
                                      className={cn(
                                        'w-3.5 h-3.5',
                                        star <= rating
                                          ? 'fill-amber-400 text-amber-400'
                                          : 'text-proton-border'
                                      )}
                                    />
                                  ))}
                                </div>
                                {dateLabel && (
                                  <span className="text-[11px] font-mono text-proton-muted">
                                    {dateLabel}
                                  </span>
                                )}
                              </div>
                            </div>
                            {(() => {
                              const reviewBody = getPublicProfileReviewText(review);
                              if (!reviewBody) return null;
                              return (
                                <p className="text-sm text-proton-text/90 leading-relaxed whitespace-pre-line break-words">
                                  {reviewBody}
                                </p>
                              );
                            })()}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

            {/* Minimal Empty Profile State (Published but no extra sections yet) */}
            {!hasVisibleBodySections && (
              <section className="rounded-2xl border border-proton-border bg-proton-card p-6 text-center">
                <p className="text-sm text-proton-muted">
                  {isKa
                    ? 'დამატებითი ინფორმაცია, პორტფოლიო ან განცხადებები ჯერ არ არის დამატებული.'
                    : 'Additional details, portfolio items, or active listings have not been added yet.'}
                </p>
              </section>
            )}
          </article>
        )}
      </main>

      {/* Lightweight Footer */}
      <footer className="w-full border-t border-proton-border mt-auto">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-2 text-xs text-proton-muted">
          <span className="font-mono tracking-wider uppercase">PROTON</span>
          <button
            type="button"
            onClick={onNavigateHome}
            className="hover:text-proton-text transition-colors"
          >
            {isKa ? 'შექმენი შენი გვერდი PROTON-ზე' : 'Create your page on PROTON'}
          </button>
        </div>
      </footer>

      {/* Lightweight Portfolio Lightbox Modal (zero extra libraries) */}
      {activePortfolioItem && (
        <div
          role="dialog"
          aria-modal="true"
          data-portfolio-lightbox="true"
          aria-labelledby="portfolio-modal-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-6"
          onClick={() => setActivePortfolioItem(null)}
        >
          <div
            className="w-full sm:max-w-2xl max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-proton-border bg-proton-card text-proton-text shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-proton-border bg-proton-card/95 backdrop-blur-sm">
              <h3
                id="portfolio-modal-title"
                className="text-sm sm:text-base font-semibold text-proton-text truncate"
              >
                {activePortfolioItem.title}
              </h3>
              <button
                type="button"
                onClick={() => setActivePortfolioItem(null)}
                aria-label={isKa ? 'დახურვა' : 'Close'}
                className="p-1.5 rounded-lg border border-proton-border text-proton-muted hover:text-proton-text transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const safeImg = sanitizePublicExternalUrl(activePortfolioItem.imageUrl, 2000);
              const safeExt = sanitizePublicExternalUrl(activePortfolioItem.externalUrl, 500);
              return (
                <div>
                  {safeImg && (
                    <div className="w-full bg-proton-bg border-b border-proton-border">
                      <img
                        src={safeImg}
                        alt={activePortfolioItem.title}
                        className="w-full max-h-[55dvh] object-contain mx-auto"
                      />
                    </div>
                  )}
                  <div className="p-5 sm:p-6 space-y-4">
                    {activePortfolioItem.category && (
                      <p className="text-xs font-mono uppercase tracking-wider text-proton-accent">
                        {activePortfolioItem.category}
                      </p>
                    )}
                    {activePortfolioItem.description && (
                      <p className="text-sm text-proton-text/90 leading-relaxed whitespace-pre-line break-words">
                        {activePortfolioItem.description}
                      </p>
                    )}
                    {safeExt && (
                      <a
                        href={safeExt}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-sm font-medium transition-colors"
                      >
                        <span>{isKa ? 'გარე ბმულის გახსნა' : 'Open project link'}</span>
                        <ExternalLink className="w-4 h-4 shrink-0" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};

export default PublicProfileView;
