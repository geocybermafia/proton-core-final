import React, { useState, useMemo, Suspense, lazy } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserProfile } from '../types';
import { User as UserIcon, Camera, Mail, Bell, Shield, Save, RefreshCw, Layers, Settings, Sun, Moon, Zap, Circle, Trees, Sunrise, Heart, CreditCard, Star, ExternalLink, ZapOff, Gift, TrendingUp, ShoppingBag, Package, Clock, ShieldCheck, LogIn, Briefcase } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { doc, updateDoc } from 'firebase/firestore';
import { db, auth, googleProvider, signInWithGoogleRobust } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { beginAuthVisitorLinkIntent, cancelAuthVisitorLinkIntent } from '../utils/marketAnalyticsClient';
import { acquireSignupGate, resolveIsNewGoogleUser, safeEnsureUserAcquisitionRecord } from '../lib/userAcquisition';
import { trackLoginSuccess, trackSignUpSuccess } from '../utils/analytics';
import { useSeller } from '../contexts/SellerContext';
import { useSellerStats } from '../hooks/useSellerStats';
import { cn } from '../lib/utils';
import { translations } from '../translations';
import { isProjectAssetOrder, isServiceOrder } from '../lib/listingClassification';
import { isCompletableDigitalAssetOrderStatus, MarketOrderRuleError } from '../lib/marketOrderRules';
import AvatarEditorModal from './AvatarEditorModal';

const PublicProfileEditor = lazy(() => import('./public-profile/PublicProfileEditor'));

type CabinetTab = 'overview' | 'public-profile';

interface CabinetViewProps {
  profile: UserProfile | null;
  onUpdateProfile?: (updates: Partial<UserProfile>) => void;
}

export default function CabinetView({ profile, onUpdateProfile }: CabinetViewProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { sellerListings, sellerOrders, loading, updateOrderStatus } = useSeller();
  const { revenueByCurrency: currencyRevenueMap, completedOrderCount } = useSellerStats();
  const [activeTab, setActiveTab] = useState<CabinetTab>('overview');
  const [isPublicProfileDirty, setIsPublicProfileDirty] = useState(false);
  const [pendingTabSwitch, setPendingTabSwitch] = useState<CabinetTab | null>(null);
  const [isAvatarModalOpen, setIsAvatarModalOpen] = useState(false);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [orderActionError, setOrderActionError] = useState<string | null>(null);

  const handleSelectTab = (nextTab: CabinetTab) => {
    if (nextTab === activeTab) return;
    if (activeTab === 'public-profile' && isPublicProfileDirty) {
      setPendingTabSwitch(nextTab);
      return;
    }
    setPendingTabSwitch(null);
    setActiveTab(nextTab);
  };

  if (!profile) return null;
  const rawLang = profile.language?.toLowerCase() || 'ka';
  const lang = (rawLang === 'ka' || rawLang === 'georgian') ? 'ka' : 'en';
  
  // Safe translation access
  const t = translations[lang as keyof typeof translations]?.cabinet || translations.en.cabinet;

  const handleUpdate = async (field: string, value: any) => {
    if (onUpdateProfile) {
      onUpdateProfile({ [field]: value });
    }
    if (!user) return;
    const docRef = doc(db, 'users', user.uid);
    try {
      await updateDoc(docRef, { [field]: value });
    } catch (e) {
      console.error("Update failed", e);
    }
  };

  const handleUpdateOrderStatus = async (orderId: string, newStatus: string) => {
    if (!user || updatingOrderId === orderId) return;
    const targetOrder = sellerOrders.find(o => o.id === orderId);
    if (!targetOrder || targetOrder.sellerId !== user.uid) {
      console.error("Only the seller is authorized to update order status.");
      return;
    }
    setOrderActionError(null);
    setUpdatingOrderId(orderId);
    try {
      if (updateOrderStatus) {
        await updateOrderStatus(orderId, newStatus);
      }
    } catch (e: any) {
      console.error("Order update failed", e);
      const msg = e instanceof MarketOrderRuleError
        ? (lang === 'ka' ? e.messageKa : e.messageEn)
        : (e instanceof Error ? e.message : (lang === 'ka' ? 'შეკვეთის განახლება ვერ მოხერხდა' : 'Failed to update order status'));
      setOrderActionError(msg);
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const activeListingsCount = useMemo(() => {
    return sellerListings.filter(l => l && (l.status === 'active' || !l.status) && !l.isSold).length;
  }, [sellerListings]);
  
  const isUrl = (str: string) => str.startsWith('http') || str.startsWith('data:image');

  const handleGoogleSignIn = async () => {
    const releaseSignupGate = acquireSignupGate();
    try {
      beginAuthVisitorLinkIntent('google_popup', user?.uid);
      const result = await signInWithGoogleRobust(auth, googleProvider);
      if (result?.user) {
        const isNewUser = resolveIsNewGoogleUser(result);
        await safeEnsureUserAcquisitionRecord({
          db,
          user: result.user,
          signupMethod: 'google',
          isNewUser,
          additionalFields: {
            uid: result.user.uid,
            email: result.user.email,
            displayName: result.user.displayName,
          },
        });
        if (isNewUser) {
          trackSignUpSuccess('google');
        } else {
          trackLoginSuccess('google', result.user.uid);
        }
      }
    } catch (err: any) {
      cancelAuthVisitorLinkIntent();
      if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
        // user cancelled
      } else {
        console.error("Sign in failed:", err);
      }
    } finally {
      releaseSignupGate();
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300 pb-20 max-w-7xl mx-auto">
      {/* UNAUTHENTICATED CTA CARD */}
      {!user && (
        <section className="bg-gradient-to-r from-proton-card via-proton-card to-proton-accent/10 border border-proton-accent/30 rounded-2xl p-6 sm:p-8 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 right-0 -mr-8 -mt-8 w-48 h-48 bg-proton-accent/10 rounded-full blur-3xl pointer-events-none" />
          <div className="flex flex-col sm:flex-row items-center justify-between gap-6 relative z-10">
            <div className="flex items-center gap-5 text-center sm:text-left">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-proton-accent/10 border border-proton-accent/30 flex items-center justify-center text-proton-accent shrink-0 shadow-inner">
                <LogIn size={28} />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-center sm:justify-start gap-2">
                  <h3 className="text-lg sm:text-xl font-black uppercase tracking-tight text-proton-text">
                    {lang === 'ka' ? 'ავტორიზაცია აუცილებელია' : 'Sign In Required'}
                  </h3>
                  <span className="px-2 py-0.5 bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[9px] font-black uppercase tracking-widest rounded-md">
                    {(t as any).guest_mode}
                  </span>
                </div>
                <p className="text-xs text-proton-muted font-medium max-w-xl leading-relaxed">
                  {lang === 'ka' 
                    ? 'გაიარეთ ავტორიზაცია Google-ის ანგარიშით, რათა მიიღოთ სრული წვდომა გამყიდველის პანელზე, შეინახოთ პარამეტრები და მართოთ შეკვეთები.'
                    : 'Sign in with your Google account to access your full seller dashboard, save system preferences, and manage listings across sessions.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="px-6 py-3.5 bg-gradient-to-r from-proton-accent via-blue-500 to-indigo-600 hover:brightness-110 text-proton-bg font-black uppercase text-xs tracking-widest rounded-xl shadow-lg shadow-proton-accent/20 flex items-center gap-2.5 shrink-0 hover:scale-[1.02] active:scale-95 transition-all cursor-pointer"
            >
              <LogIn size={16} />
              <span>{lang === 'ka' ? 'Google-ით შესვლა' : 'Sign In with Google'}</span>
            </button>
          </div>
        </section>
      )}

      {/* 1. COMPACT HEADER */}
      <section className="relative overflow-hidden group">
         <div className="absolute inset-0 bg-proton-card border border-proton-border rounded-2xl shadow-xl transition-all duration-500 group-hover:border-proton-accent/30" />
         
         <div className="relative p-6 sm:p-8 px-6 sm:px-10 flex flex-col md:flex-row gap-6 md:gap-8 items-center">
            <div className="relative shrink-0">
               <button 
                  onClick={() => setIsAvatarModalOpen(true)}
                  className="w-24 h-24 md:w-28 md:h-28 rounded-3xl bg-gradient-to-br from-proton-accent via-blue-500 to-indigo-600 p-[2px] shadow-2xl relative group/avatar cursor-pointer hover:scale-[1.03] transition-all overflow-hidden"
                  title={t.update_avatar}
               >
                  <div className="w-full h-full bg-proton-bg rounded-[22px] flex items-center justify-center overflow-hidden relative">
                     {profile.avatar && isUrl(profile.avatar) ? (
                        <img src={profile.avatar} alt={profile.name} className="w-full h-full object-cover group-hover/avatar:scale-105 transition-all" referrerPolicy="no-referrer" />
                     ) : (
                        <span className="text-4xl font-black text-proton-accent uppercase group-hover/avatar:scale-110 transition-all">{profile.name.charAt(0)}</span>
                     )}
                     
                     {/* Hover Overlay */}
                     <div className="absolute inset-0 bg-black/60 opacity-0 group-hover/avatar:opacity-100 transition-opacity flex flex-col items-center justify-center text-proton-accent gap-1">
                        <Camera size={20} className="animate-bounce" />
                        <span className="text-[8px] font-black uppercase tracking-widest">{t.update_avatar}</span>
                     </div>
                  </div>
               </button>
               <div className="absolute -bottom-2 -right-2 w-8 h-8 bg-proton-accent rounded-xl flex items-center justify-center border-4 border-proton-card shadow-lg text-proton-bg">
                  <ShieldCheck size={16} />
               </div>
            </div>

            <div className="flex-1 text-center md:text-left min-w-0">
               <div className="flex flex-col md:flex-row md:items-center gap-3">
                  <h2 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tighter uppercase text-proton-text truncate">{profile.name}</h2>
                  <div className="px-3 py-1 bg-proton-accent/10 border border-proton-accent/20 text-proton-accent text-[10px] font-black rounded-lg uppercase tracking-widest animate-pulse h-fit w-fit mx-auto md:mx-0">
                     {t.verified}
                  </div>
               </div>
               <div className="flex flex-wrap items-center justify-center md:justify-start gap-4 text-proton-muted font-bold text-xs sm:text-sm mt-3">
                  <span className="flex items-center gap-2 hover:text-proton-text transition-colors"><Mail size={15} className="text-proton-accent" /> {profile.email}</span>
               </div>
            </div>
         </div>
      </section>

      {/* CABINET SECTION NAVIGATION */}
      <div className="flex flex-col gap-3">
        <div
          role="tablist"
          aria-label={lang === 'ka' ? 'კაბინეტის სექციები' : 'Cabinet sections'}
          className="inline-flex items-center gap-1 p-1 rounded-xl border border-proton-border bg-proton-card w-fit max-w-full overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overview'}
            onClick={() => handleSelectTab('overview')}
            className={cn(
              'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap min-h-[38px] cursor-pointer',
              activeTab === 'overview'
                ? 'bg-proton-accent text-proton-on-accent'
                : 'text-proton-muted hover:text-proton-text'
            )}
          >
            <ShoppingBag size={14} />
            <span>{lang === 'ka' ? 'მიმოხილვა' : 'Overview'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'public-profile'}
            onClick={() => handleSelectTab('public-profile')}
            className={cn(
              'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap min-h-[38px] cursor-pointer',
              activeTab === 'public-profile'
                ? 'bg-proton-accent text-proton-on-accent'
                : 'text-proton-muted hover:text-proton-text'
            )}
          >
            <Briefcase size={14} />
            <span>
              {lang === 'ka' ? 'ჩემი პროფესიული პროფილი' : 'My Professional Profile'}
            </span>
          </button>
        </div>

        {pendingTabSwitch && (
          <div
            role="alertdialog"
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-proton-text"
          >
            <span>
              {lang === 'ka'
                ? 'პროფესიულ პროფილში გაქვთ შეუნახავი ცვლილებები. მაინც გსურთ გასვლა?'
                : 'You have unsaved changes in your professional profile. Leave anyway?'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = pendingTabSwitch;
                  setPendingTabSwitch(null);
                  setIsPublicProfileDirty(false);
                  setActiveTab(target);
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-black font-semibold hover:brightness-110 cursor-pointer"
              >
                {lang === 'ka' ? 'გასვლა' : 'Leave'}
              </button>
              <button
                type="button"
                onClick={() => setPendingTabSwitch(null)}
                className="px-3 py-1.5 rounded-lg border border-proton-border bg-proton-bg text-proton-text hover:border-proton-accent/50 cursor-pointer"
              >
                {lang === 'ka' ? 'დარჩენა' : 'Stay'}
              </button>
            </div>
          </div>
        )}
      </div>

      {activeTab === 'public-profile' ? (
        user ? (
          <Suspense
            fallback={
              <div className="rounded-2xl border border-proton-border bg-proton-card p-10 flex items-center justify-center gap-2 text-xs text-proton-muted">
                <RefreshCw size={15} className="animate-spin text-proton-accent" />
                <span>{lang === 'ka' ? 'რედაქტორი იტვირთება...' : 'Loading editor...'}</span>
              </div>
            }
          >
            <PublicProfileEditor
              uid={user.uid}
              language={lang}
              defaultDisplayName={profile.name || user.displayName || ''}
              accountAvatarUrl={
                profile.avatar && profile.avatar.startsWith('http')
                  ? profile.avatar
                  : user.photoURL && user.photoURL.startsWith('http')
                    ? user.photoURL
                    : undefined
              }
              onDirtyChange={setIsPublicProfileDirty}
              onOpenPublicRoute={(handle) => navigate(`/u/${handle}`)}
              onOpenMarket={() => navigate('/market-hub')}
            />
          </Suspense>
        ) : (
          <section className="rounded-2xl border border-proton-border bg-proton-card p-8 text-center space-y-4">
            <Briefcase size={28} className="mx-auto text-proton-accent" />
            <h3 className="text-base font-semibold text-proton-text">
              {lang === 'ka'
                ? 'საჯარო პროფესიული პროფილის შესაქმნელად გაიარეთ ავტორიზაცია'
                : 'Sign in to create your public professional profile'}
            </h3>
            <p className="text-xs text-proton-muted max-w-md mx-auto leading-relaxed">
              {lang === 'ka'
                ? 'შექმენით საკუთარი /u/username გვერდი პორტფოლიოთი, უნარებით და საკონტაქტო არხებით.'
                : 'Build your own /u/username page with portfolio, skills, and contact links.'}
            </p>
            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-xs font-semibold transition-colors cursor-pointer"
            >
              <LogIn size={15} />
              <span>{lang === 'ka' ? 'Google-ით შესვლა' : 'Sign In with Google'}</span>
            </button>
          </section>
        )
      ) : (
      <>
      {/* 2. MAIN ASYMMETRIC GRID: ANALYTICS (2 COLS) + SIDEBAR (1 COL) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        
        {/* LEFT/MAIN COLUMN (2 COLS): SELLER ANALYTICS & ORDERS */}
        <section className="lg:col-span-2 bg-proton-card border border-proton-border rounded-2xl p-6 sm:p-8 shadow-2xl space-y-8 relative overflow-hidden">
          <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
            <TrendingUp size={220} />
          </div>
          
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10 border-b border-proton-border/60 pb-6">
            <div>
              <h3 className="text-lg sm:text-xl font-black uppercase tracking-tighter text-proton-text flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-proton-accent/10 border border-proton-accent/20 text-proton-accent">
                  <ShoppingBag size={20} />
                </div>
                {(t as any).seller_dashboard}
              </h3>
              <p className="text-[11px] text-proton-muted font-bold uppercase tracking-widest mt-1 opacity-70">
                {(t as any).analytics_desc}
              </p>
            </div>
            <div className="flex gap-2">
              <div className="px-3.5 py-1.5 bg-proton-bg/60 border border-proton-border rounded-xl flex items-center gap-2.5 shadow-inner">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-[10px] font-black uppercase text-proton-text tracking-widest">{(t as any).live_sync}</span>
              </div>
            </div>
          </div>

          {/* FINANCIAL STAT CARDS */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 relative z-10">
            {/* REVENUE - ELEVATED HERO FINANCIAL METRIC */}
            <div className="p-5 bg-gradient-to-br from-emerald-500/10 via-proton-bg/40 to-proton-bg/20 border border-emerald-500/30 rounded-2xl shadow-[0_0_25px_rgba(16,185,129,0.06)] hover:border-emerald-500/50 transition-all group relative overflow-hidden">
              <div className="absolute top-0 right-0 w-20 h-20 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />
              <p className="text-[10px] font-black uppercase text-emerald-400/90 tracking-widest mb-1.5 flex items-center justify-between">
                <span>{(t as any).revenue}</span>
                <span className="px-1.5 py-0.5 bg-emerald-500/20 text-emerald-300 rounded text-[8px] font-mono">
                  {Object.keys(currencyRevenueMap).length > 0 ? Object.keys(currencyRevenueMap).join(' / ') : (lang === 'ka' ? 'ვალუტა' : 'Currency')}
                </span>
              </p>
              <div className="flex flex-col gap-1">
                {Object.keys(currencyRevenueMap).length === 0 ? (
                  <p className="text-3xl sm:text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-emerald-300 via-teal-200 to-cyan-300 tracking-tight font-mono">
                    0
                  </p>
                ) : (
                  Object.entries(currencyRevenueMap).map(([curr, summary]) => {
                    const total = summary.salesRevenue;
                    return (
                      <div key={curr} className="flex items-baseline gap-2">
                        <p className="text-2xl sm:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-emerald-300 via-teal-200 to-cyan-300 tracking-tight font-mono">
                          {total % 1 === 0 ? total.toLocaleString() : total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                        <span className="text-sm font-black font-mono text-emerald-400/80 uppercase">
                          {curr}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* TOTAL SALES */}
            <div className="p-5 bg-proton-bg/30 border border-proton-border rounded-2xl hover:border-proton-accent/40 transition-all group relative overflow-hidden">
              <p className="text-[10px] font-black uppercase text-proton-muted tracking-widest mb-1.5 group-hover:text-proton-accent transition-colors">
                {(t as any).total_sales}
              </p>
              <div className="flex items-end justify-between">
                <p className="text-2xl sm:text-3xl font-black text-proton-text">{completedOrderCount}</p>
                <span className="text-[10px] font-bold text-proton-muted uppercase bg-proton-bg/60 px-2 py-0.5 rounded border border-proton-border">
                  {(t as any).orders_unit}
                </span>
              </div>
            </div>

            {/* ACTIVE LISTINGS */}
            <div className="p-5 bg-proton-bg/30 border border-proton-border rounded-2xl hover:border-proton-accent/40 transition-all group relative overflow-hidden">
              <p className="text-[10px] font-black uppercase text-proton-muted tracking-widest mb-1.5 group-hover:text-amber-400 transition-colors">
                {(t as any).active_listings}
              </p>
              <div className="flex items-end justify-between">
                <p className="text-2xl sm:text-3xl font-black text-proton-text">{activeListingsCount}</p>
                <span className="text-[10px] font-bold text-proton-muted uppercase bg-proton-bg/60 px-2 py-0.5 rounded border border-proton-border">
                  {(t as any).items_unit}
                </span>
              </div>
            </div>
          </div>

          {/* RECENT ORDERS TABLE */}
          <div className="relative z-10 space-y-3">
            <div className="bg-proton-bg/30 border border-proton-border rounded-2xl overflow-hidden shadow-inner">
              <div className="p-5 pb-3 border-b border-proton-border/80 flex items-center justify-between bg-proton-card/40">
                <h4 className="text-[10px] font-black uppercase text-proton-text tracking-widest flex items-center gap-2">
                  <Package size={14} className="text-proton-accent" />
                  {(t as any).recent_orders}
                </h4>
                <span className="text-[9px] font-mono text-proton-muted uppercase font-bold">{(t as any).seller_orders}</span>
              </div>
              {orderActionError && (
                <div className="mx-5 mt-3 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-[11px] font-bold">
                  {orderActionError}
                </div>
              )}
              <div className="overflow-x-auto custom-scrollbar-minimal touch-pan-x">
                <table className="w-full text-left text-xs min-w-[440px]">
                  <thead>
                    <tr className="border-b border-proton-border/60 uppercase text-[9px] font-black text-proton-muted tracking-widest bg-proton-bg/20">
                      <th className="px-5 py-3">{(t as any).col_item}</th>
                      <th className="px-5 py-3">{(t as any).col_status}</th>
                      <th className="px-5 py-3 text-right">{(t as any).col_actions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-proton-border/40">
                    {loading ? (
                      <tr>
                        <td colSpan={3} className="px-6 py-8">
                          <div className="flex items-center justify-center gap-2 text-proton-muted font-bold text-xs uppercase tracking-widest animate-pulse">
                            <RefreshCw size={14} className="animate-spin text-proton-accent" />
                            <span>{(t as any).syncing_orders}</span>
                          </div>
                        </td>
                      </tr>
                    ) : sellerOrders.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-6 py-12 text-center text-proton-muted font-bold italic uppercase tracking-widest opacity-40">
                          {(t as any).no_orders}
                        </td>
                      </tr>
                    ) : (
                      sellerOrders.slice(0, 5).map((order) => {
                        const isProjectAsset = isProjectAssetOrder(order);
                        const isService = !isProjectAsset && (isServiceOrder(order) || order.status === 'booked' || order.status === 'in_progress');
                        const isOrderSeller = Boolean(user && order.sellerId === user.uid);
                        const orderStatus = order.status || (isService ? 'booked' : 'pending');
                        const isBusy = updatingOrderId === order.id;

                        const orderTypeLabel = isProjectAsset
                          ? (lang === 'ka' ? 'ციფრული აქტივი' : 'Digital Asset')
                          : isService
                          ? (lang === 'ka' ? 'სერვისი' : 'Service')
                          : (lang === 'ka' ? 'პროდუქტი' : 'Product');

                        const statusLabel = isProjectAsset && isCompletableDigitalAssetOrderStatus(orderStatus)
                          ? (lang === 'ka' ? 'დაჯავშნილი · მოლოდინში' : 'Reserved · Pending')
                          : orderStatus === 'booked' ? (lang === 'ka' ? 'დაჯავშნილი' : 'Booked')
                          : orderStatus === 'processing' ? (lang === 'ka' ? 'მუშავდება' : 'Processing')
                          : orderStatus === 'in_progress' ? (lang === 'ka' ? 'მიმდინარე' : 'In Progress')
                          : orderStatus === 'shipped' ? (lang === 'ka' ? 'გაგზავნილი' : 'Shipped')
                          : orderStatus === 'completed' ? (lang === 'ka' ? 'დასრულებული' : 'Completed')
                          : orderStatus === 'cancelled' ? (lang === 'ka' ? 'გაუქმებული' : 'Cancelled')
                          : (lang === 'ka' ? 'მოლოდინში' : 'Pending');

                        return (
                          <tr key={order.id} className="group hover:bg-proton-accent/5 transition-colors">
                            <td className="px-5 py-3.5">
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-lg bg-proton-accent/10 overflow-hidden border border-proton-border flex items-center justify-center shrink-0">
                                  {(order as any).image ? (
                                    <img src={(order as any).image} className="w-full h-full object-cover" />
                                  ) : (
                                    <Package size={14} className="text-proton-muted" />
                                  )}
                                </div>
                                <div>
                                  <p className="font-black text-proton-text truncate max-w-[160px] sm:max-w-xs">{order.itemTitle || (order as any).title || (t as any).order_item_fallback}</p>
                                  <div className="flex items-center gap-2">
                                    <p className="text-[9px] font-bold text-proton-muted uppercase tracking-tight">{order.amount ?? (order as any).price ?? 0} {order.currency || 'USD'}</p>
                                    <span className="text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-proton-bg/70 border border-proton-border text-proton-muted">
                                      {orderTypeLabel}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-5 py-3.5">
                              <span className={cn(
                                "px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-widest border",
                                orderStatus === 'completed' ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" : 
                                orderStatus === 'shipped' ? "bg-blue-500/10 text-blue-400 border-blue-500/20" :
                                orderStatus === 'processing' ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/20" :
                                orderStatus === 'in_progress' ? "bg-indigo-500/10 text-indigo-400 border-indigo-500/20" :
                                orderStatus === 'booked' ? "bg-purple-500/10 text-purple-400 border-purple-500/20" :
                                orderStatus === 'cancelled' ? "bg-rose-500/10 text-rose-400 border-rose-500/20" :
                                "bg-amber-500/10 text-amber-400 border-amber-500/20"
                              )}>
                                {statusLabel}
                              </span>
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <div className="flex justify-end gap-2">
                                {(() => {
                                  if (!isOrderSeller) {
                                    return null;
                                  }

                                  if (isProjectAsset) {
                                    if (isCompletableDigitalAssetOrderStatus(orderStatus)) {
                                      return (
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handleUpdateOrderStatus(order.id, 'completed')}
                                          className="px-2.5 py-1.5 bg-emerald-500 text-white rounded-md text-[9px] font-black uppercase tracking-widest hover:brightness-110 active:scale-95 transition-all min-h-[32px] cursor-pointer disabled:opacity-50"
                                        >
                                          {(t as any).complete_order || (lang === 'ka' ? 'დასრულება' : 'Mark Completed')}
                                        </button>
                                      );
                                    }
                                    return null;
                                  }

                                  if (isService) {
                                    // Service order lifecycle: booked -> in_progress -> completed
                                    if (orderStatus === 'booked') {
                                      return (
                                        <button 
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handleUpdateOrderStatus(order.id, 'in_progress')}
                                          className="px-2.5 py-1.5 bg-indigo-500 text-white rounded-md text-[9px] font-black uppercase tracking-widest hover:brightness-110 active:scale-95 transition-all min-h-[32px] cursor-pointer disabled:opacity-50"
                                        >
                                          {lang === 'ka' ? 'დაწყება' : 'Start'}
                                        </button>
                                      );
                                    }
                                    if (orderStatus === 'in_progress') {
                                      return (
                                        <button 
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handleUpdateOrderStatus(order.id, 'completed')}
                                          className="px-2.5 py-1.5 bg-emerald-500 text-white rounded-md text-[9px] font-black uppercase tracking-widest hover:brightness-110 active:scale-95 transition-all min-h-[32px] cursor-pointer disabled:opacity-50"
                                        >
                                          {(t as any).complete_order || (lang === 'ka' ? 'დასრულება' : 'Complete')}
                                        </button>
                                      );
                                    }
                                    return null;
                                  }

                                  // Physical product lifecycle: pending -> processing -> shipped
                                  if (orderStatus === 'pending') {
                                    return (
                                      <button 
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleUpdateOrderStatus(order.id, 'processing')}
                                        className="px-2.5 py-1.5 bg-amber-500 text-black font-black rounded-md text-[9px] uppercase tracking-widest hover:brightness-110 active:scale-95 transition-all min-h-[32px] cursor-pointer disabled:opacity-50"
                                      >
                                        {lang === 'ka' ? 'დამუშავება' : 'Process'}
                                      </button>
                                    );
                                  }
                                  if (orderStatus === 'processing') {
                                    return (
                                      <button 
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleUpdateOrderStatus(order.id, 'shipped')}
                                        className="px-2.5 py-1.5 bg-proton-accent text-proton-bg rounded-md text-[9px] font-black uppercase tracking-widest hover:brightness-110 active:scale-95 transition-all min-h-[32px] cursor-pointer disabled:opacity-50"
                                      >
                                        {(t as any).ship_order || (lang === 'ka' ? 'გაგზავნა' : 'Ship')}
                                      </button>
                                    );
                                  }
                                  return null;
                                })()}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT/SIDEBAR COLUMN (1 COL): AUTH CREDENTIALS */}
        <div className="space-y-6 lg:sticky lg:top-24 h-fit">
          {/* CONNECTED AUTH PROVIDER CARD */}
          {user && (
            <section className="bg-proton-card border border-proton-border rounded-2xl p-6 shadow-xl relative overflow-hidden group">
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-proton-border/60 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-proton-accent/10 border border-proton-accent/20 flex items-center justify-center text-proton-accent shrink-0 shadow-inner">
                      {user.providerData?.some(p => p.providerId === 'google.com') ? (
                        <svg className="w-5 h-5" viewBox="0 0 24 24">
                          <path
                            fill="#4285F4"
                            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                          />
                        </svg>
                      ) : (
                        <Mail size={18} className="text-proton-accent" />
                      )}
                    </div>
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-widest text-proton-text">
                        {user.providerData?.some(p => p.providerId === 'google.com')
                          ? (lang === 'ka' ? 'Google ავტორიზაცია' : 'Google Auth Provider')
                          : (lang === 'ka' ? 'ელფოსტის ავტორიზაცია' : 'Email/Password Auth')}
                      </h4>
                      <p className="text-[10px] text-proton-muted font-mono font-medium truncate max-w-[180px]">
                        {user.email || profile.email}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="px-2 py-0.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[9px] font-black uppercase tracking-widest rounded-md flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    {lang === 'ka' ? 'დაკავშირებულია' : 'Connected'}
                  </span>
                  <div className="flex items-center gap-1.5 text-[9px] font-black uppercase text-proton-muted tracking-widest">
                    <ShieldCheck size={13} className="text-emerald-400" />
                    <span>{lang === 'ka' ? 'ვერიფიცირებულია' : 'Session Verified'}</span>
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
      </>
      )}

      <AvatarEditorModal
         isOpen={isAvatarModalOpen}
         onClose={() => setIsAvatarModalOpen(false)}
         currentAvatar={profile?.avatar || undefined}
         userName={profile?.name || 'User'}
         lang={lang}
         onSave={(newAvatarBase64) => handleUpdate('avatar', newAvatarBase64)}
      />
    </div>
  );
}

