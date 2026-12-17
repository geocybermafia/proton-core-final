import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, Dispatch, SetStateAction, Suspense } from 'react';
import { lazyWithRetry } from './lib/lazyWithRetry';
import { ViewErrorBoundary } from './components/ViewErrorBoundary';

import { useThemeSync } from './hooks/useThemeSync';
import { useThemeSchedule } from './hooks/useThemeSchedule';
import { useFocusTrap } from './hooks/useFocusTrap';
import { AutomationEngine } from './components/AutomationEngine';

import { auth, db, googleProvider, signInWithGoogleRobust } from './firebase';
import { useAuth } from './contexts/AuthContext';
import { beginAuthVisitorLinkIntent, cancelAuthVisitorLinkIntent } from './utils/marketAnalyticsClient';
import {
  acquireSignupGate,
  inferSignupMethodFromUser,
  resolveIsNewGoogleUser,
  safeEnsureUserAcquisitionRecord,
  waitForActiveSignupGate,
} from './lib/userAcquisition';
import { supabase, isSupabaseConfigured } from './lib/supabase';

import { doc, getDoc, setDoc, getDocs, collection, deleteDoc, updateDoc, increment, runTransaction, onSnapshot } from 'firebase/firestore';
const SettingsView = lazyWithRetry(() => import('./components/SettingsView').then(module => ({ default: module.SettingsView })), 'SettingsView');
import { useToast } from './components/Toast';
import { useLanguage } from './contexts/LanguageContext';
import { useSeller } from './contexts/SellerContext';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
const CabinetView = lazyWithRetry(() => import('./components/CabinetView').then(module => ({ default: module.default })), 'CabinetView');
import { LandingPage } from './components/LandingPage';
const TranslatorView = lazyWithRetry(() => import('./components/TranslatorView').then(module => ({ default: module.TranslatorView || module.default })), 'TranslatorView');
const CreativeStudioHub = lazyWithRetry(() => import('./components/CreativeStudioHub').then(module => ({ default: module.CreativeStudioHub })), 'CreativeStudioHub');
const CopywritingView = lazyWithRetry(() => import('./components/CreativeStudioHub').then(module => ({ default: module.CopywritingView })), 'CopywritingView');
const MarketHub = lazyWithRetry(() => import('./components/MarketHub').then(module => ({ default: module.MarketHub || module.default })), 'MarketHub');
const ClipsView = lazyWithRetry(() => import('./components/ClipsView').then(module => ({ default: module.default })), 'ClipsView');
const PublicProfileView = lazyWithRetry(() => import('./components/public-profile/PublicProfileView').then(module => ({ default: module.PublicProfileView })), 'PublicProfileView');
import { HeaderQuickSearch } from './components/HeaderQuickSearch';
import { NotificationCenter } from './components/NotificationCenter';
import { PullToRefreshIndicator } from './components/PullToRefreshIndicator';
import { AuthFlow } from './components/AuthFlow';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import { LegalView } from './components/LegalView';
import { trackLoginSuccess, trackPageView, trackSignUpSuccess } from './utils/analytics';
import { DashboardView } from './components/DashboardView';
import { useSystemHealth } from './hooks/useSystemHealth';
import { useFocusTimer } from './hooks/useFocusTimer';
import { SystemStatusBadge } from './components/SystemStatusBadge';
import { DebugPanel } from './components/debug/DebugPanel';
const OrganizerView = lazyWithRetry(() => import('./components/OrganizerView').then(module => ({ default: module.OrganizerView })), 'OrganizerView');
const CommercialHub = lazyWithRetry(() => import('./components/CommercialHub').then(module => ({ default: module.CommercialHub })), 'CommercialHub');
const BusinessHubView = lazyWithRetry(() => import('./components/BusinessHubView').then(module => ({ default: module.default })), 'BusinessHubView');
const WorkflowsView = lazyWithRetry(() => import('./components/WorkflowsView').then(module => ({ default: module.default })), 'WorkflowsView');
const PersonasView = lazyWithRetry(() => import('./components/PersonasView').then(module => ({ default: module.default })), 'PersonasView');
const SmartMagnifierView = lazyWithRetry(() => import('./components/SmartMagnifierView').then(module => ({ default: module.SmartMagnifierView || module.default })), 'SmartMagnifierView');
import { 
  handleFirestoreError, 
  OperationType 
} from './lib/firebaseUtils';
import {
  extractLinkedOrderIdFromTask,
  isProjectAssetLinkedTask,
  resolveOrganizerOrderToggleAction,
  shouldGenerateOrganizerFulfillmentTask
} from './lib/marketOrderRules';
import { 
  Persona, 
  ChatMessage, 
  Workflow, 
  View, 
  UserProfile, 
  GlobalAiSettings, 
  Theme, 
  PersonaHistory,
  LogEntry,
  GeminiMetadata,
  Task,
  Project
} from './types';
import { 
  Cpu, 
  Settings, 
  Activity, 
  Zap, 
  Workflow as WorkflowIcon,
  Globe, 
  ChevronRight, 
  Terminal, 
  ShieldCheck, 
  Cloud,
  Loader2,
  Database,
  Layout,
  Sparkles,
  Palette,
  ImageIcon,
  Lock,
  LogOut,
  Briefcase,
  User as UserIcon,
  X,
  Trash2,
  Image,
  ShoppingBag,
  Store,
  LayoutDashboard,
  FileText,
  Calendar as CalendarIcon,
  Check,
  Copy,
  Search,
  Grid,
  Download,
  LogIn,
  Languages,
  TrendingUp,
  ArrowLeft,
  Video,
  Menu,
  PanelLeft,
  LayoutGrid,
  MousePointer,
  ZoomIn
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from './lib/utils';
import { safeStorage } from './lib/safeStorage';
import { applyRouteSeoMetadataToDom, getClientCanonicalBaseUrl, resolveLegacyPublicRedirect } from './lib/seo';
import {
  clearPendingAuthRedirect,
  consumePendingAuthRedirect,
  evaluateRouteAccess,
  isProtectedRoutePathname,
  peekPendingAuthRedirect,
  resolveHomeNavigationTarget,
  resolvePostAuthTarget,
  savePendingAuthRedirect,
  shouldPersistLastRoute,
} from './lib/routeGuard';
import { taskSyncService } from './lib/taskSyncService';
import { projectSyncService } from './lib/projectSyncService';
import { translations } from './translations';
import { PERSONAS, chatWithPersona, generateOrEditImage } from './lib/gemini';

// --- Types ---

// --- Components ---

const SidebarItem = React.memo(({ 
  icon: Icon, 
  label, 
  active, 
  onClick,
  expanded = true,
  uiMode = 'business',
  badge
}: { 
  icon: any, 
  label: string, 
  active: boolean, 
  onClick: () => void,
  expanded?: boolean,
  uiMode?: 'business' | 'creative' | 'market',
  badge?: string
}) => {
  const isLongLabel = label.length >= 19;

  return (
  <button
    onClick={onClick}
    className={cn(
      "flex w-full rounded-2xl transition-all duration-500 group relative text-left",
      expanded 
        ? "flex-row items-center gap-4 px-4 py-3.5" 
        : "flex-col items-center justify-center px-0 py-4",
      active 
        ? "bg-proton-accent/10 text-proton-accent shadow-[inset_0_0_20px_rgba(0,242,255,0.05)]"
        : "text-proton-muted hover:text-proton-text hover:bg-proton-accent/5",
    )}
    title={!expanded ? label : undefined}
  >
    <div className="relative shrink-0 w-5 h-5 flex items-center justify-center">
      <Icon size={20} className={cn("shrink-0 transition-all duration-500 group-hover:scale-110", active ? "text-proton-accent scale-110" : "group-hover:text-proton-accent")} />
      {active && (
        <div className="absolute inset-0 bg-proton-accent/20 blur-md rounded-full -z-10" />
      )}
    </div>
    
    <AnimatePresence mode="wait">
      {expanded && (
        <motion.div 
          initial={{ opacity: 0, x: -10, width: 0 }}
          animate={{ opacity: 1, x: 0, width: "auto" }}
          exit={{ opacity: 0, x: -10, width: 0 }}
          transition={{ duration: 0.3, ease: "easeInOut" }}
          className="flex items-center justify-between gap-2 flex-1 min-w-0"
        >
          <span className={cn(
            "text-xs font-bold uppercase tracking-wider transition-all duration-500",
            isLongLabel ? "whitespace-normal leading-[1.35] text-left" : "whitespace-nowrap overflow-hidden",
            active ? "text-proton-accent" : "text-proton-muted group-hover:text-proton-text"
          )}>
            {label}
          </span>
          {badge && (
            <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-proton-accent/20 text-proton-accent text-[10px] font-black uppercase tracking-widest border border-proton-accent/30 animate-pulse">
              {badge}
            </span>
          )}
        </motion.div>
      )}
    </AnimatePresence>

    {active && (
      <motion.div 
        layoutId="active-marker" 
        className="absolute left-0 w-1.5 h-6 bg-proton-accent rounded-full shadow-[0_0_15px_rgba(0,242,255,0.8)]" 
        initial={{ scaleY: 0 }}
        animate={{ scaleY: 1 }}
        transition={{ type: "spring", stiffness: 300, damping: 30 }}
      />
    )}
  </button>
  );
});

const SystemsView = ({ 
  metadata, 
  aiSettings, 
  setAiSettings, 
  isFirestoreActive,
  language = 'en'
}: { 
  metadata: GeminiMetadata | null, 
  aiSettings: GlobalAiSettings, 
  setAiSettings: Dispatch<SetStateAction<GlobalAiSettings>>,
  isFirestoreActive: boolean,
  language?: 'en' | 'ka',
  uiMode: 'business' | 'creative'
}) => {
  const t_raw = translations[language];
  const ts = t_raw.systems;
  
  const stats = [
    { label: ts.cloud_status, icon: Cloud, value: isFirestoreActive ? ts.connected : ts.offline },
    { label: ts.security, icon: ShieldCheck, value: ts.active },
    { label: ts.latency, icon: Zap, value: metadata ? `${metadata.latency}ms` : '32ms' },
    { label: ts.data_sync, icon: Database, value: ts.synchronized }
  ];

  return (
    <div className="space-y-12 animate-in fade-in slide-in-from-bottom-6 duration-700 pb-20">
      <div className="flex flex-col md:flex-row items-center justify-between gap-8 pt-4">
        <div className="space-y-3 text-center md:text-left">
          <h1 className="text-4xl md:text-6xl font-black tracking-tighter text-proton-text">
            {ts.title}
          </h1>
          <p className="text-proton-muted text-lg font-medium max-w-xl">
            {ts.description}
          </p>
        </div>
        <div className="flex items-center gap-3 px-6 py-3 bg-proton-card rounded-full border border-proton-border shadow-sm">
           <div className="w-2.5 h-2.5 rounded-full bg-green-500 animate-pulse" />
           <span className="text-xs font-bold uppercase tracking-widest text-proton-text">{ts.operational}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {stats.map((stat, i) => (
          <div key={i} className="bg-proton-card p-6 rounded-3xl border border-proton-border shadow-sm flex flex-col items-center text-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-proton-accent/10 flex items-center justify-center text-proton-accent">
               <stat.icon size={24} />
            </div>
            <div>
              <p className="text-xs font-bold text-proton-muted uppercase tracking-widest mb-1.5">{stat.label}</p>
              <p className="text-xl font-bold text-proton-text">{stat.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-12 bg-proton-card p-10 rounded-[40px] border border-proton-border shadow-lg">
           <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-8">
              <div className="space-y-4 max-w-lg">
                 <h2 className="text-3xl font-bold tracking-tight">{ts.intelligence_level}</h2>
                 <p className="text-proton-muted font-medium">{ts.intelligence_desc}</p>
              </div>
              <div className="w-full md:w-80 space-y-6">
                 <div className="flex justify-between items-center bg-proton-bg p-4 rounded-2xl border border-proton-border">
                    <span className="text-xs font-bold uppercase tracking-widest text-proton-muted">{ts.creativity_mode}</span>
                    <span className="text-lg font-bold text-proton-accent">{(aiSettings.temperature * 100).toFixed(0)}%</span>
                 </div>
                 <div className="px-2">
                    <input 
                      type="range" 
                      min="0" 
                      max="1" 
                      step="0.1" 
                      value={aiSettings.temperature}
                      onChange={(e) => setAiSettings(prev => ({ ...prev, temperature: parseFloat(e.target.value) }))}
                      className="w-full h-3 bg-proton-bg rounded-lg appearance-none cursor-pointer accent-proton-accent border border-proton-border shadow-inner"
                    />
                    <div className="flex justify-between mt-5 text-xs font-black text-proton-muted uppercase tracking-widest px-1">
                      <span>{ts.focused}</span>
                      <span>{ts.balanced}</span>
                      <span>{ts.creative}</span>
                    </div>
                 </div>
              </div>
           </div>
        </div>
      </div>
    </div>
  );
};

const DocumentationView = ({ language }: { language: 'en' | 'ka' }) => {
  const t = language === 'ka' 
    ? {
        title: "PROTON-ის შესახებ",
        subtitle: "პლატფორმის მიმოხილვა",
        governance: "სტრუქტურა",
        owner_name: "ნინო გოშთელიანი",
        dev_name: "PROTON",
        owner_label: "დამფუძნებელი",
        dev_label: "ტექ. პარტნიორი",
        owner_role: "ხედვა & სტრატეგია",
        dev_role: "არქიტექტურა & AI",
        desc: "PROTON არის ინოვაციური პლატფორმა, რომელიც შექმნილია ნინო გოშთელიანის ხედვისა და PROTON-ის ტექნოლოგიური შესაძლებლობების სინთეზით. ჩვენი მიზანია შევქმნათ მარტივი და ეფექტური ციფრული ჰაბი.",
        principles: [
          { title: "უსაფრთხოება", desc: "თქვენი მონაცემები დაცულია." },
          { title: "სიმარტივე", desc: "ყველაფერი არის გასაგები და ინტუიციური." },
          { title: "ინოვაცია", desc: "AI ტექნოლოგიების ჭკვიანი გამოყენება." }
        ],
        signatures: "დადასტურებულია",
        mission: "ჩვენი მისიაა ტექნოლოგია გავხადოთ ადამიანისთვის სასარგებლო."
      }
    : {
        title: "About PROTON",
        subtitle: "Platform Overview",
        governance: "Structure",
        owner_name: "Nino Goshteliani",
        dev_name: "PROTON",
        owner_label: "Founder",
        dev_label: "Tech Partner",
        owner_role: "Vision & Strategy",
        dev_role: "Architecture & AI",
        desc: "PROTON is an innovative platform created by the synthesis of Nino Goshteliani's vision and PROTON's technological capabilities. Our goal is to create a simple and effective digital hub.",
        principles: [
          { title: "Security", desc: "Your data is protected." },
          { title: "Simplicity", desc: "Everything is clear and intuitive." },
          { title: "Innovation", desc: "Smart use of AI technologies." }
        ],
        signatures: "Verified",
        mission: "Our mission is to make technology useful for humans."
      };

  return (
    <div className="min-h-screen bg-proton-bg p-4 md:p-12 space-y-8 animate-in fade-in duration-700 overflow-y-auto">
      {/* Simple Header */}
      <div className="border-b border-proton-border pb-6">
        <div className="flex items-center gap-2 text-proton-accent mb-2">
          <ShieldCheck size={14} />
          <span className="text-[10px] font-black uppercase tracking-widest">{t.governance}</span>
        </div>
        <h1 className="text-3xl md:text-5xl font-black tracking-tight text-proton-text uppercase">{t.title}</h1>
        <p className="text-sm md:text-base font-medium text-proton-muted mt-1">{t.subtitle}</p>
      </div>

      <div className="space-y-8">
        {/* Description Card */}
        <div className="bg-proton-accent/5 border border-proton-accent/10 rounded-3xl p-6 md:p-10">
          <p className="text-base md:text-xl text-proton-text font-medium leading-relaxed max-w-3xl">
            {t.desc}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-8">
             {t.principles.map((p, idx) => (
               <div key={idx} className="bg-proton-card/50 border border-proton-border p-5 rounded-2xl">
                 <p className="text-[10px] font-black text-proton-accent uppercase tracking-widest mb-1">{p.title}</p>
                 <p className="text-xs font-medium text-proton-muted leading-relaxed">{p.desc}</p>
               </div>
             ))}
          </div>
        </div>

        {/* Members Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-proton-card rounded-3xl border border-proton-border p-6 md:p-8 flex items-start gap-5">
            <div className="w-12 h-12 rounded-2xl bg-proton-accent/10 flex items-center justify-center text-proton-accent shrink-0">
              <UserIcon size={24} />
            </div>
            <div>
              <p className="text-[9px] font-black text-proton-accent uppercase tracking-widest mb-0.5">{t.owner_label}</p>
              <h3 className="text-xl font-black tracking-tight text-proton-text">{t.owner_name}</h3>
              <p className="text-[10px] font-bold text-proton-muted uppercase tracking-widest mt-1">{t.owner_role}</p>
            </div>
          </div>

          <div className="bg-proton-card rounded-3xl border border-proton-border p-6 md:p-8 flex items-start gap-5">
            <div className="w-12 h-12 rounded-2xl bg-proton-accent/10 flex items-center justify-center text-proton-accent shrink-0">
              <Cpu size={24} />
            </div>
            <div>
              <p className="text-[9px] font-black text-proton-accent uppercase tracking-widest mb-0.5">{t.dev_label}</p>
              <h3 className="text-xl font-black tracking-tight text-proton-text">{t.dev_name}</h3>
              <p className="text-[10px] font-bold text-proton-muted uppercase tracking-widest mt-1">{t.dev_role}</p>
            </div>
          </div>
        </div>

        <div className="text-center py-8 opacity-40">
          <p className="text-sm md:text-lg font-medium italic text-proton-muted max-w-2xl mx-auto">
            "{t.mission}"
          </p>
          <div className="mt-4 flex items-center justify-center gap-2 text-[10px] font-bold text-proton-muted uppercase tracking-widest">
            <Sparkles size={12} className="text-proton-accent" />
            {t.signatures}
          </div>
        </div>
      </div>
    </div>
  );
};





interface ImageHistoryRecord {
  id: string;
  url: string;
  prompt: string;
  ratio: string;
  style: string;
  timestamp: number;
}

const MAX_IMAGE_HISTORY_ENTRIES = 6;
const MAX_PERSISTED_URL_CHAR_LENGTH = 35000; // ~25KB max for thumbnail, strictly preventing multi-megabyte Base64 in localStorage

/**
 * Creates a lightweight canvas thumbnail data URL (max 120x120px JPEG)
 * to safely persist in localStorage without exhausting quota.
 * Typical 120px JPEG thumbnail is only ~2KB to 4KB.
 */
async function generateLightweightThumbnail(dataUrl: string, maxDim = 120, quality = 0.5): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image') || dataUrl.length <= MAX_PERSISTED_URL_CHAR_LENGTH) {
    return dataUrl;
  }
  return new Promise((resolve) => {
    try {
      if (typeof document === 'undefined') {
        resolve('');
        return;
      }
      const img = document.createElement('img');
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          let { width, height } = img;
          if (width > height) {
            if (width > maxDim) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            }
          } else {
            if (height > maxDim) {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          canvas.width = Math.max(width, 1);
          canvas.height = Math.max(height, 1);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve('');
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const thumb = canvas.toDataURL('image/jpeg', quality);
          resolve(thumb.length <= MAX_PERSISTED_URL_CHAR_LENGTH ? thumb : '');
        } catch {
          resolve('');
        }
      };
      img.onerror = () => resolve('');
      img.src = dataUrl;
    } catch {
      resolve('');
    }
  });
}

/**
 * Loads, validates, and sanitizes existing image history from localStorage.
 * Automatically migrates or discards legacy multi-megabyte Base64 payloads to free up mobile storage.
 */
function loadAndSanitizeImageHistory(): ImageHistoryRecord[] {
  try {
    const raw = localStorage.getItem('proton_image_history');
    if (!raw) return [];

    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      console.warn('[ImageView] Corrupted proton_image_history JSON detected. Safely clearing.');
      localStorage.removeItem('proton_image_history');
      return [];
    }

    if (!Array.isArray(parsed)) return [];

    let detectedOversized = false;
    const sanitized: ImageHistoryRecord[] = [];

    for (const item of parsed.slice(0, MAX_IMAGE_HISTORY_ENTRIES)) {
      if (!item || typeof item !== 'object') continue;

      const rawUrl = typeof item.url === 'string' ? item.url : '';
      const isOversized = rawUrl.length > MAX_PERSISTED_URL_CHAR_LENGTH;
      if (isOversized) {
        detectedOversized = true;
      }

      sanitized.push({
        id: String(item.id || `img-${Date.now()}`),
        // If legacy item has a massive full-res Base64 string, drop the heavy payload
        url: isOversized ? '' : rawUrl,
        prompt: String(item.prompt || ''),
        ratio: String(item.ratio || '1:1'),
        style: String(item.style || 'none'),
        timestamp: Number(item.timestamp || Date.now())
      });
    }

    // Immediately rewrite sanitized lightweight collection to free up mobile browser storage
    if (detectedOversized || parsed.length > MAX_IMAGE_HISTORY_ENTRIES) {
      try {
        localStorage.setItem('proton_image_history', JSON.stringify(sanitized));
      } catch (writeErr) {
        console.warn('[ImageView] Failed to write sanitized image history to localStorage:', writeErr);
      }
    }

    return sanitized;
  } catch (err) {
    console.warn('[ImageView] Non-fatal error initializing image history:', err);
    return [];
  }
}

/**
 * Safely persists lightweight thumbnails and metadata to localStorage.
 * Guaranteed to never crash or throw QuotaExceededError.
 */
function safePersistImageHistory(items: ImageHistoryRecord[]): void {
  try {
    const boundedPayload = items.slice(0, MAX_IMAGE_HISTORY_ENTRIES).map(item => ({
      id: item.id,
      prompt: item.prompt,
      ratio: item.ratio,
      style: item.style,
      timestamp: item.timestamp,
      url: (item.url && item.url.length <= MAX_PERSISTED_URL_CHAR_LENGTH) ? item.url : ''
    }));

    localStorage.setItem('proton_image_history', JSON.stringify(boundedPayload));
  } catch (err: any) {
    console.warn('[ImageView] Non-fatal localStorage persistence failure:', err?.name || err);
    // If quota was exceeded, retry with minimal footprint (at most 2 items without URLs)
    try {
      const minimalPayload = items.slice(0, 2).map(item => ({
        id: item.id,
        prompt: item.prompt,
        ratio: item.ratio,
        style: item.style,
        timestamp: item.timestamp,
        url: ''
      }));
      localStorage.setItem('proton_image_history', JSON.stringify(minimalPayload));
    } catch {
      // Degrade gracefully - active session in-memory state remains completely unharmed
    }
  }
}

const ImageView = ({ uiMode, isCreativeMode = true, language, isAdmin, checkAndIncrementAiQuota, onBack }: { uiMode: 'business' | 'creative', isCreativeMode?: boolean, language: 'en' | 'ka', isAdmin: boolean, checkAndIncrementAiQuota: () => Promise<boolean>, onBack?: () => void }) => {
  const isKa = language === 'ka';
  const { showToast } = useToast();
  const { createDraftListing } = useSeller();

  const [prompt, setPrompt] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [selectedRatio, setSelectedRatio] = useState<'1:1' | '16:9' | '9:16'>('1:1');
  const [selectedStyle, setSelectedStyle] = useState<string>('none');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportingDraft, setExportingDraft] = useState(false);
  const [lastCreatedListingId, setLastCreatedListingId] = useState<string | null>(null);
  
  // History state initialized with sanitized, lightweight records (never multi-megabyte base64)
  const [historyList, setHistoryList] = useState<ImageHistoryRecord[]>(() => {
    return loadAndSanitizeImageHistory();
  });

  const handleExportToMarket = async () => {
    if (!image) return;
    setExportingDraft(true);
    try {
      const title = prompt.trim().slice(0, 60) || 'AI Generated Neural Artwork';
      const description = `Neural Artwork generated in Creative Studio.\n\nPrompt: ${prompt}\nRatio: ${selectedRatio}\nStyle: ${selectedStyle}`;
      const newListing = await createDraftListing({
        title,
        description,
        images: [image],
        status: 'draft',
        price: 0,
        category: 'Digital Artwork & Design',
        listingType: 'product'
      });
      setLastCreatedListingId(newListing.id);
      showToast(
        isKa ? 'ნამუშევრის მონახაზი შეიქმნა მარკეტის მართვის ცენტრში!' : 'Draft listing created in Seller Control Center',
        'success'
      );
    } catch (err) {
      console.error("Failed to export artwork to market:", err);
      showToast(isKa ? 'შეცდომა მონახაზის შექმნისას' : 'Failed to create listing draft', 'error');
    } finally {
      setExportingDraft(false);
    }
  };

  const t = translations[language].image_studio;

  const stylePresets: Record<string, { label: string; labelGe: string; promptSuffix: string; color: string }> = {
    none: {
      label: 'None',
      labelGe: 'ორიგინალი',
      promptSuffix: '',
      color: 'border-white/10 text-white/60 hover:border-white/30'
    },
    cyberpunk: {
      label: 'Cyberpunk',
      labelGe: 'კიბერპანკი',
      promptSuffix: ', futuristic neon cyberpunk style, glowing high-tech vectors, volumetric cyberpunk illumination, atmospheric dark background',
      color: 'border-cyan-500/30 text-cyan-400 bg-cyan-500/5 hover:border-cyan-500'
    },
    ornament: {
      label: 'Georgian Ornament',
      labelGe: 'ქართული ორნამენტი',
      promptSuffix: ', traditional Georgian architectural ornament patterns, historical wood carvings design, intricate ethnic decorative motifs, high resolution',
      color: 'border-amber-500/30 text-amber-500 bg-amber-500/5 hover:border-amber-500'
    },
    render: {
      label: '3D Render',
      labelGe: '3D რენდერი',
      promptSuffix: ', highly detailed 3D digital model render, octane render, unreal engine 5, professional cinematic studio lighting, gorgeous details',
      color: 'border-purple-500/30 text-purple-400 bg-purple-500/5 hover:border-purple-500'
    },
    lineart: {
      label: 'Line Art',
      labelGe: 'ლაინ არტი',
      promptSuffix: ', elegant minimalist line art, clean vector strokes, minimalist flat vector art, aesthetic clean design, dark backdrop',
      color: 'border-emerald-500/30 text-emerald-400 bg-emerald-500/5 hover:border-emerald-500'
    },
    watercolor: {
      label: 'Watercolor',
      labelGe: 'აკვარელი',
      promptSuffix: ', soft artistic watercolor painting style, vibrant watercolor washes, expressive canvas brush strokes, highly creative illustration',
      color: 'border-pink-500/30 text-pink-400 bg-pink-500/5 hover:border-pink-500'
    }
  };

  const handleEnhancePrompt = async () => {
    if (!prompt.trim() || !isCreativeMode) return;
    
    setEnhancing(true);
    try {
      const enhancerPersona: Persona = {
        id: 'prompt_enhancer',
        name: 'Prompt Engineer',
        nameGe: 'პრომპტ ინჟინერი',
        role: 'Creative Prompt Specialist',
        description: 'AI prompt generator',
        descriptionGe: 'AI პრომპტების გენერატორი',
        avatar: '🪄',
        language: 'Mixed',
        systemInstruction: `You are an elite AI prompt engineer for image generation models. 
Your goal is to rewrite the user's short description into a detailed, creative, visually striking prompt for image generation.
Add specific lighting, background details, camera angles, or texture suggestions.
Keep the prompt in the language it was written (English or Georgian).
Return ONLY the enhanced prompt string. Do NOT include markdown blocks, quotes, or conversational explanations.`
      };

      const outcome = await chatWithPersona(
        enhancerPersona,
        `Enhance this image prompt: "${prompt}"`,
        [],
        'gemini-3.5-flash',
        false,
        true,
        0.8,
        undefined,
        language
      );

      if (outcome && outcome.text) {
        setPrompt(outcome.text.trim());
      }
    } catch (err) {
      console.error("Failed to enhance prompt:", err);
    } finally {
      setEnhancing(false);
    }
  };

  const handleGenerate = async () => {
    if (!isCreativeMode || !prompt.trim()) return;

    const permitted = await checkAndIncrementAiQuota();
    if (!permitted) return;

    setLoading(true);
    try {
      // Append style prefix if selected
      let finalPrompt = prompt.trim();
      const styleConfig = stylePresets[selectedStyle];
      if (styleConfig && styleConfig.promptSuffix) {
        finalPrompt += styleConfig.promptSuffix;
      }

      // Append aspect ratio helper
      if (selectedRatio === '16:9') {
        finalPrompt += ', 16:9 landscape aspect ratio, cinematic panoramic view';
      } else if (selectedRatio === '9:16') {
        finalPrompt += ', 9:16 vertical portrait aspect ratio, mobile optimization';
      } else {
        finalPrompt += ', 1:1 square ratio';
      }

      const result = await generateOrEditImage(finalPrompt);
      setImage(result);

      // Add to in-memory active session history (keeps full-resolution URL for current session)
      const inMemoryItem: ImageHistoryRecord = {
        id: `img-${Date.now()}`,
        url: result,
        prompt: prompt.trim(),
        ratio: selectedRatio,
        style: selectedStyle,
        timestamp: Date.now()
      };

      const updatedHistory = [inMemoryItem, ...historyList].slice(0, MAX_IMAGE_HISTORY_ENTRIES);
      setHistoryList(updatedHistory);

      // Asynchronously generate compact thumbnail (~2-4KB) and safely persist bounded payload to localStorage
      generateLightweightThumbnail(result).then((thumbUrl) => {
        const persistedItems = updatedHistory.map((item, idx) => {
          if (idx === 0) {
            return { ...item, url: thumbUrl };
          }
          return item;
        });
        safePersistImageHistory(persistedItems);
      }).catch(() => {
        safePersistImageHistory(updatedHistory);
      });

    } catch (error: any) {
      console.error(error);
      if (error?.message?.includes('PROHIBITED_CONTENT') || error?.toString().includes('PROHIBITED_CONTENT')) {
        showToast(t.safety_error, 'error');
      } else {
        showToast(t.fail_error, 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCopyPrompt = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDeleteHistoryItem = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = historyList.filter(item => item.id !== id);
    setHistoryList(updated);
    safePersistImageHistory(updated);
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {onBack && (
            <button
              onClick={onBack}
              className="p-2.5 rounded-xl border border-proton-border bg-proton-card/30 hover:bg-proton-card text-proton-muted hover:text-proton-text transition-all active:scale-95 cursor-pointer"
              title={isKa ? 'უკან' : 'Back'}
            >
              <ArrowLeft size={16} />
            </button>
          )}
          <div>
            <h2 className="text-2xl font-bold tracking-tight">{t.title}</h2>
            <p className="text-proton-muted text-sm mt-1">{t.subtitle}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column Parameters */}
        <div className="lg:col-span-5 space-y-6 bg-proton-card/30 p-6 rounded-3xl border border-proton-border shadow-sm">
          {/* Text Area Prompt with AI enhancer */}
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <label className="text-[10px] font-bold text-proton-muted uppercase tracking-widest">
                {isKa ? 'გამოსახულების აღწერა (პრომპტი)' : 'IMAGE PROMPT'}
              </label>
              <button
                type="button"
                onClick={handleEnhancePrompt}
                disabled={enhancing || !prompt.trim() || !isCreativeMode}
                className={cn(
                  "text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 transition-all hover:scale-105 active:scale-95 text-proton-accent hover:underline disabled:opacity-50"
                )}
              >
                {enhancing ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                {enhancing ? (isKa ? 'მუშავდება...' : 'Enhancing...') : (isKa ? '🪄 პრომპტის გაუმჯობესება' : '🪄 Magic Enhance')}
              </button>
            </div>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              disabled={!isCreativeMode}
              placeholder={isCreativeMode ? t.placeholder : t.offline}
              className={cn(
                "w-full bg-proton-bg border border-proton-border rounded-xl px-4 py-3 focus:outline-none focus:border-proton-accent transition-all h-32 text-sm resize-none focus:ring-1 focus:ring-proton-accent/30 shadow-inner leading-relaxed",
                !isCreativeMode && "opacity-50"
              )}
            />
          </div>

          {/* Aspect Ratio Selector */}
          <div className="space-y-3">
            <label className="text-[10px] font-bold text-proton-muted uppercase tracking-widest">
              {isKa ? 'ზომის ფორმატი' : 'ASPECT RATIO'}
            </label>
            <div className="grid grid-cols-3 gap-3 bg-proton-bg p-1 rounded-xl border border-proton-border">
              {(['1:1', '16:9', '9:16'] as const).map(ratio => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setSelectedRatio(ratio)}
                  className={cn(
                    "py-2.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all border shrink-0 flex flex-col items-center gap-1",
                    selectedRatio === ratio 
                      ? "bg-proton-accent border-proton-accent text-proton-bg font-bold shadow-[0_0_12px_rgba(0,242,255,0.2)]"
                      : "border-transparent text-proton-muted hover:text-proton-text hover:bg-white/5"
                  )}
                >
                  <span className={cn(
                    "border border-current rounded",
                    ratio === '1:1' ? "w-3 h-3" : ratio === '16:9' ? "w-4 h-2.5" : "w-2.5 h-4"
                  )} />
                  {ratio === '1:1' ? (isKa ? 'კვადრატი' : '1:1 Square') : ratio === '16:9' ? (isKa ? 'პანორამული' : '16:9 Wide') : (isKa ? 'პორტრეტი' : '9:16 Mobile')}
                </button>
              ))}
            </div>
          </div>

          {/* Style Presets */}
          <div className="space-y-3">
            <label className="text-[10px] font-bold text-proton-muted uppercase tracking-widest">
              {isKa ? 'მხატვრული სტილი' : 'ART STYLE'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(stylePresets).map(([key, value]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedStyle(key)}
                  className={cn(
                    "px-3 py-2.5 rounded-xl border text-left text-[10px] font-bold tracking-tight transition-all uppercase flex items-center justify-between",
                    selectedStyle === key 
                      ? "border-proton-accent bg-proton-accent/10 text-proton-text shadow-[0_0_10px_rgba(0,242,255,0.05)]" 
                      : value.color
                  )}
                >
                  <span>{isKa ? value.labelGe : value.label}</span>
                  {selectedStyle === key && <Check size={10} className="text-proton-accent" />}
                </button>
              ))}
            </div>
          </div>

          {/* Generate Button */}
          <button 
            onClick={handleGenerate}
            disabled={!isCreativeMode || loading || !prompt.trim()}
            className="w-full py-4 rounded-xl bg-proton-accent text-proton-bg font-bold text-sm flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50 shadow-lg shadow-proton-accent/20 mt-2"
          >
            {loading ? (
                <>
                    <Loader2 size={18} className="animate-spin" />
                    {t.generating}
                </>
            ) : (
                isCreativeMode ? (
                <>
                    <ImageIcon size={18} />
                    {t.generate_btn}
                </>
                ) : (
                <>
                    <Lock size={18} />
                    {t.limited}
                </>
                )
            )}
          </button>
        </div>

        {/* Right Column Preview */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-proton-card p-6 rounded-3xl border border-proton-border space-y-4 shadow-sm">
            <h3 className="text-xs font-black uppercase tracking-widest text-proton-muted pb-3 border-b border-white/5">
              {isKa ? 'ვიზუალური შედეგი' : 'ACTIVE VIEWPORT'}
            </h3>
            
            <div className="flex justify-center items-center bg-[#090d16] rounded-2xl border border-white/5 overflow-hidden relative min-h-[320px] sm:min-h-[420px] p-3 sm:p-4 w-full">
              {image ? (
                <div className="w-full h-full min-h-[280px] max-h-[60vh] sm:max-h-[500px] flex justify-center items-center relative overflow-hidden">
                  <div className={cn(
                    "relative max-w-full max-h-full flex justify-center items-center rounded-xl overflow-hidden border border-white/10 bg-black/40 transition-all duration-300",
                    selectedRatio === '16:9' ? 'aspect-video w-full max-w-full' : 
                    selectedRatio === '9:16' ? 'aspect-[9/16] h-full max-h-[55vh] sm:max-h-[480px] w-auto max-w-full' : 
                    'aspect-square h-full max-h-[55vh] sm:max-h-[440px] w-auto max-w-full'
                  )}>
                    <img src={image} alt="Generated" className="rounded-xl w-full h-full object-contain" referrerPolicy="no-referrer" />
                    
                    {/* Download & Export Action overlay */}
                    <div className="absolute bottom-3 right-3 flex items-center gap-2 z-10 flex-wrap justify-end">
                      <button
                        onClick={handleExportToMarket}
                        disabled={exportingDraft}
                        className="px-3 py-2.5 rounded-xl bg-purple-600/90 border border-purple-400/30 text-white font-bold text-xs hover:bg-purple-600 transition-all hover:scale-105 shadow-lg backdrop-blur-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        title={isKa ? 'ექსპორტი მარკეტზე (მონახაზის შექმნა)' : 'Export to Market as Listing Draft'}
                      >
                        {exportingDraft ? <Loader2 size={14} className="animate-spin" /> : <Store size={14} />}
                        <span className="text-[11px] uppercase tracking-wider">{isKa ? 'ექსპორტი მარკეტზე' : 'Export to Market'}</span>
                      </button>
                      <a 
                        href={image} 
                        download="proton_neural_artwork.png"
                        className="p-2.5 rounded-xl bg-black/80 border border-white/10 text-proton-text hover:bg-black transition-all hover:scale-110 shadow-lg backdrop-blur-md"
                        title={isKa ? 'ჩამოტვირთვა' : 'Download image'}
                      >
                        <Download size={14} />
                      </a>
                      <button
                        onClick={() => handleCopyPrompt(prompt, 'main')}
                        className="p-2.5 rounded-xl bg-black/80 border border-white/10 text-proton-text hover:bg-black transition-all hover:scale-110 shadow-lg backdrop-blur-md"
                        title={isKa ? 'პრომპტის კოპირება' : 'Copy prompt'}
                      >
                        {copiedId === 'main' ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center p-8 space-y-3">
                  <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center text-proton-muted mx-auto">
                    <ImageIcon size={24} />
                  </div>
                  <p className="text-xs font-bold uppercase tracking-widest text-proton-muted">
                    {isKa ? 'ელოდება გენერაციას' : 'Awaiting Render'}
                  </p>
                  <p className="text-[10px] text-white/30 max-w-xs mx-auto">
                    {isKa ? 'შეიყვანე აღწერა მარცხნივ, აირჩიე სტილი და ფორმატი და დააჭირე გენერაციას' : 'Enter prompt, customize aspect ratio and presets, then click Generate to render.'}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Gallery History Tray */}
          {historyList.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xs font-black uppercase tracking-widest text-proton-muted px-1">
                {isKa ? 'ჩემი გალერეა (ბოლო ნამუშევრები)' : 'MY CREATION ARCHIVE'}
              </h3>
              
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {historyList.map(item => (
                  <div 
                    key={item.id} 
                    onClick={() => {
                      if (item.url) setImage(item.url);
                      setPrompt(item.prompt);
                      setSelectedRatio(item.ratio as any);
                      setSelectedStyle(item.style);
                    }}
                    className="group relative bg-[#090d16] rounded-2xl border border-white/5 overflow-hidden cursor-pointer hover:border-proton-accent/30 transition-all shadow-sm"
                  >
                    {/* Thumbnail */}
                    <div className="aspect-square w-full overflow-hidden relative flex items-center justify-center bg-zinc-950">
                      {item.url ? (
                        <img src={item.url} alt="Thumbnail" className="w-full h-full object-cover transition-transform group-hover:scale-105 duration-300" referrerPolicy="no-referrer" />
                      ) : (
                        <div className="flex flex-col items-center justify-center p-2 text-center text-proton-muted">
                          <ImageIcon size={22} className="opacity-40 mb-1" />
                          <span className="text-[8px] font-mono uppercase tracking-widest line-clamp-1">{item.ratio}</span>
                        </div>
                      )}
                      
                      {/* Trash action */}
                      <button
                        onClick={(e) => handleDeleteHistoryItem(item.id, e)}
                        className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 border border-white/10 text-white/40 hover:text-red-400 hover:bg-black transition-all opacity-0 group-hover:opacity-100"
                        title={isKa ? 'წაშლა' : 'Delete'}
                      >
                        <Trash2 size={10} />
                      </button>

                      {/* Info Overlay on hover */}
                      <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black via-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity">
                        <p className="text-[9px] text-white/90 line-clamp-2 leading-normal font-medium">{item.prompt}</p>
                        <div className="flex justify-between items-center mt-1 text-[7px] font-black uppercase tracking-widest text-proton-accent/80">
                          <span>{item.ratio}</span>
                          <span>{item.style}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const FlashOverlay = ({ mode }: { mode: 'business' | 'creative' }) => (
  <motion.div 
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    exit={{ opacity: 0 }}
    className="fixed inset-0 z-[1000] pointer-events-none flex items-center justify-center"
  >
    <motion.div 
      initial={{ scale: 0.8, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ scale: 1.2, opacity: 0 }}
      className="relative"
    >
      <div className={cn(
        "px-8 py-3 rounded-2xl border-2 backdrop-blur-2xl shadow-2xl flex items-center gap-4 transition-colors duration-500",
        mode === 'business' 
          ? "bg-proton-bg/80 border-proton-accent/50 text-proton-accent shadow-proton-accent/20" 
          : "bg-white/80 border-proton-secondary/50 text-proton-secondary shadow-proton-secondary/20"
      )}>
        {mode === 'business' ? <Terminal size={24} /> : <Zap size={24} />}
        <span className="text-xl font-black uppercase tracking-[0.2em]">
          {mode === 'business' ? 'Business System Engaged' : 'Creative UX Active'}
        </span>
      </div>
      <div className={cn(
        "absolute inset-0 blur-3xl -z-10 opacity-30",
        mode === 'business' ? "bg-proton-accent" : "bg-proton-secondary"
      )} />
    </motion.div>
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 0.2 }}
      exit={{ opacity: 0 }}
      className={cn(
        "absolute inset-0",
        mode === 'business' ? "bg-proton-accent" : "bg-proton-secondary"
      )}
    />
  </motion.div>
);

const sanitizeForFirestore = (data: any): any => {
  if (data === null || data === undefined) return null;
  if (Array.isArray(data)) {
    return data.map(v => sanitizeForFirestore(v));
  }
  if (typeof data === 'object' && !(data instanceof Date)) {
    const newObj: any = {};
    for (const key in data) {
      const val = data[key];
      if (val !== undefined) {
        newObj[key] = sanitizeForFirestore(val);
      }
    }
    return newObj;
  }
  return data;
};

interface MobileNavItemProps {
  id: string;
  icon: React.ElementType;
  label: string;
  isActive: boolean;
  onClick: (id: string) => void;
}

const MobileNavItem = React.memo(({ id, icon: Icon, label, isActive, onClick }: MobileNavItemProps) => {
  const handleClick = useCallback(() => {
    onClick(id);
  }, [id, onClick]);

  return (
    <button
      onClick={handleClick}
      aria-label={label}
      className={cn(
        "flex flex-col items-center justify-center gap-1 w-full h-full min-h-[44px] min-w-[44px] transition-all duration-300 relative cursor-pointer",
        isActive ? "text-proton-accent" : "text-proton-muted"
      )}
    >
      <Icon size={18} className={cn(isActive && "animate-pulse")} />
      <span className="text-[10px] font-sans font-bold uppercase tracking-wider">{label}</span>
      {isActive && (
        <motion.div 
          initial={{ scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 1, opacity: 1 }}
          exit={{ scaleX: 0, opacity: 0 }}
          className="absolute -top-px left-1/2 -translate-x-1/2 w-8 h-0.5 bg-proton-accent shadow-[0_0_8px_rgba(0,242,255,0.8)]"
        />
      )}
    </button>
  );
});
MobileNavItem.displayName = 'MobileNavItem';

interface MobileBottomNavProps {
  isAuthenticated?: boolean;
  isMobileNavVisible: boolean;
  isMobileControlOpen: boolean;
  activeView: View;
  currentPath: string;
  language: string;
  setIsMobileControlOpen: React.Dispatch<React.SetStateAction<boolean>>;
  handleViewChange: (view: View) => void;
  isSuppressedByOverlay?: boolean;
}

const MobileBottomNav = React.memo(({
  isAuthenticated = true,
  isMobileNavVisible,
  isMobileControlOpen,
  activeView,
  currentPath,
  language,
  setIsMobileControlOpen,
  handleViewChange,
  isSuppressedByOverlay = false,
}: MobileBottomNavProps) => {
  const navItems = useMemo(() => [
    { id: 'dashboard', icon: LayoutDashboard, label: language === 'ka' ? 'მთავარი' : 'Home' },
    { id: 'creative-studio', icon: Palette, label: language === 'ka' ? 'კრეატივი' : 'Creative' },
    { id: 'market-hub', icon: ShoppingBag, label: language === 'ka' ? 'მარკეტი' : 'Market' },
    { id: 'control-hub', icon: Settings, label: language === 'ka' ? 'მართვა' : 'Control' },
  ], [language]);

  const activeStates = useMemo(() => ({
    dashboard: activeView === 'dashboard' || currentPath === '/' || currentPath === '/dashboard',
    'creative-studio': ['creative-studio', 'image', 'copywriting', 'translator', 'personas', 'blueprints', 'clips'].includes(activeView) ||
      ['/creative-studio', '/studio', '/copywriting', '/translator', '/personas', '/blueprints', '/clips', '/reels'].some(path => currentPath.startsWith(path)),
    'market-hub': ['market-hub', 'market', 'commercial'].includes(activeView) ||
      ['/market-hub', '/market', '/commercial'].some(path => currentPath.startsWith(path)),
    'control-hub': isMobileControlOpen || ['profile', 'settings', 'organizer', 'business-hub', 'compute', 'documentation', 'magnifier'].includes(activeView) ||
      ['/profile', '/settings', '/organizer', '/business-hub', '/business', '/compute', '/documentation', '/magnifier'].some(path => currentPath.startsWith(path)),
  }), [activeView, currentPath, isMobileControlOpen]);

  const handleItemClick = useCallback((id: string) => {
    if (id === 'control-hub') {
      setIsMobileControlOpen(prev => !prev);
    } else {
      setIsMobileControlOpen(false);
      handleViewChange(id as View);
    }
  }, [setIsMobileControlOpen, handleViewChange]);

  if (!isAuthenticated) {
    return null;
  }

  const isVisible = !isSuppressedByOverlay && (isMobileNavVisible || isMobileControlOpen || activeView === 'clips' || activeView === 'personas' || (activeView as string) === 'market-hub' || (activeView as string) === 'translator');

  return (
    <nav 
      aria-label={language === 'ka' ? 'საერთო მობილური ნავიგაცია' : 'Primary mobile navigation'}
      aria-hidden={!isVisible}
      className={cn(
        "md:hidden fixed bottom-0 left-0 right-0 h-[calc(4rem+env(safe-area-inset-bottom,0px))] pb-[env(safe-area-inset-bottom,0px)] bg-proton-card/98 backdrop-blur-md border-t border-proton-border z-50 flex items-center justify-around px-2 shadow-2xl transition-all duration-300 ease-in-out",
        isVisible
          ? "translate-y-0 opacity-100 pointer-events-auto"
          : "translate-y-full opacity-0 pointer-events-none"
      )}
    >
      {navItems.map((item) => (
        <MobileNavItem
          key={item.id}
          id={item.id}
          icon={item.icon}
          label={item.label}
          isActive={!!activeStates[item.id as keyof typeof activeStates]}
          onClick={handleItemClick}
        />
      ))}
    </nav>
  );
});
MobileBottomNav.displayName = 'MobileBottomNav';

export default function App() {
  const { user, loading: authLoading, initialized: authInitialized, logout } = useAuth();
  const { showToast } = useToast();
  const { language, setLanguage } = useLanguage();
  const systemHealth = useSystemHealth(language);

  const [viewportWidth, setViewportWidth] = useState(() => typeof window !== 'undefined' ? window.innerWidth : 1024);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handleResize = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setViewportWidth(window.innerWidth);
      }, 150);
    };
    window.addEventListener('resize', handleResize);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleAutoSimulated = () => {
      try {
        const saved = localStorage.getItem('proton_ai_settings');
        if (saved) {
          const parsed = JSON.parse(saved);
          setAiSettings(parsed);
          showToast(
            language === 'ka'
              ? '💡 კვოტა ამოიწურა. სისტემა ავტომატურად გადაერთო საცდელ რეჟიმზე შეუფერხებელი მუშაობისთვის!'
              : '💡 Quota reached. Automatically switched to Simulation Mode to ensure seamless operations!',
            'warning'
          );
        }
      } catch (e) {
        console.warn("Failed to sync auto-simulated settings in UI", e);
      }
    };
    window.addEventListener('proton_ai_settings_auto_simulated', handleAutoSimulated);
    return () => {
      window.removeEventListener('proton_ai_settings_auto_simulated', handleAutoSimulated);
    };
  }, [showToast, language]);

  const location = useLocation();
  const navigate = useNavigate();

  const [uiMode, setUiMode] = useState<'business' | 'creative' | 'market'>(() => {
    try {
      return (safeStorage.get('proton_ui_mode') as 'business' | 'creative' | 'market') || 'business';
    } catch { return 'business'; }
  });
  const [organizerInitialViewMode, setOrganizerInitialViewMode] = useState<'today' | 'plan' | 'projects' | 'focus' | undefined>(undefined);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [isControlExpanded, setIsControlExpanded] = useState(false);
  const [isMobileControlOpen, setIsMobileControlOpen] = useState(false);
  const [isMobileNavDrawerOpen, setIsMobileNavDrawerOpen] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [isMarketOverlayOpen, setIsMarketOverlayOpen] = useState(false);

  const handleModeChange = (newMode: 'business' | 'creative' | 'market', targetView?: View) => {
    const getViewPath = (v: View): string => {
      switch (v) {
        case 'landing': return '/';
        case 'clips': return '/clips';
        case 'translator': return '/translator';
        case 'creative-studio': return '/creative-studio';
        case 'image': return '/image';
        case 'copywriting': return '/copywriting';
        case 'market-hub': return '/market-hub';
        case 'market': return '/market-hub';
        case 'personas': return '/personas';
        case 'blueprints': return '/blueprints';
        case 'organizer': return '/organizer';
        case 'finance': return '/dashboard';
        case 'business-hub': return '/business-hub';
        case 'compute': return '/compute';
        case 'profile': return '/profile';
        case 'settings': return '/settings';
        case 'documentation': return '/documentation';
        case 'commercial': return '/commercial';
        case 'magnifier': return '/magnifier';
        case 'dashboard':
        default:
          return '/dashboard';
      }
    };

    if (!user) {
      const candidateView: View = targetView || (newMode === 'market' ? 'market-hub' : newMode === 'creative' ? 'creative-studio' : 'dashboard');
      const candidatePath = getViewPath(candidateView);
      if (isProtectedRoutePathname(candidatePath)) {
        savePendingAuthRedirect(candidatePath);
        openAuthModal('login');
        return;
      }
    }

    if (newMode === uiMode) {
      if (targetView) {
        navigate(getViewPath(targetView));
      }
      return;
    }
    setIsTransitioning(true);
    setUiMode(newMode);
    
    // settings, profile, documentation are shared tools across all modes
    const isSharedToolPath = 
      location.pathname.startsWith('/profile') || 
      location.pathname.startsWith('/settings') || 
      location.pathname.startsWith('/documentation');

    if (!isSharedToolPath) {
      if (targetView) {
        navigate(getViewPath(targetView));
      } else if (newMode === 'market') {
        navigate('/market-hub');
      } else if (newMode === 'creative') {
        navigate('/creative-studio');
      } else {
        navigate('/dashboard');
      }
    }

    setTimeout(() => setIsTransitioning(false), 2000);
  };



  // Helper mapping pathnames to specific Views
  const getActiveViewFromPathname = React.useCallback((pathname: string): View => {
    if (pathname === '/') return 'landing';
    if (pathname === '/u' || pathname.startsWith('/u/')) return 'public-profile';
    if (pathname.startsWith('/clips')) return 'clips';
    if (pathname.startsWith('/reels')) return 'clips';
    if (pathname.startsWith('/creative-studio')) return 'creative-studio';
    if (pathname.startsWith('/image')) return 'image';
    if (pathname.startsWith('/copywriting')) return 'copywriting';
    if (pathname.startsWith('/translator')) return 'translator';
    if (pathname.startsWith('/market-hub')) return 'market-hub';
    if (pathname.startsWith('/market')) return 'market-hub';
    if (pathname.startsWith('/personas')) return 'personas';
    if (pathname.startsWith('/blueprints')) return 'blueprints';
    if (pathname.startsWith('/organizer')) return 'organizer';
    if (pathname.startsWith('/finance')) return 'dashboard';
    if (pathname.startsWith('/business-hub')) return 'business-hub';
    if (pathname.startsWith('/business')) return 'business-hub';
    if (pathname.startsWith('/compute')) return 'compute';
    if (pathname.startsWith('/profile')) return 'profile';
    if (pathname.startsWith('/settings')) return 'settings';
    if (pathname.startsWith('/documentation')) return 'documentation';
    if (pathname.startsWith('/commercial')) return 'commercial';
    if (pathname.startsWith('/magnifier')) return 'magnifier';
    return 'dashboard';
  }, []);

  const activeView = getActiveViewFromPathname(location.pathname);

  // Helper mapping view to router pathnames
  const getPathnameFromView = React.useCallback((view: View): string => {
    switch (view) {
      case 'landing': return '/';
      case 'clips': return '/clips';
      case 'creative-studio': return '/creative-studio';
      case 'image': return '/image';
      case 'copywriting': return '/copywriting';
      case 'translator': return '/translator';
      case 'market-hub': return '/market-hub';
      case 'market': return '/market-hub';
      case 'personas': return '/personas';
      case 'blueprints': return '/blueprints';
      case 'organizer': return '/organizer';
      case 'finance': return '/dashboard';
      case 'business-hub': return '/business-hub';
      case 'compute': return '/compute';
      case 'profile': return '/profile';
      case 'settings': return '/settings';
      case 'documentation': return '/documentation';
      case 'commercial': return '/commercial';
      case 'magnifier': return '/magnifier';
      case 'dashboard':
      default:
        return '/dashboard';
    }
  }, []);

  const setActiveView = React.useCallback((view: View) => {
    navigate(getPathnameFromView(view));
  }, [navigate, getPathnameFromView]);

  const handleOpenOrganizerFocus = useCallback(() => {
    setOrganizerInitialViewMode('focus');
    handleModeChange('business', 'organizer');
    setActiveView('organizer');
  }, [handleModeChange, setActiveView]);

  // Synchronize persona ID from deep-linking URL (/personas/:id) & auto-redirect disabled or legacy routes
  useEffect(() => {
    const legacyTarget = resolveLegacyPublicRedirect(`${location.pathname}${location.search}${location.hash}`);
    if (legacyTarget) {
      navigate(legacyTarget, { replace: true });
      return;
    }
    if (authInitialized && user && location.pathname.startsWith('/finance')) {
      navigate('/dashboard', { replace: true });
    }
  }, [authInitialized, user, location.pathname, location.search, location.hash, navigate]);

  // Route Persistence: Save last valid non-root route to sessionStorage for authenticated users only
  useEffect(() => {
    if (!authInitialized) return;
    if (shouldPersistLastRoute(location.pathname, Boolean(user))) {
      try {
        sessionStorage.setItem('proton_last_route', location.pathname);
      } catch (e) {
        // Fallback for sandboxed storage environments
      }
    }
  }, [authInitialized, user, location.pathname]);

  const justSignedOutRef = useRef(false);

  const [showAuth, setShowAuth] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const openAuthModal = useCallback((mode: 'login' | 'signup' = 'login') => {
    setAuthMode(mode);
    setShowAuth(true);
  }, []);
  const closeAuthModal = useCallback(() => {
    if (!user && !auth.currentUser) {
      clearPendingAuthRedirect();
    }
    setShowAuth(false);
  }, [user]);

  const routeAccess = useMemo(
    () =>
      evaluateRouteAccess({
        pathname: location.pathname,
        search: location.search,
        hash: location.hash,
        authInitialized,
        isAuthenticated: Boolean(user),
      }),
    [location.pathname, location.search, location.hash, authInitialized, user]
  );

  // Enforce Auth Guard, preserve intended URL across login, and restore post-auth destination
  useEffect(() => {
    if (!authInitialized) return;

    if (user) {
      justSignedOutRef.current = false;
      const pendingTarget = consumePendingAuthRedirect();
      if (pendingTarget) {
        navigate(pendingTarget, { replace: true });
        return;
      }

      if (location.pathname === '/') {
        let lastRoute: string | null = null;
        try {
          lastRoute = sessionStorage.getItem('proton_last_route');
        } catch (e) {
          lastRoute = null;
        }
        const targetRoute = resolvePostAuthTarget({ lastRoute });
        navigate(targetRoute, { replace: true });
      }
      return;
    }

    if (routeAccess.status === 'redirect_auth') {
      if (justSignedOutRef.current) {
        justSignedOutRef.current = false;
        clearPendingAuthRedirect();
        navigate('/', { replace: true });
        return;
      }
      if (routeAccess.intendedUrl) {
        savePendingAuthRedirect(routeAccess.intendedUrl);
      }
      openAuthModal('login');
      navigate('/', { replace: true });
    }
  }, [
    authInitialized,
    user,
    location.pathname,
    routeAccess.status,
    routeAccess.intendedUrl,
    navigate,
    openAuthModal,
  ]);

  // Scroll main container & window to top on view changes with layout safety and multi-stage timing
  useEffect(() => {
    // Reset window scrolling
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;

    const el = document.getElementById('main-scroll-container');
    if (el) {
      el.scrollTop = 0;
      // Multi-stage backup resets for layout/animation changes
      const t1 = setTimeout(() => { el.scrollTop = 0; }, 50);
      const t2 = setTimeout(() => { el.scrollTop = 0; }, 150);
      const t3 = setTimeout(() => { el.scrollTop = 0; }, 300);
      const t4 = setTimeout(() => { el.scrollTop = 0; }, 500);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
        clearTimeout(t3);
        clearTimeout(t4);
      };
    }
  }, [activeView]);

  // Route-based SEO, canonical URL, dynamic meta robots, and consent-gated GA4 SPA pageview updates
  useEffect(() => {
    const seo = applyRouteSeoMetadataToDom({
      pathname: location.pathname,
      search: location.search,
      language: language === 'ka' ? 'ka' : 'en',
      baseUrl: getClientCanonicalBaseUrl(),
    });
    trackPageView({
      pathname: location.pathname,
      search: location.search,
      title: seo?.title || (typeof document !== 'undefined' ? document.title : undefined),
    });
  }, [location.pathname, location.search, language]);

  // Mobile Navigation scroll-direction & delta visibility tracker
  const [isMobileNavVisible, setIsMobileNavVisible] = useState(true);
  const mainScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lastScrollTopRef = useRef<number>(0);

  // Custom touch-driven pull-to-refresh for #main-scroll-container
  const [pullDistance, setPullDistance] = useState<number>(0);
  const [isPullRefreshing, setIsPullRefreshing] = useState<boolean>(false);
  const touchStartYRef = useRef<number | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const isPullTrackingRef = useRef<boolean>(false);

  useEffect(() => {
    // Skip pull-to-refresh if active view is clips, personas, or magnifier (they manage their own gestures / scroll modes)
    if (activeView === 'clips' || activeView === 'personas' || activeView === 'magnifier') {
      setPullDistance(0);
      return;
    }

    const container = mainScrollContainerRef.current || document.getElementById('main-scroll-container');
    if (!container) return;

    const handleTouchStart = (e: TouchEvent) => {
      if (isPullRefreshing) return;
      // Only initiate gesture tracking if container is at the very top (scrollTop <= 2)
      if (container.scrollTop <= 2) {
        touchStartYRef.current = e.touches[0].clientY;
        touchStartXRef.current = e.touches[0].clientX;
        isPullTrackingRef.current = true;
      } else {
        touchStartYRef.current = null;
        touchStartXRef.current = null;
        isPullTrackingRef.current = false;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!isPullTrackingRef.current || touchStartYRef.current === null || isPullRefreshing) return;
      
      // If user has scrolled down into the page, immediately abort pull tracking
      if (container.scrollTop > 2) {
        touchStartYRef.current = null;
        touchStartXRef.current = null;
        isPullTrackingRef.current = false;
        setPullDistance(0);
        return;
      }

      const currentY = e.touches[0].clientY;
      const currentX = e.touches[0].clientX;
      const deltaY = currentY - touchStartYRef.current;
      const deltaX = currentX - (touchStartXRef.current ?? currentX);

      // Only engage if downward pull and vertical movement dominates horizontal
      if (deltaY > 0 && Math.abs(deltaY) > Math.abs(deltaX)) {
        // Damped pull physics curve capped at 100px
        const damped = Math.min(100, Math.pow(deltaY, 0.82));
        setPullDistance(damped);
      } else {
        setPullDistance(0);
      }
    };

    const handleTouchEnd = () => {
      if (!isPullTrackingRef.current || touchStartYRef.current === null) {
        setPullDistance(0);
        return;
      }

      touchStartYRef.current = null;
      touchStartXRef.current = null;
      isPullTrackingRef.current = false;

      // Threshold is 70px
      setPullDistance((currentPull) => {
        if (currentPull >= 70 && !isPullRefreshing) {
          setIsPullRefreshing(true);
          setTimeout(() => {
            window.location.reload();
          }, 350);
          return 75; // Hold at active threshold while reload executes
        }
        return 0;
      });
    };

    const handleTouchCancel = () => {
      touchStartYRef.current = null;
      touchStartXRef.current = null;
      isPullTrackingRef.current = false;
      setPullDistance(0);
    };

    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    container.addEventListener('touchmove', handleTouchMove, { passive: true });
    container.addEventListener('touchend', handleTouchEnd, { passive: true });
    container.addEventListener('touchcancel', handleTouchCancel, { passive: true });

    return () => {
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
      container.removeEventListener('touchcancel', handleTouchCancel);
    };
  }, [activeView, isPullRefreshing]);

  // FIX A: Direction-aware scroll listener with delta threshold for Mobile Bottom Navigation
  useEffect(() => {
    // When changing routes or views, ensure mobile nav is promptly visible and reset scroll tracker
    setIsMobileNavVisible(true);
    lastScrollTopRef.current = 0;

    const container = mainScrollContainerRef.current || document.getElementById('main-scroll-container');
    if (!container) return;

    // SCROLL DELTA THRESHOLD:
    // Ignore micro-fluctuations (< 10px) to prevent flickering on touch gestures and iOS bounce
    const SCROLL_DELTA_THRESHOLD = 10;
    // TOP SAFE ZONE:
    // Bottom nav must always be visible near the top of the page
    const TOP_SAFE_ZONE = 20;

    let ticking = false;

    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const currentScrollTop = container.scrollTop;
          const prevScrollTop = lastScrollTopRef.current;
          const delta = currentScrollTop - prevScrollTop;

          // 1. At or near page top: always visible
          if (currentScrollTop <= TOP_SAFE_ZONE) {
            setIsMobileNavVisible(true);
            lastScrollTopRef.current = Math.max(0, currentScrollTop);
            ticking = false;
            return;
          }

          // 2. Ignore micro-movements within threshold
          if (Math.abs(delta) < SCROLL_DELTA_THRESHOLD) {
            ticking = false;
            return;
          }

          // 3. Downward scroll: hide bottom navigation to maximize view space
          if (delta > 0 && currentScrollTop > TOP_SAFE_ZONE) {
            setIsMobileNavVisible(false);
          }
          // 4. Upward scroll: show bottom navigation promptly without needing to reach page top
          else if (delta < 0) {
            setIsMobileNavVisible(true);
          }

          lastScrollTopRef.current = currentScrollTop;
          ticking = false;
        });
        ticking = true;
      }
    };

    container.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      container.removeEventListener('scroll', handleScroll);
    };
  }, [activeView]);

  // FIX B: Mobile Overlay Background Scroll Lock
  // Locks the background scroll container (#main-scroll-container) and document elements
  // whenever Mobile Nav Drawer or Mobile Control Hub popover is open.
  const isAnyMobileOverlayOpen = isMobileNavDrawerOpen || isMobileControlOpen;

  useEffect(() => {
    if (!isAnyMobileOverlayOpen) return;

    const container = mainScrollContainerRef.current || document.getElementById('main-scroll-container');
    const prevContainerOverflow = container ? container.style.overflow : '';
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;

    if (container) {
      container.style.overflow = 'hidden';
    }
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    return () => {
      if (container) {
        container.style.overflow = prevContainerOverflow;
      }
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [isAnyMobileOverlayOpen]);

  // Responsive safeguard: auto-close mobile overlays if viewport expands to desktop size (>= 768px)
  useEffect(() => {
    if (viewportWidth >= 768) {
      if (isMobileNavDrawerOpen) setIsMobileNavDrawerOpen(false);
      if (isMobileControlOpen) setIsMobileControlOpen(false);
    }
  }, [viewportWidth, isMobileNavDrawerOpen, isMobileControlOpen]);

  // Prevent competing document-level vertical scrollbar when in the app shell (Organizer & workspace views)
  useEffect(() => {
    if (activeView !== 'landing') {
      const prevHtmlOverflow = document.documentElement.style.overflow;
      const prevBodyOverflow = document.body.style.overflow;
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      return () => {
        document.documentElement.style.overflow = prevHtmlOverflow;
        document.body.style.overflow = prevBodyOverflow;
      };
    }
  }, [activeView]);
  
  // Accessibility Focus Trap & Escape key handling (FINDING-MOB-03)
  const mobileNavDrawerRef = useFocusTrap<HTMLDivElement>({
    isOpen: isMobileNavDrawerOpen,
    onClose: () => setIsMobileNavDrawerOpen(false),
    autoFocus: true,
  });

  const mobileControlHubRef = useFocusTrap<HTMLDivElement>({
    isOpen: isMobileControlOpen,
    onClose: () => setIsMobileControlOpen(false),
    autoFocus: true,
  });

  const [lastGeminiMetadata, setLastGeminiMetadata] = useState<GeminiMetadata | null>(null);
  const [isCreativeMode, setIsCreativeMode] = useState<boolean>(false);

  useEffect(() => {
    const configRef = doc(db, 'system', 'config');
    const unsubscribe = onSnapshot(configRef, (snapshot) => {
      setIsFirestoreActive(true);
      if (snapshot.exists()) {
        setIsCreativeMode(snapshot.data().isCreativeMode ?? false);
      } else {
        setIsCreativeMode(false);
      }
    }, (error) => {
      setIsCreativeMode(false);
      if (error.code === 'unavailable' || error.message?.includes('offline')) {
        setIsFirestoreActive(false);
      }
    });
    return () => unsubscribe();
  }, []);

  const [isFirestoreActive, setIsFirestoreActive] = useState(() => typeof window !== 'undefined' ? window.navigator.onLine : true);

  useEffect(() => {
    const handleOnline = () => setIsFirestoreActive(true);
    const handleOffline = () => setIsFirestoreActive(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Offline-to-Online Data Reconciliation Effect
  useEffect(() => {
    if (isFirestoreActive && user) {
      try {
        const rawLocalTasks = safeStorage.get('proton_tasks');
        if (rawLocalTasks) {
          const localTasks: Task[] = JSON.parse(rawLocalTasks);
          if (Array.isArray(localTasks) && localTasks.length > 0) {
            localTasks.forEach(task => {
              if (task.id) {
                const docRef = doc(db, 'users', user.uid, 'tasks', task.id);
                setDoc(docRef, sanitizeForFirestore(task), { merge: true }).catch(err => {
                  console.warn("[Offline Reconciliation] Task sync deferred for:", task.id, err);
                });
              }
            });
          }
        }
      } catch (e) {
        console.warn("[Offline Reconciliation] Error during safeStorage task sync:", e);
      }
    }
  }, [isFirestoreActive, user]);
  const [showOptimizationModal, setShowOptimizationModal] = useState(false);
  const [showBetaModal, setShowBetaModal] = useState(false);
  const [isSafeMode, setIsSafeMode] = useState(false);
  const [selectedPersonaId, setSelectedPersonaId] = useState<string | null>(null);

  // Removed blocked paths restriction to allow seamless access to all integrated views

  useEffect(() => {
    if (isTransitioning) return;
    if (location.pathname.startsWith('/market-hub') || location.pathname.startsWith('/market')) {
      if (uiMode !== 'market') {
        setUiMode('market');
      }
    } else if (
      location.pathname.startsWith('/creative-studio') ||
      location.pathname.startsWith('/image') ||
      location.pathname.startsWith('/copywriting') ||
      location.pathname.startsWith('/translator') ||
      location.pathname.startsWith('/studio')
    ) {
      if (uiMode !== 'creative') {
        setUiMode('creative');
      }
    } else if (
      location.pathname.startsWith('/organizer') || 
      location.pathname.startsWith('/blueprints') ||
      location.pathname.startsWith('/finance') ||
      location.pathname.startsWith('/compute') ||
      location.pathname.startsWith('/device') ||
      location.pathname.startsWith('/commercial')
    ) {
      if (uiMode !== 'business') {
        setUiMode('business');
      }
    }
  }, [location.pathname, uiMode, isTransitioning]);

  // Desktop Sidebar Display Modes:
  // 1. 'expanded' (full ~280px, icons + labels)
  // 2. 'compact' (icons only ~80px)
  // 3. 'hover' (expand on hover: idle at ~80px, expands to ~280px on cursor hover / keyboard focus)
  type SidebarDisplayMode = 'expanded' | 'compact' | 'hover';

  const [sidebarDisplayMode, setSidebarDisplayMode] = useState<SidebarDisplayMode>(() => {
    const savedMode = safeStorage.get('proton_sidebar_mode') as SidebarDisplayMode | null;
    if (savedMode && (savedMode === 'expanded' || savedMode === 'compact' || savedMode === 'hover')) {
      return savedMode;
    }
    const savedOpen = safeStorage.get('proton_sidebar_open');
    if (savedOpen === 'false') return 'compact';
    return 'expanded';
  });

  const [isSidebarHovered, setIsSidebarHovered] = useState(false);

  // Effective expanded state: true when explicitly 'expanded', or when 'hover' mode is active and cursor is over sidebar
  const isEffectiveExpanded = sidebarDisplayMode === 'expanded' || (sidebarDisplayMode === 'hover' && isSidebarHovered);
  const isSidebarExpanded = isEffectiveExpanded;
  const isSidebarOpen = true;

  const setIsSidebarOpen = useCallback((openOrFn: boolean | ((prev: boolean) => boolean)) => {
    setSidebarDisplayMode(prevMode => {
      const currentIsOpen = prevMode === 'expanded';
      const nextIsOpen = typeof openOrFn === 'function' ? openOrFn(currentIsOpen) : openOrFn;
      return nextIsOpen ? 'expanded' : 'compact';
    });
    setIsSidebarHovered(false);
  }, []);

  const isModeActive = useCallback((mode: SidebarDisplayMode) => {
    return sidebarDisplayMode === mode;
  }, [sidebarDisplayMode]);

  useEffect(() => {
    if (typeof window !== 'undefined' && viewportWidth >= 768) {
      safeStorage.set('proton_sidebar_mode', sidebarDisplayMode);
      safeStorage.set('proton_sidebar_open', (sidebarDisplayMode === 'expanded').toString());
    }
  }, [sidebarDisplayMode, viewportWidth]);

  const handleViewChange = React.useCallback((view: View, personaId?: string) => {
    if (view === 'finance') {
      if (!user) {
        savePendingAuthRedirect('/dashboard');
        openAuthModal('login');
        return;
      }
      setActiveView('dashboard');
      return;
    }

    const targetPath = getPathnameFromView(view);
    if (!user && isProtectedRoutePathname(targetPath)) {
      savePendingAuthRedirect(targetPath);
      openAuthModal('login');
      return;
    }

    if (view === 'market-hub' || view === 'market') {
      setUiMode('market');
    } else if (view === 'image' || view === 'translator' || view === 'creative-studio' || view === 'copywriting') {
      setUiMode('creative');
    } else if (
      view === 'organizer' || 
      view === 'blueprints' || 
      view === 'commercial' || 
      view === 'compute' || 
      view === 'business-hub' ||
      view === 'magnifier'
    ) {
      setUiMode('business');
    }

    const isUserAdmin = (auth.currentUser?.email === 'devdarianib@gmail.com' || userProfile?.role === 'admin');
    const isCreativeActive = isCreativeMode || isUserAdmin;
    if (!isCreativeActive && !isSafeMode && (view === 'compute')) {
      setShowOptimizationModal(true);
      return;
    }
    
    setActiveView(view);

    if (view === 'magnifier') {
      setIsMobileControlOpen(false);
    }

    if (viewportWidth < 768) {
      setIsSidebarOpen(false);
    } else if (sidebarDisplayMode === 'hover') {
      setIsSidebarHovered(false);
    }
  }, [user, isCreativeMode, isSafeMode, navigate, setActiveView, getPathnameFromView, openAuthModal, uiMode, viewportWidth, sidebarDisplayMode, setIsSidebarOpen]);
  const [cookieBannerPrivacyOpen, setCookieBannerPrivacyOpen] = useState(false);
  const [cookiePreferencesOpen, setCookiePreferencesOpen] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);

  const [hasVisitedMarketHub, setHasVisitedMarketHub] = useState(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.pathname;
      return p === '/market-hub' || p.startsWith('/market') || p.startsWith('/commercial');
    }
    return false;
  });
  const [hasVisitedTranslator, setHasVisitedTranslator] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.location.pathname.startsWith('/translator');
    }
    return false;
  });

  useEffect(() => {
    if (activeView === 'market-hub' || activeView === 'market' || activeView === 'commercial') {
      setHasVisitedMarketHub(true);
    }
    if (activeView === 'translator') {
      setHasVisitedTranslator(true);
    }
  }, [activeView]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Toggle logs with Ctrl + Shift + L
      if (e.ctrlKey && e.shiftKey && e.key.toUpperCase() === 'L') {
        e.preventDefault();
        setShowLogs(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const addLog = React.useCallback((type: LogEntry['type'], message: string, details?: any) => {
    const newLog: LogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      type,
      message,
      timestamp: Date.now(),
      data: details
    };
    setLogs(prev => [newLog, ...prev].slice(0, 100));

    // Hybrid database routing: High-frequency operational logs run through Supabase
    if (isSupabaseConfigured()) {
      Promise.resolve(
        supabase.from('operational_logs').insert([{
          id: newLog.id,
          type: newLog.type,
          message: newLog.message,
          timestamp: newLog.timestamp,
          data: newLog.data ? (typeof newLog.data === 'string' ? newLog.data : JSON.stringify(newLog.data)) : null
        }])
      ).then(({ error }) => {
        if (error) {
          console.warn("[HYBRID DB] Operational log failed to sync to Supabase:", error.message);
        }
      }).catch((err: any) => {
        console.warn("[HYBRID DB] Catch-all: Supabase request error:", err?.message || err);
      });
    }
  }, []);

  const trackFirestore = useCallback(async <T,>(
    promise: Promise<T>, 
    operationType: OperationType | string = 'write', 
    path: string | null = null
  ): Promise<T> => {
    try {
      setIsFirestoreActive(true);
      return await promise;
    } catch (error: any) {
      if (error.code === 'unavailable' || error.message?.includes('offline')) {
        setIsFirestoreActive(false);
      }
      handleFirestoreError(error, operationType, path, addLog);
      throw error;
    }
  }, [addLog]);

  const [userProfile, setUserProfile] = useState<UserProfile>(() => {
    const defaultProfile: UserProfile = {
      name: 'Proton Member',
      email: '',
      language: 'en',
      region: 'Tbilisi',
      preferredCurrency: 'USD',
      notifications: true,
      role: 'Proton Member',
      phoneNumber: '',
      id: 'default-user',
      avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=Proton',
      showCommercialHub: false
    };
    try {
      const saved = safeStorage.get('user-profile');
      if (saved) {
        const parsed = JSON.parse(saved);
        // Ensure language is valid
        if (parsed.language !== 'en' && parsed.language !== 'ka') {
          parsed.language = 'en';
        }
        const rawCurrency = typeof parsed.preferredCurrency === 'string' ? parsed.preferredCurrency.trim().toUpperCase() : '';
        const validCurrencies = ['USD', 'EUR', 'GEL', 'GBP', 'JPY', 'CNY'];
        parsed.preferredCurrency = validCurrencies.includes(rawCurrency) ? rawCurrency : 'USD';
        return { ...defaultProfile, ...parsed };
      }
    } catch {
      // Return default on error
    }
    return defaultProfile;
  });

  const handleUpdateUserProfile = useCallback((updates: Partial<UserProfile>) => {
    setUserProfile(prev => ({
      ...prev,
      ...updates
    }));
  }, []);

  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return (safeStorage.get('proton_theme') as Theme) || 'auto';
    } catch { return 'auto'; }
  });

  const [isSystemDark, setIsSystemDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const updateScheme = (e: MediaQueryListEvent | MediaQueryList) => {
      setIsSystemDark(e.matches);
    };

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', updateScheme);
      return () => mediaQuery.removeEventListener('change', updateScheme);
    } else if ((mediaQuery as any).addListener) {
      (mediaQuery as any).addListener(updateScheme);
      return () => (mediaQuery as any).removeListener(updateScheme);
    }
  }, []);

  const { schedule: themeSchedule, updateSchedule: handleUpdateThemeSchedule, scheduledTargetTheme } = useThemeSchedule(user, userProfile);

  const activeEffectiveTheme = useMemo<Theme>(() => {
    if (themeSchedule.enabled) {
      return scheduledTargetTheme;
    }
    return theme;
  }, [themeSchedule.enabled, scheduledTargetTheme, theme]);

  const resolvedTheme = useMemo<Theme>(() => {
    if (activeEffectiveTheme === 'auto') {
      return isSystemDark ? 'enterprise' : 'light';
    }
    return activeEffectiveTheme;
  }, [activeEffectiveTheme, isSystemDark]);

  const isInitialThemeMount = useRef(true);

  const triggerSmoothTransition = useCallback(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.add('theme-transitioning');
    window.clearTimeout((window as any).__themeTransitionTimeout);
    (window as any).__themeTransitionTimeout = window.setTimeout(() => {
      document.documentElement.classList.remove('theme-transitioning');
    }, 400);
  }, []);

  const handleGlobalThemeChange = useCallback((newTheme: Theme) => {
    triggerSmoothTransition();
    setTheme(newTheme);
    safeStorage.set('proton_theme', newTheme);
    
    const effective = newTheme === 'auto' ? (isSystemDark ? 'enterprise' : 'light') : newTheme;
    document.documentElement.setAttribute('data-theme', effective);
    document.documentElement.setAttribute('data-theme-setting', newTheme);
    document.documentElement.setAttribute('data-color-scheme', isSystemDark ? 'dark' : 'light');
    window.dispatchEvent(new Event('storage'));

    if (user?.uid) {
      const userRef = doc(db, 'users', user.uid);
      setDoc(userRef, { theme: newTheme }, { merge: true }).catch((err) => {
        if (err.code !== 'unavailable') {
          console.warn("Could not sync theme to Firestore profile:", err);
        }
      });
    }
  }, [user, isSystemDark, triggerSmoothTransition]);

  useThemeSync(setTheme);

  useLayoutEffect(() => {
    if (isInitialThemeMount.current) {
      isInitialThemeMount.current = false;
    } else {
      triggerSmoothTransition();
    }
    document.documentElement.setAttribute('data-theme', resolvedTheme);
    document.documentElement.setAttribute('data-theme-setting', theme);
    document.documentElement.setAttribute('data-color-scheme', isSystemDark ? 'dark' : 'light');
    document.documentElement.setAttribute('data-ui-mode', uiMode);
    safeStorage.set('proton_theme', theme);
    safeStorage.set('proton_ui_mode', uiMode);
  }, [resolvedTheme, theme, uiMode, isSystemDark, triggerSmoothTransition]);
  
  const [chatHistory, setChatHistory] = useState<PersonaHistory>(() => {
    try {
      const saved = safeStorage.get('proton_chat_history');
      return saved ? JSON.parse(saved) : {};
    } catch { return {}; }
  });
  const [personaAvatars, setPersonaAvatars] = useState<{ [id: string]: string }>(() => {
    try {
      const saved = safeStorage.get('proton_persona_avatars');
      return saved ? JSON.parse(saved) : {};
    } catch { return {}; }
  });
  const [personas, setPersonas] = useState<Persona[]>(() => {
    try {
      const saved = safeStorage.get('proton_personas');
      return saved ? JSON.parse(saved) : PERSONAS;
    } catch { return PERSONAS; }
  });
  const [workflows, setWorkflows] = useState<Workflow[]>(() => {
    try {
      const saved = safeStorage.get('proton_workflows');
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  useEffect(() => {
    safeStorage.set('proton_chat_history', JSON.stringify(chatHistory));
  }, [chatHistory]);

  useEffect(() => {
    safeStorage.set('proton_persona_avatars', JSON.stringify(personaAvatars));
  }, [personaAvatars]);

  useEffect(() => {
    safeStorage.set('proton_personas', JSON.stringify(personas));
  }, [personas]);

  useEffect(() => {
    safeStorage.set('proton_workflows', JSON.stringify(workflows));
  }, [workflows]);

  const [favoritePersonaIds, setFavoritePersonaIds] = useState<string[]>(() => {
    try {
      const saved = safeStorage.get('proton_favorite_personas');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    safeStorage.set('proton_favorite_personas', JSON.stringify(favoritePersonaIds));
  }, [favoritePersonaIds]);
  
  const handleToggleFavoritePersona = (id: string) => {
    setFavoritePersonaIds(prev => 
      prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id]
    );
  };

  const [aiSettings, setAiSettings] = useState<GlobalAiSettings>(() => {
    try {
      const saved = safeStorage.get('proton_ai_settings');
      return saved ? JSON.parse(saved) : {
        temperature: 0.9,
        enableSearch: true,
        enableMaps: false,
        zenMode: false,
        systemInstruction: "",
        voice: "Kore"
      };
    } catch {
      return {
        temperature: 0.9,
        enableSearch: true,
        enableMaps: false,
        zenMode: false,
        systemInstruction: "",
        voice: "Kore"
      };
    }
  });

  const [isSystemActive] = useState(true);
  const [bootstrapComplete, setBootstrapComplete] = useState(false);
  
  const { sellerOrders, updateOrderStatus } = useSeller();

  const [tasks, setTasks] = useState<Task[]>(() => {
    try {
      const saved = safeStorage.get('proton_tasks');
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  const [projects, setProjects] = useState<Project[]>(() => {
    try {
      const saved = safeStorage.get('proton_projects');
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  // Phase D.2: Automated Order-to-Organizer Automation Pipeline & Two-Way Sync Engine
  useEffect(() => {
    if (!sellerOrders || sellerOrders.length === 0) return;

    const tasksToPersist: Task[] = [];

    setTasks(prevTasks => {
      let updated = false;
      const nextTasks = [...prevTasks];

      sellerOrders.forEach(order => {
        // 1. Auto-generate structured task ONLY for physical product or service orders (never digital asset `project` orders)
        if (shouldGenerateOrganizerFulfillmentTask(order)) {
          const existingIndex = nextTasks.findIndex(t => 
            t.id === `order-task-${order.id}` || 
            t.orderId === order.id || 
            t.metadata?.orderId === order.id
          );

          if (existingIndex === -1) {
            const orderShortId = order.id.slice(-6);
            const titleEn = `Fulfill Order #${orderShortId}: ${order.itemTitle || 'Market Listing'}`;
            const titleKa = `შეკვეთის შეფუთვა და გაგზავნა #${orderShortId}: ${order.itemTitle || 'მარკეტის ობიექტი'}`;

            const orderTimestamp = typeof order.createdAt === 'number' ? order.createdAt : Date.now();
            const newTask: Task = {
              id: `order-task-${order.id}`,
              content: titleEn,
              contentGe: titleKa,
              completed: false,
              priority: 'high',
              category: 'Fulfillment',
              dueDate: orderTimestamp + 24 * 60 * 60 * 1000,
              description: `Order ID: ${order.id} | Buyer: ${order.buyerId} | Amount: $${order.amount} ${order.currency || 'USD'}`,
              descriptionGe: `შეკვეთის ID: ${order.id} | მყიდველი: ${order.buyerId} | თანხა: $${order.amount} ${order.currency || 'USD'}`,
              orderId: order.id,
              orderAmount: order.amount,
              metadata: {
                orderId: order.id,
                amount: order.amount,
                buyerId: order.buyerId,
                itemTitle: order.itemTitle
              },
              timestamp: Date.now()
            };

            nextTasks.unshift(newTask);
            tasksToPersist.push(newTask);
            updated = true;
          }
        }

        // 2. Order -> Task status sync: Completed or shipped orders complete task
        if (order.status === 'completed' || order.status === 'shipped') {
          const existingIndex = nextTasks.findIndex(t => 
            t.id === `order-task-${order.id}` || 
            t.orderId === order.id || 
            t.metadata?.orderId === order.id
          );

          if (existingIndex !== -1 && !nextTasks[existingIndex].completed) {
            const updatedTask = {
              ...nextTasks[existingIndex],
              completed: true
            };
            nextTasks[existingIndex] = updatedTask;
            tasksToPersist.push(updatedTask);
            updated = true;
          }
        }
      });

      return updated ? nextTasks : prevTasks;
    });

    // Execute network writes cleanly outside of the React state updater
    if (user && tasksToPersist.length > 0) {
      tasksToPersist.forEach(task => {
        const docRef = doc(db, 'users', user.uid, 'tasks', task.id);
        trackFirestore(setDoc(docRef, sanitizeForFirestore(task)), 'write', docRef.path)
          .catch((e: any) => handleFirestoreError(e, 'write', docRef.path));
      });
    }
  }, [sellerOrders, user, trackFirestore]);

  const organizerVisibleTasks = useMemo(
    () => tasks.filter(t => !isProjectAssetLinkedTask(t, sellerOrders)),
    [tasks, sellerOrders]
  );
  const [userStats, setUserStats] = useState<{
    storageGB: number;
    workHours: number;
    aiEnergy: number;
    productivity?: number;
    node_id?: string;
    aiTokens: number;
    computeTimeHours: number;
    dailyGenerationsCount?: number;
    dailyGenerationsDate?: string;
    spendingLimit?: number;
  }>({
    storageGB: 1.42,
    workHours: 142.5,
    aiEnergy: 84,
    productivity: 92,
    node_id: 'PN-4299-GE',
    aiTokens: 5000,
    computeTimeHours: 142.5,
    dailyGenerationsCount: 0,
    dailyGenerationsDate: '',
    spendingLimit: 5.00
  });

  useEffect(() => {
    safeStorage.set('user-profile', JSON.stringify(userProfile));
  }, [userProfile]);

  // Explicit user-triggered language handler preventing ping-pong loop with Firestore
  const handleLanguageChange = useCallback((newLang: 'en' | 'ka') => {
    setLanguage(newLang);
    setUserProfile(prev => {
      if (prev.language === newLang) return prev;
      return { ...prev, language: newLang };
    });
    if (user) {
      const userDocRef = doc(db, 'users', user.uid);
      setDoc(userDocRef, { language: newLang }, { merge: true }).catch(err => {
        console.error("Error writing changed language to Firestore:", err);
      });
    }
  }, [user, setLanguage]);

  const handlePreferredCurrencyChange = useCallback((newCurrency: UserProfile['preferredCurrency']) => {
    const validCurrencies = ['USD', 'EUR', 'GEL', 'GBP', 'JPY', 'CNY'];
    const raw = typeof newCurrency === 'string' ? newCurrency.trim().toUpperCase() : '';
    const resolved = (validCurrencies.includes(raw) ? raw : 'USD') as NonNullable<UserProfile['preferredCurrency']>;

    setUserProfile(prev => {
      if (prev.preferredCurrency === resolved) return prev;
      return { ...prev, preferredCurrency: resolved };
    });

    if (user) {
      const userDocRef = doc(db, 'users', user.uid);
      setDoc(userDocRef, { preferredCurrency: resolved }, { merge: true }).catch(err => {
        if (err?.code !== 'unavailable') {
          console.error("Error writing preferredCurrency to Firestore:", err);
        }
      });
    }
  }, [user]);

  // Background data fetch for logged in user
  useEffect(() => {
    if (!user) {
      // Offline/Guest mode loads from local safeStorage to support resilient offline operations
      try {
        const savedWorkflows = safeStorage.get('proton_workflows');
        setWorkflows(savedWorkflows ? JSON.parse(savedWorkflows) : []);
      } catch {
        setWorkflows([]);
      }
      try {
        const savedTasks = safeStorage.get('proton_tasks');
        setTasks(savedTasks ? JSON.parse(savedTasks) : []);
      } catch {
        setTasks([]);
      }
      try {
        const savedProjects = safeStorage.get('proton_projects');
        setProjects(savedProjects ? JSON.parse(savedProjects) : []);
      } catch {
        setProjects([]);
      }
      setPersonas(PERSONAS);
      setChatHistory({});
      setPersonaAvatars({});
      setBootstrapComplete(true);
      return;
    }
    
    // Sync userProfile with Firebase user if not already set meaningfully
    setUserProfile(prev => {
      const updates: Partial<UserProfile> = {};
      const fallbackName = user.displayName || (user.email ? user.email.split('@')[0] : 'Proton Member');
      
      if (!prev.name || prev.name === 'Proton Member' || prev.name === 'Cyber Master' || prev.name === 'Guest User' || user.displayName) {
        if (prev.name !== fallbackName) {
          updates.name = fallbackName;
        }
      }
      if (user.email && (!prev.email || prev.email === 'devdarianib@gmail.com' || prev.email !== user.email)) {
        updates.email = user.email;
      }
      if (user.photoURL && (!prev.avatar || prev.avatar.includes('dicebear'))) {
        updates.avatar = user.photoURL;
      }
      if (user.uid && prev.id !== user.uid) {
        updates.id = user.uid;
      }
      
      if (Object.keys(updates).length > 0) {
        return { ...prev, ...updates };
      }
      return prev;
    });

    const fetchInitialData = async () => {
      try {
        // Fetch Workflows
        const workflowsRef = collection(db, 'users', user.uid, 'workflows');
        const wfSnapshot = await getDocs(workflowsRef).catch(() => null);
        if (wfSnapshot) {
          const loadedWorkflows = wfSnapshot.docs.map((doc: any) => doc.data() as Workflow);
          setWorkflows(loadedWorkflows);
        }

        // Fetch Personas
        const personasRef = collection(db, 'users', user.uid, 'personas');
        const pSnapshot = await getDocs(personasRef).catch(() => null);
        let loadedPersonas = pSnapshot ? pSnapshot.docs.map((doc: any) => doc.data() as Persona) : [];
        
        if (loadedPersonas.length === 0) {
          loadedPersonas = PERSONAS;
          // Background sync defaults
          PERSONAS.forEach(p => {
            const pDoc = doc(db, 'users', user.uid, 'personas', p.id);
            setDoc(pDoc, p).catch(() => {});
          });
        }
        setPersonas(loadedPersonas);

        // Fetch Chat History
        const chatRef = collection(db, 'users', user.uid, 'chatHistory');
        const chatSnap = await getDocs(chatRef).catch(() => null);
        if (chatSnap) {
          const historyObj: PersonaHistory = {};
          chatSnap.docs.forEach((d: any) => {
            historyObj[d.id] = d.data().messages || [];
          });
          setChatHistory(historyObj);
        }

        // Fetch Tasks
        const tasksRef = collection(db, 'users', user.uid, 'tasks');
        const tasksSnap = await getDocs(tasksRef).catch(() => null);
        if (tasksSnap) {
          const loadedTasks = tasksSnap.docs
            .map((d: any) => d.data() as Task)
            .filter((t: Task) => {
              if (!t || !t.id) return false;
              const id = String(t.id).toLowerCase();
              const content = (t.content || '').toLowerCase();
              if (
                id.includes('982145') || 
                id.includes('982146') || 
                id.startsWith('demo') || 
                id.startsWith('mock') || 
                id.startsWith('sample') || 
                content.includes('fulfill order #') || 
                content.includes('982145') || 
                content.includes('982146')
              ) {
                deleteDoc(doc(db, 'users', user.uid, 'tasks', t.id)).catch(() => {});
                return false;
              }
              return true;
            });
          setTasks(loadedTasks);
        }

        // Fetch Projects
        const loadedProjects = await projectSyncService.fetchProjects(user.uid);
        if (loadedProjects) {
          setProjects(loadedProjects);
        }

        // Fetch Custom Avatars
        const avatarRef = collection(db, 'users', user.uid, 'customAvatars');
        const avatarSnap = await getDocs(avatarRef).catch(() => null);
        if (avatarSnap) {
          const avatarObj: { [id: string]: string } = {};
          avatarSnap.docs.forEach((d: any) => {
            avatarObj[d.id] = d.data().avatar;
          });
          setPersonaAvatars(avatarObj);
        }
      } catch (error) {
        console.error("Background data load error:", error);
      } finally {
        setBootstrapComplete(true);
      }
    };

    fetchInitialData();
  }, [user?.uid]);

  useEffect(() => {
    if (!user) return;
    
    // Unified Profile Listener
    const profileRef = doc(db, 'users', user.uid);
    const unsubscribe = onSnapshot(profileRef, { includeMetadataChanges: true }, (snap) => {
      if (snap.exists()) {
        const rawData = snap.data();
        const hasLegacyPin = !!(rawData && typeof rawData.securityPin === 'string' && rawData.securityPin.length > 0);

        const data = rawData as Partial<UserProfile>;
        const dbLanguage = data.language as 'en' | 'ka';
        const isStale = snap.metadata.fromCache;
        if (dbLanguage && !isStale) {
          setLanguage(dbLanguage);
        }
        setUserProfile(prev => {
          const targetLanguage = (dbLanguage && !isStale) ? dbLanguage : prev.language;
          const { securityPin, ...cleanData } = data as any; // Strip raw securityPin if present
          const validCurrencies = ['USD', 'EUR', 'GEL', 'GBP', 'JPY', 'CNY'];
          const rawDbCurrency = typeof data.preferredCurrency === 'string' ? data.preferredCurrency.trim().toUpperCase() : '';
          const targetCurrency = validCurrencies.includes(rawDbCurrency)
            ? (rawDbCurrency as NonNullable<UserProfile['preferredCurrency']>)
            : (validCurrencies.includes(String(prev.preferredCurrency || '').toUpperCase())
                ? (String(prev.preferredCurrency).toUpperCase() as NonNullable<UserProfile['preferredCurrency']>)
                : 'USD');
          const resolvedPinEnabled =
            data.securityPinEnabled !== undefined
              ? (!!data.securityPinEnabled || hasLegacyPin)
              : (hasLegacyPin || !!data.securityPinMeta?.enabled || prev.securityPinEnabled);
          return {
            ...prev,
            ...cleanData,
            name: data.name || prev.name,
            email: data.email || prev.email,
            language: targetLanguage,
            preferredCurrency: targetCurrency,
            avatar: data.avatar || prev.avatar,
            securityPinEnabled: resolvedPinEnabled,
            securityPinMeta: data.securityPinMeta || prev.securityPinMeta,
          };
        });

        if (rawData && rawData.theme && typeof rawData.theme === 'string') {
          const remoteTheme = rawData.theme as Theme;
          const validThemes: Theme[] = ['auto', 'enterprise', 'proton', 'light', 'vibrant', 'midnight', 'titanium', 'forest', 'sunset', 'rose'];
          if (validThemes.includes(remoteTheme)) {
            setTheme(remoteTheme);
            safeStorage.set('proton_theme', remoteTheme);
          }
        }

        if (rawData && rawData.aiSettings) {
          const remoteAi = rawData.aiSettings as Partial<GlobalAiSettings>;
          setAiSettings(prev => ({
            ...prev,
            ...remoteAi,
            temperature: typeof remoteAi.temperature === 'number'
              ? Math.min(1.0, Math.max(0.0, remoteAi.temperature))
              : prev.temperature,
            enableSearch: remoteAi.enableSearch !== undefined ? !!remoteAi.enableSearch : prev.enableSearch,
            enableMaps: remoteAi.enableMaps !== undefined ? !!remoteAi.enableMaps : prev.enableMaps,
            zenMode: remoteAi.zenMode !== undefined ? !!remoteAi.zenMode : prev.zenMode,
            systemInstruction: typeof remoteAi.systemInstruction === 'string' ? remoteAi.systemInstruction : prev.systemInstruction,
            voice: remoteAi.voice || prev.voice
          }));
        }
      }
    }, (err) => {
      // Don't log "offline" errors as critical failures
      if (err.code === 'unavailable' || err.message.includes('offline')) {
        console.warn("Firestore profile listener is offline, using cache", err.message);
        return;
      }
      handleFirestoreError(err, 'get', profileRef.path);
    });

    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    
    async function fetchUserStats() {
      try {
        // Wait for any active explicit Email/Google signup write to settle before fallback creation
        await waitForActiveSignupGate();
        const docRef = doc(db, 'users', user!.uid);
        // Try to get from cache first if possible, otherwise use normal getDoc
        const docSnap = await getDoc(docRef);
        
        if (docSnap.exists()) {
          const profile = docSnap.data();
          setUserStats(prev => ({
            ...prev,
            aiTokens: profile.ai_tokens || prev.aiTokens,
            computeTimeHours: profile.compute_time_hours || prev.computeTimeHours,
            storageGB: profile.storage_gb || prev.storageGB,
            node_id: profile.node_id || `NODE-${user!.uid.slice(0, 5).toUpperCase()}`
          }));
        } else {
          // Safe recovery/initialization if users/{uid} was missing without fabricating attribution
          const defaultProfile = {
            email: user!.email,
            ai_tokens: 5000,
            compute_cycles: 100,
            storage_gb: 0.5,
            node_id: `NODE-${user!.uid.slice(0, 5).toUpperCase()}`,
            language: userProfile.language,
            preferredCurrency: userProfile.preferredCurrency || 'USD',
            theme: (safeStorage.get('proton_theme') as Theme) || 'enterprise'
          };
          await safeEnsureUserAcquisitionRecord({
            db,
            user: user!,
            signupMethod: inferSignupMethodFromUser(user!, 'email'),
            isNewUser: false,
            additionalFields: sanitizeForFirestore(defaultProfile),
          });
          setUserStats(prev => ({
            ...prev,
            node_id: defaultProfile.node_id
          }));
        }
      } catch (err: any) {
        if (err.code === 'unavailable' || err.message?.includes('offline')) {
          // Silent failure for offline
          return;
        }
        console.warn("Profile fetch failed, using local fallback", err);
      }
    }
    
    fetchUserStats().catch(err => console.error("Profile fetch error:", err));
  }, [user]);



  useEffect(() => {
    safeStorage.set('proton_ai_settings', JSON.stringify(aiSettings));
  }, [aiSettings]);

  useEffect(() => {
    if (!user) return;
    const statsRef = doc(db, 'users', user.uid, 'stats', 'current');
    const unsubscribe = onSnapshot(statsRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setUserStats(prev => ({
          ...prev,
          storageGB: data.storageGB || prev.storageGB,
          computeTimeHours: data.computeTimeHours || prev.computeTimeHours,
          aiTokens: data.aiTokens || prev.aiTokens,
          dailyGenerationsCount: data.dailyGenerationsCount !== undefined ? data.dailyGenerationsCount : prev.dailyGenerationsCount,
          dailyGenerationsDate: data.dailyGenerationsDate || prev.dailyGenerationsDate,
          spendingLimit: data.spendingLimit !== undefined ? data.spendingLimit : prev.spendingLimit
        }));
      } else {
        // Init stats with some realistic dev data if missing
        setDoc(statsRef, {
          storageGB: 1.2,
          computeTimeHours: 0.1,
          aiTokens: 150,
          dailyGenerationsCount: 0,
          dailyGenerationsDate: '',
          spendingLimit: 5.00
        }, { merge: true }).catch(err => handleFirestoreError(err, 'write', statsRef.path));
      }
    }, (err) => {
      if (err.code === 'unavailable' || err.message.includes('offline')) {
        console.warn("Firestore stats listener is offline", err.message);
        return;
      }
      handleFirestoreError(err, 'get', statsRef.path);
    });
    return () => unsubscribe();
  }, [user]);



  // Simulate usage while session is active - optimized with batched writes to prevent continuous database polling and network overhead
  useEffect(() => {
    if (!user) return;
    
    const interval = setInterval(() => {
      const statsRef = doc(db, 'users', user.uid, 'stats', 'current');
      updateDoc(statsRef, {
        computeTimeHours: increment(0.05)
      }).catch(e => {
        console.warn("[Stress Test Warning] Failed to update session stats (device may be offline or rate-limited):", e.message);
      }); 
    }, 300000); // 5 minutes reduces transaction count and CPU wakeups by 80%
    
    return () => clearInterval(interval);
  }, [user]);

  async function checkAndIncrementAiQuota(): Promise<boolean> {
    if (!user) return true;
    if (isAdmin) return true;

    const todayStr = new Date().toISOString().split('T')[0];
    const statsRef = doc(db, 'users', user.uid, 'stats', 'current');
    
    try {
      const allowed = await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(statsRef);
        let currentCount = 0;
        let currentDate = todayStr;

        if (snap.exists()) {
          const data = snap.data();
          currentCount = typeof data.dailyGenerationsCount === 'number' ? data.dailyGenerationsCount : 0;
          currentDate = data.dailyGenerationsDate || '';
        }

        // Reset count if it's a new day
        if (currentDate !== todayStr) {
          currentCount = 0;
        }

        if (currentCount >= 20) {
          return false;
        }

        const nextCount = currentCount + 1;
        transaction.set(statsRef, {
          dailyGenerationsCount: nextCount,
          dailyGenerationsDate: todayStr
        }, { merge: true });

        return true;
      });

      if (!allowed) {
        const errMsgEn = "AI Quota Exceeded: You have reached your limit of 20 generations per day. Please try again tomorrow!";
        const errMsgKa = "AI ლიმიტი ამოიწურა: თქვენ მიაღწიეთ დღეში მაქსიმუმ 20 გენერაციის ლიმიტს. გთხოვთ სცადოთ ხვალ!";
        const errMsg = userProfile.language === 'ka' ? errMsgKa : errMsgEn;
        
        addLog('warning', errMsg);
        showToast(errMsg, 'warning');
        return false;
      }

      return true;
    } catch (err: any) {
      console.warn("Could not execute transaction update for AI quota", err);
      if (err?.code === 'permission-denied' || err?.message?.includes('PERMISSION_DENIED')) {
        const errMsgEn = "AI Quota Exceeded: You have reached your limit of 20 generations per day or update was denied by security rules.";
        const errMsgKa = "AI ლიმიტი ამოიწურა ან მოთხოვნა უარყოფილია უსაფრთხოების წესებით.";
        const errMsg = userProfile.language === 'ka' ? errMsgKa : errMsgEn;
        addLog('warning', errMsg);
        showToast(errMsg, 'error');
        return false;
      }
      return true;
    }
  };

  useEffect(() => {
    safeStorage.set('proton_tasks', JSON.stringify(tasks));
  }, [tasks]);

    const handleGoogleSignIn = async () => {
    const releaseSignupGate = acquireSignupGate();
    try {
      addLog('info', 'Starting Google Sign-In');
      beginAuthVisitorLinkIntent('google_popup', user?.uid);
      const result = await signInWithGoogleRobust(auth, googleProvider);
      if (result?.user) {
        addLog('info', `Signed in as ${result.user.email}`);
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
    } catch (error: any) {
      cancelAuthVisitorLinkIntent();
      if (error?.code === 'auth/popup-closed-by-user' || error?.code === 'auth/cancelled-popup-request') {
        addLog('info', 'Google Sign-In popup closed by user');
      } else {
        addLog('error', 'Google Sign-In failed', error);
      }
    } finally {
      releaseSignupGate();
    }
  };
  
  const handleSignOut = async () => {
    try {
      addLog('info', 'User signing out');
      justSignedOutRef.current = true;
      clearPendingAuthRedirect();
      try {
        sessionStorage.removeItem('proton_last_route');
      } catch {
        // Ignore storage errors
      }
      safeStorage.remove('user-profile');
      safeStorage.remove('proton_ai_settings');
      await logout();
      navigate('/', { replace: true });
    } catch (e) {
      justSignedOutRef.current = false;
      addLog('error', 'Sign out error', e);
    }
  };


  const handleNewMessage = (personaId: string, msg: ChatMessage) => {
    const updatedHistory = {
      ...chatHistory,
      [personaId]: [...(chatHistory[personaId] || []), msg]
    };
    setChatHistory(updatedHistory);
    
    if (user) {
      const docRef = doc(db, 'users', user.uid, 'chatHistory', personaId);
      setDoc(docRef, { messages: updatedHistory[personaId] }).catch(e => handleFirestoreError(e, 'write', docRef.path));
    }
  };

  const handleUpdatePersonas = async (newPersonas: Persona[] | ((prev: Persona[]) => Persona[])) => {
    const updated = typeof newPersonas === 'function' ? newPersonas(personas) : newPersonas;
    setPersonas(updated);
    
    if (user) {
      try {
        await Promise.all(updated.map(p => {
          const docRef = doc(db, 'users', user.uid, 'personas', p.id);
          return setDoc(docRef, p);
        })).catch(e => handleFirestoreError(e, 'update', 'multiple personas'));
      } catch (error) {
        console.error("Error syncing personas:", error);
      }
    }
  };

  const handleUpdateAvatar = (personaId: string, avatar: string) => {
    const updatedAvatars = {
      ...personaAvatars,
      [personaId]: avatar
    };
    setPersonaAvatars(updatedAvatars);
    
    if (user) {
      const docRef = doc(db, 'users', user.uid, 'customAvatars', personaId);
      setDoc(docRef, { avatar }).catch(e => handleFirestoreError(e, 'update', docRef.path));
    }
  };

  const handleCreateProject = useCallback((projectData: Omit<Project, 'id' | 'createdAt'>) => {
    const newProject: Project = {
      ...projectData,
      id: `proj-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    setProjects(prev => [newProject, ...prev]);
    projectSyncService.queueProjectUpsert(user?.uid, newProject, 0);
    return newProject;
  }, [user]);

  const handleEditProject = useCallback((id: string, updates: Partial<Project>) => {
    setProjects(prev => prev.map(p => {
      if (p.id === id) {
        const updated: Project = {
          ...p,
          ...updates,
          updatedAt: Date.now()
        };
        projectSyncService.queueProjectUpsert(user?.uid, updated, 300);
        return updated;
      }
      return p;
    }));
  }, [user]);

  const handleDeleteProject = useCallback((projectId: string) => {
    // 1. Identify tasks referencing this project and safely detach projectId
    setTasks(prevTasks => {
      const tasksToDetach = prevTasks.filter(t => t.projectId === projectId);
      if (tasksToDetach.length > 0) {
        tasksToDetach.forEach(task => {
          const detachedTask: Task = { ...task, projectId: undefined };
          taskSyncService.queueTaskUpsert(user?.uid, detachedTask, 0);
        });
        return prevTasks.map(t => t.projectId === projectId ? { ...t, projectId: undefined } : t);
      }
      return prevTasks;
    });

    // 2. Remove project from state and queue project delete in projectSyncService
    setProjects(prev => prev.filter(p => p.id !== projectId));
    projectSyncService.queueProjectDelete(user?.uid, projectId);
  }, [user]);

  const handleAddTask = (
    content: string, 
    priority: 'low' | 'medium' | 'high' = 'medium', 
    category?: string, 
    description?: string, 
    dueDate?: number,
    recurring: 'none' | 'daily' | 'weekly' | 'monthly' = 'none',
    energyCost: 'low' | 'medium' | 'high' = 'medium',
    estimatedTime: number = 30,
    projectId?: string
  ) => {
    const newTask: Task = {
      id: `task-${Date.now()}`,
      content,
      contentGe: content,
      completed: false,
      priority,
      category,
      description,
      dueDate,
      recurring,
      energyCost,
      estimatedTime,
      projectId,
      timestamp: Date.now()
    };
    setTasks(prev => [...prev, newTask]);
    taskSyncService.queueTaskUpsert(user?.uid, newTask, 0);
  };

  const handleEditTask = useCallback((id: string, updates: Partial<Task>) => {
    setTasks(prev => prev.map(t => {
      if (t.id === id) {
        const updated = { ...t, ...updates };
        taskSyncService.queueTaskUpsert(user?.uid, updated, 500);
        return updated;
      }
      return t;
    }));
  }, [user]);

  const handleToggleTask = useCallback(async (id: string) => {
    const targetTask = tasks.find(t => t.id === id);
    if (!targetTask) return;

    const nextCompleted = !targetTask.completed;
    const targetOrderId = extractLinkedOrderIdFromTask(targetTask) || undefined;
    const linkedOrder = targetOrderId ? sellerOrders?.find(o => o.id === targetOrderId) : undefined;

    const toggleAction = resolveOrganizerOrderToggleAction(linkedOrder, nextCompleted);
    if (toggleAction.kind === 'blocked_project_asset') {
      showToast(
        language === 'ka'
          ? 'ციფრული აქტივის შეკვეთა იმართება მხოლოდ Market Hub-იდან ან კაბინეტიდან.'
          : 'Digital asset orders must be managed from Market Hub or Seller Cabinet.',
        'warning'
      );
      return;
    }

    const targetOrderStatus = toggleAction.kind === 'advance_order' ? toggleAction.targetOrderStatus : null;

    if (targetOrderStatus && targetOrderId && updateOrderStatus) {
      // Optimistically update local task
      const updatedTask: Task = { ...targetTask, completed: true };
      setTasks(prev => prev.map(t => t.id === id ? updatedTask : t));

      try {
        await updateOrderStatus(targetOrderId, targetOrderStatus);
        taskSyncService.queueTaskUpsert(user?.uid, updatedTask, 300);

        const shortId = targetOrderId.slice(-6);
        if (targetOrderStatus === 'processing') {
          showToast(
            language === 'ka' 
              ? `შეკვეთა #${shortId} გადავიდა დამუშავებაში` 
              : `Order #${shortId} advanced to Processing`,
            'success'
          );
        } else if (targetOrderStatus === 'shipped') {
          showToast(
            language === 'ka' 
              ? `შეკვეთა #${shortId} მონიშნულია როგორც გაგზავნილი` 
              : `Order #${shortId} marked as Shipped`,
            'success'
          );
        } else if (targetOrderStatus === 'in_progress') {
          showToast(
            language === 'ka' 
              ? `სერვისის შეკვეთა #${shortId} გადავიდა შესრულებაში` 
              : `Service order #${shortId} marked In Progress`,
            'success'
          );
        } else if (targetOrderStatus === 'completed') {
          showToast(
            language === 'ka' 
              ? `სერვისის შეკვეთა #${shortId} დასრულებულია` 
              : `Service order #${shortId} marked Completed`,
            'success'
          );
        }
      } catch (err: any) {
        console.error("[OrganizerSync] Failed to update order status:", err);
        // Roll back local task state to original completed state on failure
        const rollbackTask: Task = { ...targetTask, completed: targetTask.completed };
        setTasks(prev => prev.map(t => t.id === id ? rollbackTask : t));
        taskSyncService.queueTaskUpsert(user?.uid, rollbackTask, 300);
        showToast(
          err instanceof Error ? err.message : 'Failed to update linked order status',
          'error'
        );
      }
    } else if (targetOrderId && !nextCompleted) {
      // Reopening fulfillment task:
      // Terminal and progressed order statuses (processing, shipped, completed, in_progress) cannot be reversed.
      // Do not force the commercial order back to pending.
      const updatedTask: Task = { ...targetTask, completed: false };
      setTasks(prev => prev.map(t => t.id === id ? updatedTask : t));
      taskSyncService.queueTaskUpsert(user?.uid, updatedTask, 300);

      if (linkedOrder && linkedOrder.status !== 'pending' && linkedOrder.status !== 'booked') {
        const shortId = targetOrderId.slice(-6);
        showToast(
          language === 'ka'
            ? `შეკვეთის #${shortId} სტატუსი დარჩა უცვლელი (${linkedOrder.status})`
            : `Order #${shortId} status remains unchanged (${linkedOrder.status})`,
          'info'
        );
      }
    } else {
      // Standard task toggle or task whose linked order requires no further status transition
      const updatedTask: Task = { ...targetTask, completed: nextCompleted };
      setTasks(prev => prev.map(t => t.id === id ? updatedTask : t));
      taskSyncService.queueTaskUpsert(user?.uid, updatedTask, 300);
    }
  }, [user, updateOrderStatus, tasks, sellerOrders, language, showToast]);

  const focusTimer = useFocusTimer({
    tasks,
    onEditTask: handleEditTask,
    language: userProfile.language
  });

  const handleDeleteTask = useCallback((id: string) => {
    if (focusTimer.activeTimerTaskId === id) {
      focusTimer.setActiveTimerTaskId(null);
    }
    setTasks(prev => prev.filter(t => t.id !== id));
    taskSyncService.queueTaskDelete(user?.uid, id);
  }, [user, focusTimer]);

  const handleAiSuggestTasks = async () => {
    if (!isCreativeMode) return;
    const permitted = await checkAndIncrementAiQuota();
    if (!permitted) return;
    try {
      const workflowContext = workflows.map(w => `${w.name}: ${w.trigger} -> ${w.action}`).join('; ');
      const existingTasks = tasks.map(t => t.content).join(', ');
      
      const prompt = `Based on these active project workflows: [${workflowContext}] and existing tasks: [${existingTasks}], suggest 3 next actionable steps as tasks that are not already listed. 
      Return ONLY valid JSON in format: [{"content": "string", "contentGe": "string"}]
      Ensure the content is specific to the user's business niche.`;
      
      const outcome = await chatWithPersona(PERSONAS[0], prompt, [], "gemini-3.5-flash", false, true, 0.8, "", language);
      setLastGeminiMetadata(outcome.metadata);
      const suggestions = JSON.parse(outcome.text.replace(/```json|```/g, '').trim());
      
      const newTasks = suggestions.map((s: any, i: number) => ({
        id: `ai-task-${Date.now()}-${i}`,
        content: s.content,
        contentGe: s.contentGe,
        completed: false,
        isAiSuggested: true
      }));

      setTasks(prev => [...prev, ...newTasks]);
      
      if (user) {
        // Track stats
        if (user && outcome.metadata) {
          const statsRef = doc(db, 'users', user.uid, 'stats', 'current');
          updateDoc(statsRef, {
            aiTokens: increment(outcome.metadata.totalTokenCount || 0)
          }).catch(e => handleFirestoreError(e, 'write', statsRef.path));
        }

        for (const task of newTasks) {
          taskSyncService.queueTaskUpsert(user?.uid, task, 0);
        }
      }
    } catch (error: any) {
      addLog('error', 'AI Suggestion failed', error);
      const msg = error?.message || String(error);
      showToast(language === 'ka' 
        ? `ავტომატური დავალებების შემოთავაზება ვერ მოხერხდა: ${msg}` 
        : `Failed to suggest tasks with AI: ${msg}`, 'error');
    }
  };

  const currentLanguage = (userProfile?.language === 'ka' || userProfile?.language === 'en') ? userProfile.language : 'en';
  const t = translations[currentLanguage];
  const isAdmin = !!user && (userProfile?.role === 'admin' || user.email === 'devdarianib@gmail.com');

  if (!authInitialized) {
    return (
      <div className="h-[100dvh] flex flex-col items-center justify-center bg-proton-bg px-4 select-none">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-proton-card border border-proton-border flex items-center justify-center shadow-lg">
            <Loader2 className="w-5 h-5 text-proton-accent animate-spin" />
          </div>
          <span className="font-mono text-sm tracking-widest uppercase font-semibold text-proton-text">PROTON</span>
        </div>
        <p className="text-xs text-proton-muted font-mono animate-pulse">
          {language === 'ka' ? 'სისტემის ინიციალიზაცია...' : 'Initializing Proton...'}
        </p>
      </div>
    );
  }

  const renderActiveRouteView = () => {
    if (routeAccess.status === 'redirect_auth') {
      return <Navigate to={routeAccess.redirectTo || '/'} replace />;
    }

    if (activeView === 'landing') {
      if (user) {
        let lastRoute: string | null = null;
        try {
          lastRoute = sessionStorage.getItem('proton_last_route');
        } catch (e) {
          lastRoute = null;
        }
        const targetRoute = resolvePostAuthTarget({
          pendingAuthRedirect: peekPendingAuthRedirect(),
          lastRoute,
        });
        return <Navigate to={targetRoute} replace />;
      }

      return (
        <LandingPage
          onGetStarted={() => openAuthModal('signup')}
          onLogin={() => openAuthModal('login')}
          onExploreMarket={() => navigate('/market-hub')}
          onExploreClips={() => navigate('/clips')}
          onOpenCookieSettings={() => setCookiePreferencesOpen(true)}
          language={language}
          onLanguageChange={handleLanguageChange}
        />
      );
    }

    if (activeView === 'public-profile') {
      const navState = (location.state as { fromMarketHub?: boolean; returnTo?: string } | null) || null;
      const safeReturnTo =
        navState?.returnTo &&
        typeof navState.returnTo === 'string' &&
        navState.returnTo.startsWith('/market-hub') &&
        !navState.returnTo.startsWith('//')
          ? navState.returnTo
          : '/market-hub';
      const cameFromMarket = Boolean(navState?.fromMarketHub);

      return (
        <ViewErrorBoundary viewName="PublicProfile">
          <Suspense
            fallback={
              <div className="min-h-[100dvh] w-full theme-bg-main bg-proton-bg text-proton-muted flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-proton-accent" />
              </div>
            }
          >
            <PublicProfileView
              pathname={location.pathname}
              language={language}
              onLanguageChange={handleLanguageChange}
              currentUid={user?.uid ?? null}
              cameFromMarket={cameFromMarket}
              onBackToMarket={() => navigate(safeReturnTo)}
              onNavigateHome={() => navigate(user ? '/dashboard' : '/')}
              onOpenMarket={() => navigate('/market-hub')}
              onOpenListing={(listingId: string) =>
                navigate(`/market-hub?listingId=${encodeURIComponent(listingId)}`)
              }
            />
          </Suspense>
        </ViewErrorBoundary>
      );
    }

    return (
      <div className={cn(
        "flex h-full h-[100dvh] overflow-hidden theme-bg-main text-proton-text font-sans relative transition-all duration-700 selection:bg-proton-accent selection:text-proton-bg",
        uiMode === 'creative' ? "ui-creative" : "ui-business"
      )}>
      {/* HEADLESS BACKGROUND AUTOMATION ENGINE (Authenticated users only) */}
      {user && <AutomationEngine workflows={workflows} />}

      {/* PERSISTENT FULLSCREEN ROUTING LAYER (State Caching & Zero-Latency Switching) */}
      {((activeView as string) === 'market-hub' || (activeView as string) === 'market' || (Boolean(user) && hasVisitedMarketHub)) && (
        <div 
          className={cn(
            "fixed inset-0 bg-proton-bg overflow-auto",
            (((activeView as string) === 'market-hub' || (activeView as string) === 'market') && isMarketOverlayOpen)
              ? "z-[110] md:z-[100]"
              : "z-[45] md:z-[100]",
            ((activeView as string) === 'market-hub' || (activeView as string) === 'market') ? "block" : "hidden"
          )}
        >
          <ViewErrorBoundary 
            viewName="Market Hub" 
            language={userProfile.language}
            onBack={() => {
              if (!user) {
                navigate(resolveHomeNavigationTarget(false));
                return;
              }
              setUiMode('business');
              setActiveView('dashboard');
            }}
          >
            <Suspense fallback={
              <div className="h-[100dvh] w-screen flex flex-col items-center justify-center bg-proton-bg text-proton-muted/50 font-mono text-xs gap-3">
                <Loader2 className="animate-spin text-proton-accent" size={24} />
                <span className="uppercase tracking-widest font-bold">
                  {userProfile.language === 'ka' ? 'მარკეტი იტვირთება...' : 'Loading Marketplace...'}
                </span>
              </div>
            }>
              <MarketHub 
                isActive={(activeView as string) === 'market-hub' || (activeView as string) === 'market'}
                language={userProfile.language} 
                preferredCurrency={userProfile.preferredCurrency || 'USD'}
                onCurrencyChange={handlePreferredCurrencyChange}
                t={t}
                themeId={theme}
                isAdmin={isAdmin}
                onMobileOverlayChange={setIsMarketOverlayOpen}
                onBack={() => {
                  if (!user) {
                    navigate(resolveHomeNavigationTarget(false));
                    return;
                  }
                  setUiMode('business');
                  setActiveView('dashboard');
                }}
                onOpenAuthModal={() => openAuthModal('login')}
              />
            </Suspense>
          </ViewErrorBoundary>
        </div>
      )}

      {(Boolean(user) && ((activeView as string) === 'translator' || hasVisitedTranslator)) && (
        <div 
          style={{ contain: 'strict', transform: 'translateZ(0)', willChange: 'transform' }}
          className={cn("fixed inset-0 z-[45] md:z-[100] bg-proton-bg overflow-auto", (activeView as string) === 'translator' ? "block" : "hidden")}
        >
          <ViewErrorBoundary 
            viewName="Translator" 
            language={userProfile.language}
            onBack={() => {
              handleViewChange('creative-studio');
            }}
          >
            <Suspense fallback={
              <div className="h-[100dvh] w-screen flex flex-col items-center justify-center bg-proton-bg text-proton-muted/50 font-mono text-xs gap-3">
                <Loader2 className="animate-spin text-proton-accent" size={24} />
                <span className="uppercase tracking-widest">
                  {userProfile.language === 'ka' ? 'AI მთარგმნელი იტვირთება...' : 'Loading AI Translator...'}
                </span>
              </div>
            }>
              <TranslatorView onBack={() => {
                handleViewChange('creative-studio');
              }} />
            </Suspense>
          </ViewErrorBoundary>
        </div>
      )}
            <AnimatePresence>
              {isTransitioning && (
                <FlashOverlay mode={uiMode === 'market' ? 'business' : uiMode} />
              )}
            </AnimatePresence>

            {/* Desktop Sidebar (Authenticated users only; hidden on mobile) */}
            {user && (
            <motion.aside 
              data-testid="workspace-sidebar"
              initial={false}
              animate={{ 
                width: isEffectiveExpanded ? 280 : 80,
                x: 0
              }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              onMouseEnter={() => {
                if (sidebarDisplayMode === 'hover') {
                  setIsSidebarHovered(true);
                }
              }}
              onMouseLeave={() => {
                if (sidebarDisplayMode === 'hover') {
                  setIsSidebarHovered(false);
                }
              }}
              onFocusCapture={() => {
                if (sidebarDisplayMode === 'hover') {
                  setIsSidebarHovered(true);
                }
              }}
              onBlurCapture={(e) => {
                if (sidebarDisplayMode === 'hover') {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setIsSidebarHovered(false);
                  }
                }
              }}
              className="hidden md:flex flex-col border-r border-proton-border bg-proton-card z-[70] overflow-x-hidden relative md:relative shadow-2xl"
            >
              {/* Sidebar Interior - Glass effect */}
              <div className="absolute inset-0 bg-gradient-to-b from-proton-accent/[0.03] to-transparent pointer-events-none" />
              
              <div className={cn(
                "h-16 shrink-0 flex items-center gap-3 px-5 border-b border-proton-border/30 overflow-hidden relative z-10 transition-all duration-500",
                !isSidebarExpanded && "md:justify-center md:px-0"
              )}>
                <div 
                  onClick={() => handleViewChange('dashboard')}
                  className="w-8 h-8 rounded-xl bg-proton-accent flex items-center justify-center text-proton-bg shrink-0 shadow-2xl shadow-proton-accent/30 border border-white/20 transition-transform duration-500 hover:scale-110 cursor-pointer"
                  title="PROTON Enterprise"
                >
                  <Layout size={18} fill="currentColor" />
                </div>
                <AnimatePresence mode="wait">
                  {isSidebarExpanded && (
                    <motion.div 
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -20 }}
                      className="flex flex-col transition-all duration-200 ease-in-out hover:opacity-80 cursor-pointer select-none"
                      onClick={() => handleViewChange('dashboard')}
                    >
                      <span className="text-sm font-black tracking-tight text-proton-text uppercase">{language === 'ka' ? 'სისტემა' : 'System'}</span>
                      <span className="text-[8px] font-bold text-proton-accent uppercase tracking-widest leading-none opacity-90 mt-0.5">{language === 'ka' ? 'სამუშაო სივრცე' : 'Workspace'}</span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <nav className={cn(
                "flex-1 min-h-0 py-5 space-y-5 overflow-y-auto overflow-x-hidden custom-scrollbar relative z-10 transition-all duration-500",
                isSidebarExpanded ? "px-4" : "px-2"
              )}>
                {/* Permanent Home Navigation */}
                <div className="space-y-3">
                  <SidebarItem 
                    icon={LayoutDashboard} 
                    label={t.sidebar.dashboard} 
                    active={activeView === 'dashboard'} 
                    onClick={() => {
                      handleViewChange('dashboard');
                    }} 
                    expanded={isSidebarExpanded}
                    uiMode={uiMode}
                  />
                </div>

                {/* UNIFIED SIDEBAR GROUPS */}
                <div className="space-y-5">
                  {/* GROUP 2: CREATIVE STUDIO */}
                  <div className="space-y-3">
                    <SidebarItem 
                      icon={Palette} 
                      label={language === 'ka' ? 'კრეატიული სტუდია' : 'Creative Studio'} 
                      active={
                        activeView === 'creative-studio' ||
                        activeView === 'image' ||
                        (activeView as string) === 'translator' ||
                        activeView === 'copywriting'
                      } 
                      onClick={() => handleViewChange('creative-studio')} 
                      expanded={isSidebarExpanded}
                      uiMode={uiMode}
                    />
                  </div>

                  {/* GROUP 3: MANAGEMENT & FINANCE */}
                  <div className="space-y-3">
                    <AnimatePresence mode="wait">
                      {isSidebarExpanded && (
                        <motion.p 
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -10 }}
                          className="text-[10px] font-black text-purple-400 uppercase tracking-[0.2em] px-3"
                        >
                          {language === 'ka' ? 'ორგანიზება & ფინანსები' : 'ORGANIZATION & FINANCE'}
                        </motion.p>
                      )}
                    </AnimatePresence>
                    <SidebarItem 
                      icon={CalendarIcon} 
                      label={t.sidebar.organizer} 
                      active={activeView === 'organizer'} 
                      onClick={() => handleViewChange('organizer')} 
                      expanded={isSidebarExpanded}
                      uiMode={uiMode}
                    />
                    <SidebarItem 
                      icon={WorkflowIcon} 
                      label={t.sidebar.blueprints} 
                      active={activeView === 'blueprints'} 
                      onClick={() => handleViewChange('blueprints')} 
                      expanded={isSidebarExpanded}
                      uiMode={uiMode}
                    />
                    <SidebarItem 
                      icon={ZoomIn} 
                      label={t.sidebar.magnifier} 
                      active={activeView === 'magnifier'} 
                      onClick={() => handleViewChange('magnifier')} 
                      expanded={isSidebarExpanded}
                      uiMode={uiMode}
                    />
                    {userProfile.showCommercialHub && (
                      <SidebarItem 
                        icon={TrendingUp} 
                        label={t.sidebar.commercial} 
                        active={activeView === 'commercial'} 
                        onClick={() => handleViewChange('commercial')} 
                        expanded={isSidebarExpanded}
                        uiMode={uiMode}
                        badge="EXIT"
                      />
                    )}
                  </div>

                  {/* GROUP 4: NEIGHBORHOOD MARKET */}
                  <div className="space-y-3">
                    <AnimatePresence mode="wait">
                      {isSidebarExpanded && (
                        <motion.p 
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -10 }}
                          className="text-[10px] font-black text-emerald-400 uppercase tracking-[0.2em] px-3"
                        >
                          {language === 'ka' ? 'მარკეტი და ვაჭრობა' : 'COMMERCE & MARKETPLACE'}
                        </motion.p>
                      )}
                    </AnimatePresence>
                    <SidebarItem 
                      icon={ShoppingBag} 
                      label={t.sidebar.market} 
                      active={activeView === 'market-hub' || activeView === 'market'} 
                      onClick={() => handleViewChange('market-hub')} 
                      expanded={isSidebarExpanded}
                      uiMode={uiMode}
                    />
                    <SidebarItem 
                      icon={Video} 
                      label={language === 'ka' ? 'PROTON კლიპები' : 'PROTON Clips'} 
                      active={activeView === 'clips'} 
                      onClick={() => handleViewChange('clips')} 
                      expanded={isSidebarExpanded}
                      uiMode={uiMode}
                      badge="LIVE"
                    />
                  </div>
                </div>

                <div className="pt-5 mt-5 border-t border-proton-border/30 space-y-3">
                  <AnimatePresence mode="wait">
                    {isSidebarExpanded && (
                      <motion.p 
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -10 }}
                        className="text-xs font-black text-proton-muted uppercase tracking-[0.2em] px-3 mb-2"
                      >
                        {t.sidebar.system}
                      </motion.p>
                    )}
                  </AnimatePresence>
                  
                  <AnimatePresence mode="wait">
                    {isSidebarExpanded && (
                      <motion.div 
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        className="px-3 space-y-3 mb-3 overflow-hidden"
                      >
                        <div className="space-y-2">
                          <p className="text-[10px] font-black text-proton-muted uppercase tracking-[0.1em] px-1">
                            {language === 'ka' ? 'ენა / LANGUAGE' : 'LANG / ენა'}
                          </p>
                          <div className="flex bg-proton-bg/60 border border-proton-border/50 rounded-xl p-0.5 w-full">
                            <button 
                              onClick={() => {
                                if (language !== 'en') {
                                  handleLanguageChange('en');
                                  setTimeout(() => {
                                    showToast('Language changed to English successfully!', 'success');
                                  }, 50);
                                }
                              }}
                              className={cn(
                                "flex-1 py-1 text-[9px] font-black rounded-lg transition-all uppercase tracking-wider cursor-pointer",
                                language === 'en' ? "bg-proton-accent text-proton-bg shadow-md" : "text-proton-muted hover:text-proton-text-light"
                              )}
                            >
                              EN
                            </button>
                            <button 
                              onClick={() => {
                                if (language !== 'ka') {
                                  handleLanguageChange('ka');
                                  setTimeout(() => {
                                    showToast('ინტერფეისის ენა შეიცვალა ქართულად!', 'success');
                                  }, 50);
                                }
                              }}
                              className={cn(
                                "flex-1 py-1 text-[9px] font-black rounded-lg transition-all uppercase tracking-wider cursor-pointer",
                                language === 'ka' ? "bg-proton-accent text-proton-bg shadow-md" : "text-proton-muted hover:text-proton-text-light"
                              )}
                            >
                              KA
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Consolidated Controls Accordion */}
                  <div className="space-y-1">
                    <SidebarItem 
                      icon={Settings} 
                      label={language === 'ka' ? 'პარამეტრები' : 'Settings'} 
                      active={activeView === 'profile' || activeView === 'settings'} 
                      onClick={() => {
                        if (!isSidebarExpanded) {
                          handleViewChange('settings');
                        } else {
                          setIsControlExpanded(!isControlExpanded);
                        }
                      }} 
                      expanded={isSidebarExpanded}
                      uiMode={uiMode === 'market' ? 'business' : uiMode}
                      badge="SYS"
                    />
                    <AnimatePresence>
                      {isControlExpanded && isSidebarExpanded && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2, ease: "easeOut" }}
                          className="pl-5 pr-1 space-y-1 border-l-2 border-proton-border/30 ml-4 mb-2 overflow-hidden"
                        >
                          <button
                            onClick={() => handleViewChange('profile')}
                            className={cn(
                              "w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all duration-300 hover:bg-proton-accent/5 cursor-pointer",
                              activeView === 'profile'
                                ? "bg-proton-accent/10 border border-proton-accent/20 text-proton-accent"
                                : "text-proton-muted hover:text-proton-text-light border border-transparent"
                            )}
                          >
                            <div className="flex items-center gap-2.5">
                              <UserIcon size={14} className={activeView === 'profile' ? "text-proton-accent font-bold" : "text-proton-muted"} />
                              <span>{language === 'ka' ? 'პირადი კაბინეტი' : 'Personal Cabinet'}</span>
                            </div>
                            <span className="text-[8px] px-1 py-0.5 rounded bg-proton-accent/10 text-proton-accent">HUB</span>
                          </button>
                          <button
                            onClick={() => handleViewChange('settings')}
                            className={cn(
                              "w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all duration-300 hover:bg-proton-accent/5 cursor-pointer",
                              activeView === 'settings'
                                ? "bg-proton-accent/10 border border-proton-accent/20 text-proton-accent"
                                : "text-proton-muted hover:text-proton-text-light border border-transparent"
                            )}
                          >
                            <div className="flex items-center gap-2.5">
                              <Settings size={14} className={activeView === 'settings' ? "text-proton-accent font-bold" : "text-proton-muted"} />
                              <span>{language === 'ka' ? 'სისტემის პარამეტრები' : 'System Settings'}</span>
                            </div>
                            <span className="text-[8px] px-1 py-0.5 rounded bg-proton-accent/10 text-proton-accent">CFG</span>
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </nav>

              {/* Bottom Section: Sidebar Display Modes + Profile */}
              <div className={cn(
                "mt-auto shrink-0 border-t border-proton-border/30 relative z-10 flex flex-col gap-2.5 transition-all duration-300",
                isEffectiveExpanded ? "p-3.5" : "p-2 items-center"
              )}>
                {/* 1. Sidebar Display Mode Selector */}
                {isEffectiveExpanded ? (
                  <div className="space-y-1.5 w-full">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[9px] font-black uppercase tracking-widest text-proton-muted/70">
                        {language === 'ka' ? 'მენიუს რეჟიმი' : 'Sidebar Mode'}
                      </span>
                      <span className="text-[8px] font-mono text-proton-accent font-bold uppercase tracking-wider">
                        {isModeActive('expanded')
                          ? (language === 'ka' ? 'გაშლილი' : 'EXPANDED')
                          : isModeActive('compact')
                          ? (language === 'ka' ? 'ხატულები' : 'ICONS')
                          : (language === 'ka' ? 'კურსორზე' : 'HOVER')}
                      </span>
                    </div>
                    <div className="p-1 rounded-2xl bg-proton-bg/60 border border-proton-border/50 flex items-center justify-between gap-1 shadow-inner">
                      <button
                        type="button"
                        onClick={() => {
                          setSidebarDisplayMode('expanded');
                          setIsSidebarHovered(false);
                        }}
                        className={cn(
                          "flex-1 flex items-center justify-center gap-1 py-1.5 px-1 rounded-xl text-[10px] font-black uppercase tracking-wide transition-all duration-300 cursor-pointer",
                          isModeActive('expanded')
                            ? "bg-proton-accent/20 text-proton-accent border border-proton-accent/30 shadow-[0_0_12px_rgba(0,242,255,0.15)]"
                            : "text-proton-muted hover:text-proton-text hover:bg-white/5 border border-transparent"
                        )}
                        title={language === 'ka' ? 'გაშლილი რეჟიმი: მუდმივად სრული მენიუ წარწერებით (~280px)' : 'Expanded Mode: Full sidebar with text labels (~280px)'}
                      >
                        <PanelLeft size={13} className="shrink-0" />
                        <span className="truncate">{language === 'ka' ? 'გაშლილი' : 'Full'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSidebarDisplayMode('compact');
                          setIsSidebarHovered(false);
                        }}
                        className={cn(
                          "flex-1 flex items-center justify-center gap-1 py-1.5 px-1 rounded-xl text-[10px] font-black uppercase tracking-wide transition-all duration-300 cursor-pointer",
                          isModeActive('compact')
                            ? "bg-proton-accent/20 text-proton-accent border border-proton-accent/30 shadow-[0_0_12px_rgba(0,242,255,0.15)]"
                            : "text-proton-muted hover:text-proton-text hover:bg-white/5 border border-transparent"
                        )}
                        title={language === 'ka' ? 'ხატულების რეჟიმი: მხოლოდ ხატულები (~80px)' : 'Icons Mode: Compact icon bar (~80px)'}
                      >
                        <LayoutGrid size={13} className="shrink-0" />
                        <span className="truncate">{language === 'ka' ? 'ხატულები' : 'Icons'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSidebarDisplayMode('hover');
                          setIsSidebarHovered(false);
                        }}
                        className={cn(
                          "flex-1 flex items-center justify-center gap-1 py-1.5 px-1 rounded-xl text-[10px] font-black uppercase tracking-wide transition-all duration-300 cursor-pointer",
                          isModeActive('hover')
                            ? "bg-proton-accent/20 text-proton-accent border border-proton-accent/30 shadow-[0_0_12px_rgba(0,242,255,0.15)]"
                            : "text-proton-muted hover:text-proton-text hover:bg-white/5 border border-transparent"
                        )}
                        title={language === 'ka' ? 'კურსორზე გაშლა: შეკუმშულია (~80px), მაუსის მიტანისას ფართოვდება' : 'Expand on Hover: Compact (~80px), expands on mouse hover'}
                      >
                        <MousePointer size={13} className="shrink-0" />
                        <span className="truncate">{language === 'ka' ? 'კურსორი' : 'Hover'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="w-full flex flex-col items-center gap-1 p-1 rounded-2xl bg-proton-bg/60 border border-proton-border/50 shadow-inner">
                    <button
                      type="button"
                      onClick={() => {
                        setSidebarDisplayMode('expanded');
                        setIsSidebarHovered(false);
                      }}
                      className={cn(
                        "w-10 h-7 flex items-center justify-center rounded-xl transition-all cursor-pointer",
                        isModeActive('expanded')
                          ? "bg-proton-accent/20 text-proton-accent border border-proton-accent/30 shadow-[0_0_8px_rgba(0,242,255,0.15)]"
                          : "text-proton-muted hover:text-proton-accent hover:bg-white/5 border border-transparent"
                      )}
                      title={language === 'ka' ? 'გაშლილი: სრული მენიუ (~280px)' : 'Expanded: Full sidebar (~280px)'}
                    >
                      <PanelLeft size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSidebarDisplayMode('compact');
                        setIsSidebarHovered(false);
                      }}
                      className={cn(
                        "w-10 h-7 flex items-center justify-center rounded-xl transition-all cursor-pointer",
                        isModeActive('compact')
                          ? "bg-proton-accent/20 text-proton-accent border border-proton-accent/30 shadow-[0_0_8px_rgba(0,242,255,0.15)]"
                          : "text-proton-muted hover:text-proton-accent hover:bg-white/5 border border-transparent"
                      )}
                      title={language === 'ka' ? 'ხატულები: მხოლოდ ხატულები (~80px)' : 'Icons: Compact icon bar (~80px)'}
                    >
                      <LayoutGrid size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSidebarDisplayMode('hover');
                        setIsSidebarHovered(false);
                      }}
                      className={cn(
                        "w-10 h-7 flex items-center justify-center rounded-xl transition-all cursor-pointer",
                        isModeActive('hover')
                          ? "bg-proton-accent/20 text-proton-accent border border-proton-accent/30 shadow-[0_0_8px_rgba(0,242,255,0.15)]"
                          : "text-proton-muted hover:text-proton-accent hover:bg-white/5 border border-transparent"
                      )}
                      title={language === 'ka' ? 'კურსორზე გაშლა: მაუსის მიტანისას გაშლა' : 'Expand on Hover'}
                    >
                      <MousePointer size={14} />
                    </button>
                  </div>
                )}

                {/* 2. User Profile Card */}
                <div className={cn(
                  "p-1.5 rounded-3xl bg-proton-bg/40 border border-proton-border/50 group cursor-pointer transition-all duration-500 hover:border-proton-accent/30 overflow-hidden shadow-sm w-full",
                  !isEffectiveExpanded && "md:rounded-2xl"
                )} onClick={() => {
                  if (!user) {
                    openAuthModal('login');
                    return;
                  }
                  handleViewChange('profile');
                }}>
                  <div className={cn("flex items-center", isEffectiveExpanded ? "gap-3" : "justify-center")}>
                    <div className="w-10 h-10 rounded-2xl bg-proton-accent flex items-center justify-center text-proton-bg font-bold shadow-xl group-hover:scale-105 transition-all overflow-hidden shrink-0 border border-white/10">
                      {userProfile.avatar ? (
                        <img src={userProfile.avatar} alt="Avatar" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      ) : user?.photoURL ? (
                        <img src={user.photoURL} alt="Avatar" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      ) : (
                        <span className="text-sm font-black uppercase">{(userProfile.name || user?.displayName || user?.email || 'U').charAt(0).toUpperCase()}</span>
                      )}
                    </div>
                    <AnimatePresence mode="wait">
                      {isEffectiveExpanded && (
                        <motion.div 
                          initial={{ opacity: 0, x: -20 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -20 }}
                          className="flex flex-col min-w-0"
                        >
                          <span className="text-xs font-bold text-proton-text truncate uppercase tracking-tight leading-none mb-1">
                            {user ? (user.displayName || 'User') : (language === 'ka' ? 'ავტორიზაცია' : 'Sign In')}
                          </span>
                          <span className="text-[10px] font-medium text-proton-accent/70 truncate tracking-widest uppercase">
                            {user ? (language === 'ka' ? 'ვერიფიცირებული პროფილი' : 'Verified Account') : (language === 'ka' ? 'კავშირგარეშე' : 'Offline Access')}
                          </span>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </motion.aside>
            )}

      {/* Mobile Control Hub Menu Popover (Authenticated users only) */}
      <AnimatePresence>
        {user && isMobileControlOpen && (
          <>
            {/* Backdrop to close */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMobileControlOpen(false)}
              className="md:hidden fixed inset-0 bg-black/60 backdrop-blur-sm"
              style={{ zIndex: 45 }}
            />
            
            {/* Floating Menu Card */}
            <motion.div
              ref={mobileControlHubRef}
              id="mobile-control-hub"
              role="dialog"
              aria-modal="true"
              aria-label={language === 'ka' ? 'მართვის პანელი' : 'Control Hub'}
              tabIndex={-1}
              initial={{ opacity: 0, y: 50, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 50, scale: 0.95 }}
              transition={{ type: "spring", damping: 25, stiffness: 350 }}
              className="md:hidden fixed bottom-20 left-4 right-4 bg-[#0c0d0f]/95 border border-proton-border shadow-[0_0_50px_rgba(0,0,0,0.8)] backdrop-blur-xl rounded-[28px] p-5 flex flex-col gap-3 outline-none"
              style={{ zIndex: 50 }}
            >
              {/* Title Header */}
              <div className="flex items-center justify-between pb-3 border-b border-white/5">
                <div className="flex items-center gap-2">
                  <Settings size={16} className="text-proton-accent" />
                  <span className="text-xs font-black uppercase tracking-wider text-proton-text-light">
                    {language === 'ka' ? 'პარამეტრები' : 'Settings'}
                  </span>
                </div>
                <button 
                  onClick={() => setIsMobileControlOpen(false)}
                  className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 text-proton-muted hover:text-white transition-all cursor-pointer"
                  title={language === 'ka' ? 'მართვის პანელის დახურვა' : 'Close control panel'}
                  aria-label={language === 'ka' ? 'მართვის პანელის დახურვა' : 'Close control panel'}
                >
                  <X size={16} />
                </button>
              </div>

              {/* Action Buttons */}
              <button
                onClick={() => {
                  handleViewChange('profile');
                  setIsMobileControlOpen(false);
                }}
                className={cn(
                  "min-h-[48px] flex items-center justify-between p-4 rounded-2xl border transition-all text-left cursor-pointer",
                  activeView === 'profile'
                    ? "bg-proton-accent/15 border-proton-accent/30 text-proton-accent"
                    : "bg-white/5 border-white/5 text-proton-text hover:bg-white/10"
                )}
              >
                <div className="flex items-center gap-3">
                  <UserIcon size={18} className={activeView === 'profile' ? "text-proton-accent" : "text-proton-muted"} />
                  <div>
                    <p className="text-sm font-black leading-none uppercase tracking-wide">
                      {language === 'ka' ? 'პირადი კაბინეტი' : 'Personal Cabinet'}
                    </p>
                    <p className="text-[10px] opacity-60 mt-1 uppercase tracking-widest font-black text-proton-accent">
                      {language === 'ka' ? 'ჰაბი' : 'HUB'}
                    </p>
                  </div>
                </div>
                <ChevronRight size={16} className="opacity-50 text-proton-text" />
              </button>

              <button
                onClick={() => {
                  handleViewChange('settings');
                  setIsMobileControlOpen(false);
                }}
                className={cn(
                  "min-h-[48px] flex items-center justify-between p-4 rounded-2xl border transition-all text-left cursor-pointer",
                  activeView === 'settings'
                    ? "bg-proton-accent/15 border-proton-accent/30 text-proton-accent"
                    : "bg-white/5 border-white/5 text-proton-text hover:bg-white/10"
                )}
              >
                <div className="flex items-center gap-3">
                  <Settings size={18} className={activeView === 'settings' ? "text-proton-accent" : "text-proton-muted"} />
                  <div>
                    <p className="text-sm font-black leading-none uppercase tracking-wide">
                      {language === 'ka' ? 'სისტემის პარამეტრები' : 'System Settings'}
                    </p>
                    <p className="text-[10px] opacity-60 mt-1 uppercase tracking-widest font-black text-proton-accent">
                      AI & Customization
                    </p>
                  </div>
                </div>
                <ChevronRight size={16} className="opacity-50 text-proton-text" />
              </button>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Mobile Slide-out Navigation Drawer Overlay (Authenticated users only) */}
      <AnimatePresence>
        {user && isMobileNavDrawerOpen && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMobileNavDrawerOpen(false)}
              className="md:hidden fixed inset-0 bg-black/70 backdrop-blur-md z-[90]"
            />

            {/* Slide-over Drawer Panel */}
            <motion.div
              ref={mobileNavDrawerRef}
              id="mobile-nav-drawer"
              role="dialog"
              aria-modal="true"
              aria-label={language === 'ka' ? 'ნავიგაციის მენიუ' : 'Navigation Menu'}
              tabIndex={-1}
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: "spring", damping: 28, stiffness: 300 }}
              className="md:hidden fixed inset-y-0 right-0 w-80 max-w-[85vw] bg-proton-card/95 border-l border-proton-border shadow-2xl backdrop-blur-xl flex flex-col p-6 z-[95] overflow-y-auto custom-scrollbar-minimal outline-none"
            >
              {/* Drawer Header */}
              <div className="flex items-center justify-between pb-4 border-b border-proton-border/50">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-proton-accent/10 border border-proton-accent/30 flex items-center justify-center text-proton-accent">
                    <Grid size={16} />
                  </div>
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-wider text-proton-text">
                      {language === 'ka' ? 'ნავიგაცია' : 'Navigation Menu'}
                    </h3>
                    <p className="text-[9px] font-mono text-proton-muted">
                      {language === 'ka' ? 'PROTON მოდულები' : 'PROTON MODULES'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setIsMobileNavDrawerOpen(false)}
                  className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-proton-bg border border-proton-border text-proton-muted hover:text-proton-text flex items-center justify-center transition-all cursor-pointer"
                  title={language === 'ka' ? 'მენიუს დახურვა' : 'Close navigation menu'}
                  aria-label={language === 'ka' ? 'მენიუს დახურვა' : 'Close navigation menu'}
                >
                  <X size={18} />
                </button>
              </div>

              {/* View Links Section */}
              <div className="flex-1 py-4 space-y-5">
                {/* Mobile Quick Controls: Language & Notifications */}
                <div className="flex items-center gap-2 p-2 rounded-2xl bg-proton-bg/40 border border-proton-border/40">
                  {/* Language Selector */}
                  <div className="flex-1 flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-proton-card/60 border border-proton-border/50">
                    <div className="flex items-center gap-2">
                      <Globe size={14} className="text-proton-accent shrink-0" />
                      <span className="text-[10px] font-bold uppercase tracking-wider text-proton-text">
                        {language === 'ka' ? 'ენა' : 'Lang'}
                      </span>
                    </div>
                    <div className="flex bg-proton-bg/80 border border-proton-border/80 rounded-xl p-1 shrink-0 shadow-inner gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (language !== 'en') {
                            handleLanguageChange('en');
                            setTimeout(() => {
                              showToast('Language changed to English successfully!', 'success');
                            }, 50);
                          }
                        }}
                        aria-label={language === 'ka' ? 'ინტერფეისის ენის შეცვლა ინგლისურზე' : 'Switch language to English'}
                        className={cn(
                          "min-h-[44px] min-w-[44px] px-3 py-2 text-xs font-black rounded-lg transition-all uppercase tracking-wider flex items-center justify-center cursor-pointer",
                          language === 'en'
                            ? "bg-proton-accent text-proton-bg font-black shadow-sm"
                            : "text-proton-muted hover:text-proton-text"
                        )}
                      >
                        EN
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (language !== 'ka') {
                            handleLanguageChange('ka');
                            setTimeout(() => {
                              showToast('ინტერფეისის ენა შეიცვალა ქართულად!', 'success');
                            }, 50);
                          }
                        }}
                        aria-label={language === 'ka' ? 'ინტერფეისის ენის შეცვლა ქართულზე' : 'Switch language to Georgian'}
                        className={cn(
                          "min-h-[44px] min-w-[44px] px-3 py-2 text-xs font-black rounded-lg transition-all uppercase tracking-wider flex items-center justify-center cursor-pointer",
                          language === 'ka'
                            ? "bg-proton-accent text-proton-bg font-black shadow-sm"
                            : "text-proton-muted hover:text-proton-text"
                        )}
                      >
                        KA
                      </button>
                    </div>
                  </div>

                  {/* Notifications in Drawer */}
                  <div className="flex items-center justify-center p-1 rounded-xl bg-proton-card/60 border border-proton-border/50 shrink-0">
                    <NotificationCenter 
                      language={userProfile.language}
                      activeView={activeView}
                      setActiveView={(view) => {
                        handleViewChange(view);
                        setIsMobileNavDrawerOpen(false);
                      }}
                      showToast={showToast}
                      notificationsEnabled={userProfile.notifications !== false && userProfile.notificationsEnabled !== false}
                      isMobileDrawer={true}
                    />
                  </div>
                </div>

                {/* Main Hubs */}
                <div className="space-y-2">
                  <p className="text-[10px] font-black font-mono uppercase tracking-widest text-proton-muted px-1">
                    {language === 'ka' ? 'მთავარი ჰაბები' : 'Core Hubs'}
                  </p>
                  <div className="space-y-1">
                    {[
                      { id: 'dashboard', label: language === 'ka' ? 'მთავარი' : 'Home', icon: LayoutDashboard },
                      { id: 'business-hub', label: language === 'ka' ? 'ბიზნეს ჰაბი' : 'Business Hub', icon: Briefcase },
                      { id: 'creative-studio', label: language === 'ka' ? 'კრეატიული სტუდია' : 'Creative Studio', icon: Palette },
                      { id: 'market-hub', label: language === 'ka' ? 'მარკეტი' : 'Marketplace', icon: ShoppingBag },
                    ].map((item) => (
                      <button
                        key={item.id}
                        onClick={() => {
                          handleViewChange(item.id as View);
                          setIsMobileNavDrawerOpen(false);
                        }}
                        className={cn(
                          "w-full min-h-[48px] flex items-center justify-between px-3.5 py-3 rounded-2xl border transition-all text-left cursor-pointer",
                          activeView === item.id
                            ? "bg-proton-accent/15 border-proton-accent/40 text-proton-accent font-bold shadow-sm"
                            : "bg-proton-bg/40 border-proton-border/40 text-proton-text hover:bg-proton-accent/5 hover:border-proton-accent/20"
                        )}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1 pr-2">
                          <item.icon size={16} className={activeView === item.id ? "text-proton-accent shrink-0" : "text-proton-muted shrink-0"} />
                          <span className="text-xs font-bold uppercase tracking-wide leading-tight break-words">{item.label}</span>
                        </div>
                        <ChevronRight size={14} className={cn("transition-transform", activeView === item.id ? "text-proton-accent translate-x-0.5" : "text-proton-muted opacity-40")} />
                      </button>
                    ))}
                  </div>
                </div>

                {/* Applications & Modules */}
                <div className="space-y-2">
                  <p className="text-[10px] font-black font-mono uppercase tracking-widest text-proton-muted px-1">
                    {language === 'ka' ? 'აპლიკაციები & ინსტრუმენტები' : 'Modules & Applications'}
                  </p>
                  <div className="space-y-1">
                    {[
                      { id: 'clips', label: language === 'ka' ? 'PROTON კლიპები' : 'PROTON Clips', icon: Video, badge: language === 'ka' ? 'პირდაპირი' : 'LIVE' },
                      { id: 'blueprints', label: t.sidebar.blueprints, icon: WorkflowIcon },
                      { id: 'image', label: t.sidebar.image, icon: ImageIcon },
                      { id: 'translator', label: t.sidebar.translator, icon: Languages },
                      { id: 'copywriting', label: language === 'ka' ? 'კოპირაიტინგის სტუდია' : 'Copywriting Studio', icon: FileText },
                      { id: 'organizer', label: t.sidebar.organizer, icon: CalendarIcon },
                      { id: 'magnifier', label: t.sidebar.magnifier, icon: ZoomIn },
                      ...(userProfile.showCommercialHub ? [{ id: 'commercial', label: t.sidebar.commercial, icon: TrendingUp }] : []),
                    ].map((item) => (
                      <button
                        key={item.id}
                        onClick={() => {
                          handleViewChange(item.id as View);
                          setIsMobileNavDrawerOpen(false);
                        }}
                        className={cn(
                          "w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl border transition-all text-left cursor-pointer",
                          activeView === item.id
                            ? "bg-proton-accent/15 border-proton-accent/40 text-proton-accent font-bold shadow-sm"
                            : "bg-proton-bg/20 border-proton-border/30 text-proton-text hover:bg-proton-accent/5 hover:border-proton-accent/20"
                        )}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1 pr-2">
                          <item.icon size={15} className={activeView === item.id ? "text-proton-accent shrink-0" : "text-proton-muted shrink-0"} />
                          <span className="text-xs font-bold uppercase tracking-wide leading-tight break-words">{item.label}</span>
                        </div>
                        {item.badge ? (
                          <span className="px-1.5 py-0.5 rounded text-[8px] font-mono font-bold bg-proton-accent/20 text-proton-accent">{item.badge}</span>
                        ) : (
                          <ChevronRight size={14} className={cn("transition-transform", activeView === item.id ? "text-proton-accent translate-x-0.5" : "text-proton-muted opacity-40")} />
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Account & System */}
                <div className="space-y-2 pt-2 border-t border-proton-border/30">
                  <p className="text-[10px] font-black font-mono uppercase tracking-widest text-proton-muted px-1">
                    {language === 'ka' ? 'ანგარიში & სისტემა' : 'System & Cabinet'}
                  </p>
                  <div className="space-y-1">
                    <button
                      onClick={() => {
                        handleViewChange('profile');
                        setIsMobileNavDrawerOpen(false);
                      }}
                      className={cn(
                        "w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl border transition-all text-left cursor-pointer",
                        activeView === 'profile'
                          ? "bg-proton-accent/15 border-proton-accent/40 text-proton-accent font-bold"
                          : "bg-proton-bg/20 border-proton-border/30 text-proton-text hover:bg-proton-accent/5"
                      )}
                    >
                      <div className="flex items-center gap-3">
                        <UserIcon size={15} className={activeView === 'profile' ? "text-proton-accent" : "text-proton-muted"} />
                        <span className="text-xs font-bold uppercase tracking-wide">{language === 'ka' ? 'პირადი კაბინეტი' : 'Personal Cabinet'}</span>
                      </div>
                      <ChevronRight size={14} className="text-proton-muted opacity-40" />
                    </button>

                    <button
                      onClick={() => {
                        handleViewChange('settings');
                        setIsMobileNavDrawerOpen(false);
                      }}
                      className={cn(
                        "w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl border transition-all text-left cursor-pointer",
                        activeView === 'settings'
                          ? "bg-proton-accent/15 border-proton-accent/40 text-proton-accent font-bold"
                          : "bg-proton-bg/20 border-proton-border/30 text-proton-text hover:bg-proton-accent/5"
                      )}
                    >
                      <div className="flex items-center gap-3">
                        <Settings size={15} className={activeView === 'settings' ? "text-proton-accent" : "text-proton-muted"} />
                        <span className="text-xs font-bold uppercase tracking-wide">{language === 'ka' ? 'სისტემის პარამეტრები' : 'System Settings'}</span>
                      </div>
                      <ChevronRight size={14} className="text-proton-muted opacity-40" />
                    </button>

                    {/* Auth Action in Drawer */}
                    {user ? (
                      <button
                        onClick={() => {
                          handleSignOut();
                          setIsMobileNavDrawerOpen(false);
                        }}
                        className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 transition-all text-left cursor-pointer mt-1"
                      >
                        <div className="flex items-center gap-3">
                          <LogOut size={15} />
                          <span className="text-xs font-bold uppercase tracking-wide">{language === 'ka' ? 'გამოსვლა' : 'Sign Out'}</span>
                        </div>
                        <span className="text-[9px] font-mono text-rose-400/80 truncate max-w-[120px]">{user.email || user.displayName}</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          openAuthModal('login');
                          setIsMobileNavDrawerOpen(false);
                        }}
                        className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-proton-accent via-blue-500 to-indigo-600 text-proton-bg font-black text-xs uppercase tracking-wider shadow-md hover:brightness-110 transition-all cursor-pointer mt-1"
                      >
                        <LogIn size={15} />
                        <span>{language === 'ka' ? 'სისტემაში შესვლა' : 'Sign In'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Drawer Footer */}
              <div className="pt-4 border-t border-proton-border/50 flex items-center justify-between text-[10px] font-mono text-proton-muted">
                <span>PROTON Enterprise v2.5</span>
                <span className="text-proton-accent">{language === 'ka' ? 'აქტიური' : 'ONLINE'}</span>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Bottom Nav (Mobile Only, Authenticated users only) */}
      {user && (
        <MobileBottomNav
          isAuthenticated={true}
          isMobileNavVisible={isMobileNavVisible}
          isMobileControlOpen={isMobileControlOpen}
          activeView={activeView}
          currentPath={location.pathname}
          language={language}
          setIsMobileControlOpen={setIsMobileControlOpen}
          handleViewChange={handleViewChange}
          isSuppressedByOverlay={activeView === 'magnifier' || (((activeView as string) === 'market-hub' || (activeView as string) === 'market') && isMarketOverlayOpen)}
        />
      )}

      <main className="flex-1 min-w-0 min-h-0 h-full flex flex-col relative bg-proton-bg w-full overflow-hidden">
        {/* Dynamic Header */}
        <header className="h-14 md:h-16 shrink-0 border-b border-proton-border flex items-center justify-between px-2.5 sm:px-4 md:px-3 lg:px-8 gap-x-2 md:gap-x-2.5 lg:gap-x-6 flex-nowrap z-40 bg-proton-card/90 sticky top-0 backdrop-blur-md overflow-hidden lg:overflow-visible">
          {user && isMobileSearchOpen ? (
            <div className="flex lg:hidden items-center gap-2 w-full h-full animate-in fade-in duration-150">
              <div className="flex-1 min-w-0">
                <HeaderQuickSearch 
                  language={userProfile.language}
                  setActiveView={(view) => {
                    handleViewChange(view);
                    setIsMobileSearchOpen(false);
                  }}
                  setUiMode={(mode, targetView) => {
                    handleModeChange(mode, targetView);
                    setIsMobileSearchOpen(false);
                  }}
                  className="w-full"
                />
              </div>
              <button
                onClick={() => setIsMobileSearchOpen(false)}
                className="w-11 h-11 min-w-[44px] md:w-9 md:h-9 md:min-w-[36px] rounded-xl bg-proton-bg border border-proton-border text-proton-muted hover:text-proton-text flex items-center justify-center shrink-0 cursor-pointer transition-all"
                title={language === 'ka' ? 'დახურვა' : 'Close Search'}
                aria-label={language === 'ka' ? 'ძიების დახურვა' : 'Close search'}
              >
                <X size={16} />
              </button>
            </div>
          ) : (
            <>
              {/* Left Section: Sidebar Toggle (auth only) & Back to Home/Dashboard */}
              <div className="flex items-center gap-1.5 md:gap-2 lg:gap-3 shrink-0 min-w-0">
                {/* Desktop-only Sidebar Toggle (Authenticated users only) */}
                {user && (
                  <button 
                    type="button"
                    onClick={() => {
                      if (sidebarDisplayMode === 'expanded') {
                        setSidebarDisplayMode('compact');
                      } else if (sidebarDisplayMode === 'compact') {
                        setSidebarDisplayMode('expanded');
                      } else {
                        setSidebarDisplayMode('expanded');
                      }
                      setIsSidebarHovered(false);
                    }}
                    className="hidden md:flex w-9 sm:w-10 h-9 sm:h-10 min-w-[36px] sm:min-w-[40px] md:w-9 md:h-9 md:min-w-[36px] lg:w-10 lg:h-10 lg:min-w-[40px] rounded-xl bg-proton-bg border border-proton-border items-center justify-center text-proton-muted hover:text-proton-accent hover:border-proton-accent/30 transition-all duration-300 shrink-0 relative group shadow-sm hover:shadow-[0_0_12px_rgba(0,242,255,0.15)] cursor-pointer"
                    title={isEffectiveExpanded ? (language === 'ka' ? 'აკეცვა (ხატულები)' : 'Collapse to Icons') : (language === 'ka' ? 'გაშლა (სრული)' : 'Expand to Full')}
                    aria-label={language === 'ka' ? 'გვერდითი მენიუს გადართვა' : 'Toggle sidebar'}
                  >
                    <Grid size={16} className={cn("transition-transform duration-500 sm:w-[18px] sm:h-[18px]", isEffectiveExpanded ? "rotate-90 text-proton-accent" : "rotate-0 text-proton-muted group-hover:text-proton-accent")} />
                  </button>
                )}

                {/* Mobile: Compact brand badge on Dashboard, Back button on other views */}
                {user && activeView === 'dashboard' ? (
                  <div className="flex md:hidden items-center justify-center w-9 h-9 rounded-xl bg-proton-accent/10 border border-proton-accent/20 text-proton-accent font-black font-mono text-xs select-none">
                    P
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (!user) {
                        navigate(resolveHomeNavigationTarget(false));
                        return;
                      }
                      setUiMode('business');
                      handleViewChange('dashboard');
                    }}
                    className="flex items-center justify-center gap-1.5 px-2.5 sm:px-3 min-h-[44px] min-w-[44px] h-11 py-2 rounded-xl bg-proton-accent/10 border border-proton-accent/20 hover:bg-proton-accent/20 text-proton-accent hover:text-white text-[9px] sm:text-xs font-black font-mono uppercase tracking-wider transition-all duration-300 shadow-sm shrink-0 cursor-pointer"
                    title={user ? (language === 'ka' ? 'მთავარ გვერდზე დაბრუნება' : 'Back to Dashboard') : (language === 'ka' ? 'მთავარ გვერდზე დაბრუნება' : 'Back to Home')}
                    aria-label={user ? (language === 'ka' ? 'მთავარ გვერდზე დაბრუნება' : 'Back to dashboard') : (language === 'ka' ? 'მთავარ გვერდზე დაბრუნება' : 'Back to home')}
                  >
                    <ArrowLeft size={14} className="stroke-[2.5]" />
                    <span className="hidden xs:inline">{language === 'ka' ? 'მთავარი' : 'Home'}</span>
                  </button>
                )}
                
                {/* Desktop-only status indicators (Authenticated users) or Public brand label (Guests) */}
                {user ? (
                  <div className="hidden md:flex flex-col select-none min-w-0">
                    <div className="flex items-center gap-1.5 md:gap-2">
                      <div className={cn(
                        "w-1.5 h-1.5 rounded-full animate-pulse shrink-0",
                        systemHealth.status === 'optimal'
                          ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                          : systemHealth.status === 'degraded'
                            ? "bg-amber-400 shadow-[0_0_8px_#fbbf24]"
                            : "bg-rose-500 shadow-[0_0_8px_#f43f5e]"
                      )} />
                      <span className="text-[10px] sm:text-xs font-black tracking-widest text-proton-text uppercase font-mono truncate hidden lg:inline">
                        PROTON // {
                          activeView === 'dashboard'
                            ? (language === 'ka' ? 'მთავარი' : 'HOME')
                            : uiMode === 'business' 
                              ? (language === 'ka' ? 'ბიზნესი' : 'BUSINESS') 
                              : uiMode === 'creative' 
                                ? (language === 'ka' ? 'კრეატივი' : 'CREATIVE') 
                                : (language === 'ka' ? 'მარკეტი' : 'MARKET')
                        }
                      </span>
                      <SystemStatusBadge
                        status={systemHealth.status}
                        latency={systemHealth.latency}
                        lastChecked={systemHealth.lastChecked}
                        language={language}
                        onClick={() => systemHealth.checkHealth()}
                      />
                    </div>
                    <span className="hidden xl:block text-[8px] sm:text-[9px] font-mono text-proton-muted/80 mt-0.5 uppercase tracking-wide truncate max-w-[200px]">
                      {activeView === 'dashboard' ? (
                        language === 'ka' ? 'პერსონალური სამუშაო სივრცე' : 'Personal Workspace'
                      ) : uiMode === 'business' ? (
                        language === 'ka' ? 'ავტომატიზაცია და AI ასისტენტები' : 'Automation & AI Assistants Active'
                      ) : uiMode === 'creative' ? (
                        language === 'ka' ? 'კრეატიული სტუდია და ლოკალიზაცია' : 'Creative Studio & Localization'
                      ) : (
                        language === 'ka' ? 'მარკეტი & ვაჭრობა' : 'Marketplace & Orders'
                      )}
                    </span>
                  </div>
                ) : (
                  <div className="hidden md:flex items-center gap-2 select-none min-w-0">
                    <span className="text-xs font-black tracking-widest text-proton-text uppercase font-mono truncate">
                      PROTON // {activeView === 'clips' ? (language === 'ka' ? 'კლიპები' : 'CLIPS') : (language === 'ka' ? 'მარკეტი' : 'MARKET')}
                    </span>
                  </div>
                )}
              </div>

              {/* Center Section: Page Title on Mobile & Tablet, Quick Command Search Bar on Desktop */}
              <div className="flex items-center justify-center flex-1 min-w-0 px-1 sm:px-2 md:px-2 lg:px-4">
                {/* Mobile & Tablet compact view title with truncation */}
                <div className="flex lg:hidden items-center gap-1.5 min-w-0 select-none">
                  <span className="w-1.5 h-1.5 rounded-full bg-proton-accent shrink-0 animate-pulse" />
                  <span className="text-[11px] sm:text-xs font-black tracking-wider text-proton-text uppercase font-mono truncate whitespace-nowrap">
                    {activeView === 'dashboard'
                      ? (language === 'ka' ? 'მთავარი' : 'HOME')
                      : activeView === 'market-hub'
                        ? (language === 'ka' ? 'მარკეტი' : 'MARKETPLACE')
                        : activeView === 'clips'
                          ? (language === 'ka' ? 'PROTON კლიპები' : 'PROTON CLIPS')
                          : activeView === 'personas'
                            ? (language === 'ka' ? 'AI ასისტენტები' : 'AI ASSISTANTS')
                            : activeView === 'organizer'
                              ? (language === 'ka' ? 'ორგანიზატორი' : 'ORGANIZER')
                              : activeView === 'creative-studio'
                                ? (language === 'ka' ? 'კრეატიული სტუდია' : 'CREATIVE STUDIO')
                                : activeView === 'business-hub'
                                  ? (language === 'ka' ? 'ბიზნეს ჰაბი' : 'BUSINESS HUB')
                                  : activeView === 'blueprints' || activeView === 'workflows'
                                    ? (language === 'ka' ? 'სამუშაო პროცესები' : 'WORKFLOWS')
                                    : activeView === 'image'
                                      ? (language === 'ka' ? 'ვიზუალური სტუდია' : 'IMAGE STUDIO')
                                      : activeView === 'translator'
                                        ? (language === 'ka' ? 'AI მთარგმნელი' : 'AI TRANSLATOR')
                                        : activeView === 'copywriting'
                                          ? (language === 'ka' ? 'კოპირაიტინგი' : 'COPYWRITING')
                                          : activeView === 'magnifier'
                                            ? (language === 'ka' ? 'ვადის კონტროლი' : 'EXPIRY CONTROL')
                                            : activeView === 'profile'
                                              ? (language === 'ka' ? 'პირადი კაბინეტი' : 'PERSONAL CABINET')
                                              : activeView === 'settings'
                                                ? (language === 'ka' ? 'სისტემის პარამეტრები' : 'SYSTEM SETTINGS')
                                                : activeView === 'commercial'
                                                  ? (language === 'ka' ? 'კომერციული ჰაბი' : 'COMMERCIAL HUB')
                                                  : activeView === 'documentation'
                                                    ? (language === 'ka' ? 'დოკუმენტაცია' : 'DOCUMENTATION')
                                                    : activeView === 'compute'
                                                      ? (language === 'ka' ? 'სისტემები' : 'SYSTEMS')
                                                      : String(activeView).toUpperCase()}
                  </span>
                </div>

                {/* Desktop Search Bar & Workspace Shortcuts (Authenticated users only) */}
                {user && (
                  <>
                    <div className="hidden lg:flex items-center justify-center w-full max-w-xs xl:max-w-md min-w-0">
                      <HeaderQuickSearch 
                        language={userProfile.language}
                        setActiveView={handleViewChange}
                        setUiMode={handleModeChange}
                      />
                    </div>

                    <nav className="hidden xl:flex items-center justify-center gap-2 lg:gap-3 shrink-0 ml-3">
                      {(uiMode === 'business' ? [
                        { id: 'business-hub', label: language === 'ka' ? 'ბიზნეს ჰაბი' : 'Business Hub', icon: Briefcase },
                        { id: 'blueprints', label: t.sidebar.blueprints, icon: WorkflowIcon },
                        { id: 'magnifier', label: t.sidebar.magnifier, icon: ZoomIn },
                        ...(userProfile.showCommercialHub ? [{ id: 'commercial', icon: TrendingUp, label: t.sidebar.commercial }] : []),
                      ] : uiMode === 'creative' ? [
                        { id: 'creative-studio', label: language === 'ka' ? 'კრეატიული სტუდია' : 'Creative Studio', icon: Palette },
                        { id: 'image', label: t.sidebar.image, icon: ImageIcon },
                        { id: 'translator', label: t.sidebar.translator, icon: Languages },
                        { id: 'copywriting', label: language === 'ka' ? 'კოპირაიტინგის სტუდია' : 'Copywriting Studio', icon: FileText },
                      ] : [
                        { id: 'market-hub', label: t.sidebar.market, icon: ShoppingBag },
                        { id: 'clips', label: language === 'ka' ? 'PROTON კლიპები' : 'PROTON Clips', icon: Video },
                      ]).map((link) => (
                        <button
                          key={link.id}
                          onClick={() => handleViewChange(link.id as any)}
                          title={link.label}
                          className={cn(
                            "p-2 rounded-lg transition-all flex items-center justify-center shrink-0 cursor-pointer",
                            activeView === link.id ? "bg-proton-accent/10 text-proton-accent shadow-[0_0_15px_rgba(0,242,255,0.1)]" : "text-proton-muted hover:text-proton-text hover:bg-proton-accent/5"
                          )}
                        >
                          <link.icon size={16} />
                        </button>
                      ))}
                    </nav>
                  </>
                )}
              </div>
              
              {/* Right Section: Mobile Search & Menu Triggers (auth only) | Language & Auth Controls */}
              <div className="flex items-center justify-end gap-1.5 md:gap-2 lg:gap-3 shrink-0">
                {user && (
                  <>
                    {/* Mobile & Tablet Search Button */}
                    <button
                      onClick={() => setIsMobileSearchOpen(true)}
                      className="lg:hidden w-11 h-11 min-w-[44px] min-h-[44px] md:w-9 md:h-9 md:min-w-[36px] md:min-h-[36px] rounded-xl bg-proton-bg border border-proton-border text-proton-muted hover:text-proton-accent flex items-center justify-center shrink-0 transition-all cursor-pointer"
                      title={language === 'ka' ? 'ძიება' : 'Search'}
                      aria-label={language === 'ka' ? 'ძიების გახსნა' : 'Open search'}
                    >
                      <Search size={18} className="md:w-4 md:h-4" />
                    </button>

                    {/* Mobile-only Hamburger Menu Drawer Trigger */}
                    <button
                      onClick={() => setIsMobileNavDrawerOpen(prev => !prev)}
                      className={cn(
                        "md:hidden w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border transition-all shrink-0 flex items-center justify-center cursor-pointer",
                        isMobileNavDrawerOpen 
                          ? "bg-proton-accent/15 border-proton-accent/40 text-proton-accent" 
                          : "bg-proton-bg border-proton-border text-proton-muted hover:text-proton-accent"
                      )}
                      title={isMobileNavDrawerOpen ? (language === 'ka' ? 'მენიუს დახურვა' : 'Close Menu') : (language === 'ka' ? 'მენიუს გახსნა' : 'Open Menu')}
                      aria-label={isMobileNavDrawerOpen ? (language === 'ka' ? 'მენიუს დახურვა' : 'Close navigation menu') : (language === 'ka' ? 'მენიუს გახსნა' : 'Open navigation menu')}
                      aria-expanded={isMobileNavDrawerOpen}
                      aria-controls="mobile-nav-drawer"
                    >
                      {isMobileNavDrawerOpen ? <X size={18} /> : <Menu size={18} />}
                    </button>
                  </>
                )}

                {/* System / Guest Controls */}
                <div className={cn("items-center gap-1.5 md:gap-2 lg:gap-3 shrink-0", user ? "hidden md:flex" : "flex")}>
                  {/* Notification Center Hub (Authenticated users only) */}
                  {user && (
                    <NotificationCenter 
                      language={userProfile.language}
                      activeView={activeView}
                      setActiveView={handleViewChange}
                      showToast={showToast}
                      notificationsEnabled={userProfile.notifications !== false && userProfile.notificationsEnabled !== false}
                    />
                  )}

                  {/* Elegant Compact Language Selector for 1-click accessibility */}
                  <div className="flex bg-proton-bg/80 border border-proton-border/80 rounded-lg p-0.5 shrink-0 select-none shadow-sm backdrop-blur-subtle">
                    <button
                      type="button"
                      onClick={() => {
                        if (language !== 'en') {
                          handleLanguageChange('en');
                          setTimeout(() => {
                            showToast('Language changed to English successfully!', 'success');
                          }, 50);
                        }
                      }}
                      className={cn(
                        "px-1.5 sm:px-2 py-1 text-[9px] font-black rounded-md transition-all uppercase tracking-wider select-none cursor-pointer",
                        language === 'en' 
                          ? "bg-proton-accent text-proton-bg font-black shadow-sm" 
                          : "text-proton-muted hover:text-proton-text-light"
                      )}
                      title={language === 'ka' ? 'გადართვა ინგლისურზე' : 'Switch to English'}
                    >
                      EN
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (language !== 'ka') {
                          handleLanguageChange('ka');
                          setTimeout(() => {
                            showToast('ინტერფეისის ენა შეიცვალა ქართულად!', 'success');
                          }, 50);
                        }
                      }}
                      className={cn(
                        "px-1.5 sm:px-2 py-1 text-[9px] font-black rounded-md transition-all uppercase tracking-wider select-none cursor-pointer",
                        language === 'ka' 
                          ? "bg-proton-accent text-proton-bg font-black shadow-sm" 
                          : "text-proton-muted hover:text-proton-text-light"
                      )}
                      title={language === 'ka' ? 'გადართვა ქართულზე' : 'Switch to Georgian'}
                    >
                      KA
                    </button>
                  </div>

                  {user ? (
                    <button 
                      onClick={handleSignOut}
                      className="w-8 sm:w-10 h-8 sm:h-10 rounded-lg bg-proton-bg border border-proton-border flex items-center justify-center text-proton-muted hover:text-red-500 hover:border-red-500 transition-all shrink-0 cursor-pointer"
                      title={language === 'ka' ? 'ანგარიშიდან გასვლა' : 'Sign Out'}
                    >
                      <LogOut size={16} className="sm:w-[18px] sm:h-[18px]" />
                    </button>
                  ) : (
                    <button 
                      type="button"
                      onClick={() => openAuthModal('login')}
                      className="px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-lg bg-gradient-to-r from-proton-accent via-blue-500 to-indigo-600 hover:brightness-110 text-proton-bg font-black text-[10px] sm:text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-md transition-all shrink-0 cursor-pointer"
                      title={language === 'ka' ? 'შესვლა' : 'Sign In'}
                    >
                      <LogIn size={14} />
                      <span>{language === 'ka' ? 'შესვლა' : 'Sign In'}</span>
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </header>

        <div 
          ref={mainScrollContainerRef}
          id="main-scroll-container"
          className={cn(
            "flex-1 min-h-0 w-full relative z-10 flex flex-col",
            (activeView === 'personas' || activeView === 'clips' || activeView === 'magnifier') ? "overflow-hidden" : "overflow-y-auto overscroll-y-contain custom-scrollbar-minimal"
          )}
        >
          {/* Custom Mobile Pull-to-Refresh Indicator */}
          <PullToRefreshIndicator 
            pullDistance={pullDistance} 
            threshold={70} 
            isRefreshing={isPullRefreshing} 
            language={userProfile.language} 
          />

          <div 
            className={cn(
              "w-full flex-1 min-h-0 flex flex-col",
              activeView === 'magnifier'
                ? "h-full w-full flex-1 flex flex-col min-h-0 overflow-hidden max-w-none p-0 pb-[env(safe-area-inset-bottom,0px)] md:pb-0"
                : (activeView === 'personas' || activeView === 'clips')
                  ? cn(
                      "h-full w-full flex-1 flex flex-col min-h-0 overflow-hidden max-w-none p-0 md:pb-0",
                      user ? "pb-[calc(4rem+env(safe-area-inset-bottom,0px))]" : "pb-[env(safe-area-inset-bottom,0px)]"
                    )
                  : "max-w-7xl mx-auto px-4 sm:px-6 md:px-10 pt-6 md:pt-10 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:pb-12"
            )}
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={activeView}
                initial={(activeView === 'personas' || activeView === 'clips' || activeView === 'magnifier') ? { opacity: 0 } : { opacity: 0, y: 15 }}
                animate={(activeView === 'personas' || activeView === 'clips' || activeView === 'magnifier') ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={(activeView === 'personas' || activeView === 'clips' || activeView === 'magnifier') ? { opacity: 0 } : { opacity: 0, y: -15 }}
                transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
                className={cn(
                  "w-full flex-1 min-h-0 flex flex-col",
                  (activeView === 'personas' || activeView === 'clips' || activeView === 'magnifier') ? "h-full overflow-hidden" : ""
                )}
              >

                <ViewErrorBoundary 
                  viewName={String(activeView)} 
                  language={userProfile.language}
                  onBack={() => {
                    if (!user) {
                      navigate(resolveHomeNavigationTarget(false));
                      return;
                    }
                    setActiveView('dashboard');
                  }}
                >
                  {activeView === 'dashboard' && (
                    <DashboardView 
                      setActiveView={setActiveView}
                      language={userProfile.language}
                      setUiMode={handleModeChange}
                      systemHealth={systemHealth}
                      tasks={tasks}
                      onOpenOrganizerFocus={handleOpenOrganizerFocus}
                    />
                  )}
                  {activeView === 'business-hub' && (
                    <Suspense fallback={
                      <div className="h-[400px] flex flex-col items-center justify-center text-proton-muted/50 font-mono text-xs gap-3">
                        <Loader2 className="animate-spin text-proton-accent" size={24} />
                        <span className="uppercase tracking-widest">
                          {userProfile.language === 'ka' ? 'ბიზნეს ჰაბი იტვირთება...' : 'Loading Business Hub...'}
                        </span>
                      </div>
                    }>
                      <BusinessHubView 
                        language={userProfile.language}
                        setActiveView={setActiveView}
                        personasCount={personas.length}
                        workflowsCount={workflows.length}
                        tasksCount={tasks.filter(t => !t.completed).length}
                        userEmail={user?.email || ''}
                      />
                    </Suspense>
                  )}
                  {activeView === 'personas' && (
                    <Suspense fallback={
                      <div className="h-[400px] flex flex-col items-center justify-center text-proton-muted/50 font-mono text-xs gap-3">
                        <Loader2 className="animate-spin text-proton-accent" size={24} />
                        <span className="uppercase tracking-widest">
                          {userProfile.language === 'ka' ? 'AI ასისტენტები იტვირთება...' : 'Loading AI Assistants...'}
                        </span>
                      </div>
                    }>
                      <PersonasView 
                        history={chatHistory} 
                        onNewMessage={handleNewMessage} 
                        customAvatars={personaAvatars}
                        onUpdateAvatar={handleUpdateAvatar}
                        personas={personas}
                        onUpdatePersonas={handleUpdatePersonas}
                        aiSettings={aiSettings}
                        setLastGeminiMetadata={setLastGeminiMetadata}
                        workflows={workflows}
                        tasks={tasks}
                        uiMode={uiMode === 'market' ? 'business' : uiMode}
                        isCreativeMode={isCreativeMode || isAdmin}
                        initialPersonaId={selectedPersonaId}
                        favoritePersonaIds={favoritePersonaIds}
                        onToggleFavorite={handleToggleFavoritePersona}
                        language={userProfile.language}
                        user={user}
                        isAdmin={isAdmin}
                        checkAndIncrementAiQuota={checkAndIncrementAiQuota}
                      />
                    </Suspense>
                  )}
                  {activeView === 'image' && <ImageView uiMode={uiMode === 'market' ? 'business' : uiMode} isCreativeMode={isCreativeMode || isAdmin} language={userProfile.language} isAdmin={isAdmin} checkAndIncrementAiQuota={checkAndIncrementAiQuota} onBack={() => handleViewChange('creative-studio')} />}
                  {activeView === 'creative-studio' && (
                    <Suspense fallback={
                      <div className="h-[400px] flex flex-col items-center justify-center text-proton-muted/50 font-mono text-xs gap-3">
                        <Loader2 className="animate-spin text-proton-accent" size={24} />
                        <span className="uppercase tracking-widest">
                          {userProfile.language === 'ka' ? 'კრეატიული სტუდია იტვირთება...' : 'Loading Creative Studio...'}
                        </span>
                      </div>
                    }>
                      <CreativeStudioHub 
                        language={userProfile.language} 
                        setActiveView={handleViewChange} 
                        setUiMode={handleModeChange} 
                      />
                    </Suspense>
                  )}
                  {activeView === 'copywriting' && (
                    <Suspense fallback={
                      <div className="h-[400px] flex flex-col items-center justify-center text-proton-muted/50 font-mono text-xs gap-3">
                        <Loader2 className="animate-spin text-proton-accent" size={24} />
                        <span className="uppercase tracking-widest">
                          {userProfile.language === 'ka' ? 'კოპირაიტინგის სტუდია იტვირთება...' : 'Loading Copywriting Studio...'}
                        </span>
                      </div>
                    }>
                      <CopywritingView 
                        language={userProfile.language} 
                        onBack={() => handleViewChange('creative-studio')} 
                        checkAndIncrementAiQuota={checkAndIncrementAiQuota}
                        setActiveView={handleViewChange}
                        setUiMode={handleModeChange}
                      />
                    </Suspense>
                  )}
                  {(activeView === 'blueprints' || activeView === 'workflows') && (
                    <WorkflowsView 
                      workflows={workflows}
                      setWorkflows={setWorkflows}
                      personas={personas}
                      user={user}
                      uiMode={uiMode === 'market' ? 'business' : uiMode}
                      language={userProfile.language}
                      isCreativeMode={isCreativeMode || isAdmin}
                      isAdmin={isAdmin}
                      checkAndIncrementAiQuota={checkAndIncrementAiQuota}
                    />
                  )}

                  {activeView === 'finance' && (
                    <Navigate to="/dashboard" replace />
                  )}
                  {activeView === 'organizer' && (
                    <Suspense fallback={
                      <div className="min-h-[400px] flex flex-col items-center justify-center text-proton-muted/50 font-mono text-xs gap-3">
                        <Loader2 className="animate-spin text-proton-accent" size={24} />
                        <span className="uppercase tracking-widest">{userProfile.language === 'ka' ? 'სამუშაო სივრცის ორგანიზატორი იტვირთება...' : 'Loading Workspace Organizer...'}</span>
                      </div>
                    }>
                      <OrganizerView 
                        language={userProfile.language}
                        workflows={workflows}
                        tasks={organizerVisibleTasks}
                        projects={projects}
                        onCreateProject={handleCreateProject}
                        onEditProject={handleEditProject}
                        onDeleteProject={handleDeleteProject}
                        onAddTask={handleAddTask}
                        onToggleTask={handleToggleTask}
                        onDeleteTask={handleDeleteTask}
                        onEditTask={handleEditTask}
                        onAiSuggest={handleAiSuggestTasks}
                        uiMode={uiMode === 'market' ? 'business' : uiMode}
                        theme={theme}
                        setTheme={handleGlobalThemeChange}
                        onNavigateView={handleViewChange}
                        initialViewMode={organizerInitialViewMode}
                        onConsumeInitialViewMode={() => setOrganizerInitialViewMode(undefined)}
                        focusTimer={focusTimer}
                      />
                    </Suspense>
                  )}
                  {activeView === 'magnifier' && (
                    <Suspense fallback={
                      <div className="h-full min-h-[320px] flex flex-col items-center justify-center text-proton-muted/50 font-mono text-xs gap-3">
                        <Loader2 className="animate-spin text-proton-accent" size={24} />
                        <span className="uppercase tracking-widest">
                          {userProfile.language === 'ka' ? 'ვადის კონტროლი იტვირთება...' : 'Loading Expiry Control...'}
                        </span>
                      </div>
                    }>
                      <SmartMagnifierView language={userProfile.language} />
                    </Suspense>
                  )}
                  {activeView === 'compute' && (
                    isAdmin ? (
                      <SystemsView 
                        metadata={lastGeminiMetadata} 
                        aiSettings={aiSettings} 
                        setAiSettings={setAiSettings} 
                        isFirestoreActive={isFirestoreActive} 
                        language={userProfile.language}
                        uiMode={uiMode === 'market' ? 'business' : uiMode}
                      />
                    ) : (
                      <div className="p-12 text-center text-proton-muted font-mono space-y-2">
                        <p className="font-bold uppercase tracking-widest text-sm text-amber-400">
                          {userProfile.language === 'ka' ? 'წვდომა შეზღუდულია' : 'Access Restricted'}
                        </p>
                        <p className="text-xs">
                          {userProfile.language === 'ka' ? 'ეს გვერდი განკუთვნილია მხოლოდ დეველოპერისთვის.' : 'This view is reserved for system developers only.'}
                        </p>
                      </div>
                    )
                  )}
                  {activeView === 'profile' && (
                    <Suspense fallback={
                      <div className="min-h-[400px] flex flex-col items-center justify-center text-proton-muted/50 font-mono text-xs gap-3">
                        <Loader2 className="animate-spin text-proton-accent" size={24} />
                        <span className="uppercase tracking-widest font-bold">
                          {userProfile.language === 'ka' ? 'პირადი კაბინეტი იტვირთება...' : 'Loading Personal Cabinet...'}
                        </span>
                      </div>
                    }>
                      <CabinetView 
                        profile={userProfile} 
                        onUpdateProfile={handleUpdateUserProfile}
                      />
                    </Suspense>
                  )}
                  {activeView === 'settings' && (
                    <Suspense fallback={
                      <div className="min-h-[400px] flex flex-col items-center justify-center text-proton-muted/50 font-mono text-xs gap-3">
                        <Loader2 className="animate-spin text-proton-accent" size={24} />
                        <span className="uppercase tracking-widest font-bold">
                          {userProfile.language === 'ka' ? 'სისტემის პარამეტრები იტვირთება...' : 'Loading System Settings...'}
                        </span>
                      </div>
                    }>
                      <SettingsView 
                        userProfile={userProfile}
                        setUserProfile={setUserProfile}
                        aiSettings={aiSettings}
                        setAiSettings={setAiSettings}
                        theme={theme}
                        setTheme={handleGlobalThemeChange}
                        themeSchedule={themeSchedule}
                        onUpdateThemeSchedule={handleUpdateThemeSchedule}
                        onCurrencyChange={handlePreferredCurrencyChange}
                        language={userProfile.language}
                        uiMode={uiMode === 'market' ? 'business' : uiMode}
                        setUiMode={handleModeChange}
                        isAdmin={isAdmin}
                      />
                    </Suspense>
                  )}
                  {activeView === 'documentation' && (
                    <DocumentationView language={userProfile.language} />
                  )}
                  {activeView === 'commercial' && (
                    <Suspense fallback={
                      <div className="min-h-[450px] flex flex-col items-center justify-center text-proton-muted/50 font-mono text-xs gap-3">
                        <Loader2 className="animate-spin text-proton-accent" size={24} />
                        <span className="uppercase tracking-widest font-bold">
                          {userProfile.language === 'ka' ? 'კომერციული ჰაბი იტვირთება...' : 'Loading Commercial Hub...'}
                        </span>
                      </div>
                    }>
                      <CommercialHub language={userProfile.language} />
                    </Suspense>
                  )}
                  {activeView === 'clips' && (
                    <Suspense fallback={
                      <div className="min-h-[450px] flex flex-col items-center justify-center text-proton-muted/50 font-mono text-xs gap-3">
                        <Loader2 className="animate-spin text-proton-accent" size={24} />
                        <span className="uppercase tracking-widest font-bold">
                          {userProfile.language === 'ka' ? 'PROTON კლიპები იტვირთება...' : 'Loading PROTON Clips...'}
                        </span>
                      </div>
                    }>
                      <ClipsView 
                        language={userProfile.language} 
                        setActiveView={handleViewChange} 
                        user={user} 
                        userProfile={userProfile}
                        onOpenAuthModal={() => openAuthModal('login')}
                      />
                    </Suspense>
                  )}
                </ViewErrorBoundary>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </main>

      <AnimatePresence>
        {showLogs && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] bg-proton-bg/90 backdrop-blur-xl flex items-center justify-center p-4 sm:p-8"
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="w-full max-w-4xl h-[80vh] proton-glass rounded-[40px] border border-proton-border flex flex-col overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between p-6 border-b border-proton-border">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-proton-accent/10 text-proton-accent flex items-center justify-center">
                    <Terminal size={20} />
                  </div>
                  <div>
                    <h3 className="font-black text-lg tracking-tight uppercase">
                      {language === 'ka' ? 'სისტემური მოვლენების ჟურნალი' : 'System Activity Log'}
                    </h3>
                    <p className="text-[10px] font-bold text-proton-muted uppercase tracking-widest leading-none">
                      {language === 'ka' ? 'მდგომარეობის მონიტორინგი' : 'Activity Monitoring'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button 
                    onClick={() => setLogs([])}
                    className="px-4 py-2 rounded-xl border border-proton-border text-[10px] font-black uppercase tracking-widest hover:bg-red-500/10 hover:text-red-500 transition-all"
                  >
                    {language === 'ka' ? 'გასუფთავება' : 'Clear Log'}
                  </button>
                  <button 
                    onClick={() => setShowLogs(false)}
                    aria-label={language === 'ka' ? 'დახურვა' : 'Close'}
                    className="p-3 rounded-xl hover:bg-proton-accent/10 text-proton-muted hover:text-proton-text transition-all"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 custom-scrollbar font-mono text-[11px] space-y-2">
                {logs.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-proton-muted opacity-40 italic">
                    <Database size={40} className="mb-4" />
                    {language === 'ka' ? 'მოვლენები ჯერ არ დაფიქსირებულა.' : 'No events recorded yet.'}
                  </div>
                ) : (
                  logs.map((log) => (
                    <div 
                      key={log.id}
                      className={cn(
                        "p-4 rounded-2xl border transition-all hover:bg-white/[0.02]",
                        log.type === 'error' ? "bg-red-500/5 border-red-500/20 text-red-400" :
                        log.type === 'warning' ? "bg-amber-500/5 border-amber-500/20 text-amber-400" :
                        "bg-proton-accent/5 border-proton-accent/20 text-proton-accent"
                      )}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-black px-2 py-0.5 rounded bg-black/20 text-[9px]">{new Date(log.timestamp).toLocaleTimeString()}</span>
                        <span className="uppercase font-black text-[9px] tracking-widest">{log.type}</span>
                      </div>
                      <p className="font-bold leading-relaxed">{log.message}</p>
                      {log.data && (
                        <details className="mt-2 text-proton-text">
                          <summary className="cursor-pointer hover:underline opacity-60 text-[9px] uppercase font-black tracking-widest">
                            {language === 'ka' ? 'დეტალების ნახვა' : 'View details'}
                          </summary>
                          <pre className="mt-2 p-3 bg-black/40 rounded-xl overflow-x-auto text-[10px] opacity-80 border border-white/5 whitespace-pre-wrap">
                            {JSON.stringify(log.data, null, 2)}
                          </pre>
                        </details>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="p-6 bg-black/20 border-t border-proton-border flex items-center justify-between">
                <span className="text-[10px] font-black text-proton-muted uppercase tracking-[0.2em]">
                  {language === 'ka' ? `ჩანაწერები: ${logs.length}` : `Entries: ${logs.length}`}
                </span>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                  <span className="text-[10px] font-black text-proton-muted uppercase tracking-[0.2em]">
                    {language === 'ka' ? 'კავშირი აქტიურია' : 'Connected'}
                  </span>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showOptimizationModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowOptimizationModal(false)}
              className="absolute inset-0 bg-black/60 backdrop-blur-md"
            />
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="relative bg-proton-card w-full max-w-lg rounded-[50px] border border-proton-border shadow-2xl overflow-hidden"
            >
              <div className="w-full bg-proton-accent p-8 text-proton-on-accent relative">
                <div className="absolute top-0 right-0 p-10 opacity-10 pointer-events-none">
                  <Activity size={120} />
                </div>
                <div className="space-y-2 relative z-10">
                  <div className="flex items-center gap-3 mb-2">
                    <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center">
                      <Zap size={24} />
                    </div>
                    <span className="text-xs font-bold uppercase tracking-[0.3em] opacity-80">{t.dashboard.optimization_title}</span>
                  </div>
                  <h3 className="text-3xl font-black tracking-tighter uppercase">{t.dashboard.system_sync}</h3>
                  <p className="text-sm text-proton-on-accent/80 font-medium max-w-xs">{t.dashboard.optimization_desc}</p>
                </div>
              </div>

              <div className="p-8 space-y-6">
                <div className="grid grid-cols-2 gap-4">
                  {[
                    { label: t.sidebar.dashboard, status: language === 'ka' ? 'აქტიური' : 'Online', color: 'text-green-400', icon: LayoutDashboard },
                    { label: t.sidebar.organizer, status: language === 'ka' ? 'აქტიური' : 'Online', color: 'text-green-400', icon: CalendarIcon },
                    { label: t.sidebar.blueprints, status: language === 'ka' ? 'განახლება' : 'Updating', color: 'text-amber-400', icon: WorkflowIcon },
                    { label: t.sidebar.translator, status: language === 'ka' ? 'აქტიური' : 'Online', color: 'text-green-400', icon: Languages },
                  ].map((sys) => (
                    <div key={sys.label} className="p-4 rounded-3xl bg-proton-bg border border-proton-border flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-proton-card border border-proton-border flex items-center justify-center text-proton-muted">
                        <sys.icon size={18} />
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-proton-muted uppercase tracking-widest leading-none mb-1">{sys.label}</p>
                        <p className={cn("text-xs font-black uppercase tracking-widest", sys.color)}>{sys.status}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-4">
                  <div className="flex justify-between items-center text-[10px] font-bold uppercase tracking-[0.2em] text-proton-muted px-2">
                    <span>{t.dashboard.sync_progress}</span>
                    <span className="text-proton-accent">84%</span>
                  </div>
                  <div className="h-2 w-full bg-proton-bg rounded-full overflow-hidden border border-proton-border">
                    <motion.div 
                      initial={{ width: "30%" }}
                      animate={{ width: "84%" }}
                      transition={{ duration: 0.8, ease: "easeOut" }}
                      className="h-full bg-proton-accent shadow-[0_0_15px_rgba(0,242,255,0.5)]"
                    />
                  </div>
                </div>

                <div className="bg-proton-bg p-5 rounded-3xl border border-proton-border border-dashed">
                  <div className="flex items-center gap-3 mb-2">
                    <ShieldCheck size={16} className="text-proton-accent" />
                    <span className="text-[10px] font-bold text-proton-text uppercase tracking-widest">{t.dashboard.security_verification}</span>
                  </div>
                  <p className="text-[11px] text-proton-muted font-medium leading-relaxed italic">
                    "{t.dashboard.security_msg}"
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-4">
                  <button 
                    onClick={() => setShowOptimizationModal(false)}
                    className="flex-1 py-5 bg-proton-accent text-proton-on-accent rounded-[32px] font-bold text-sm shadow-2xl shadow-proton-accent/30 hover:brightness-110 active:scale-95 transition-all uppercase tracking-[0.2em]"
                  >
                    {t.dashboard.optimization_btn}
                  </button>
                  <button 
                    onClick={() => {
                      setIsSafeMode(true);
                      setShowOptimizationModal(false);
                    }}
                    className="flex-1 py-5 bg-transparent border-2 border-proton-border text-proton-muted rounded-[32px] font-bold text-xs hover:border-proton-accent hover:text-proton-accent transition-all uppercase tracking-[0.2em]"
                  >
                    {language === 'ka' ? 'უსაფრთხო რეჟიმი' : 'Safe Mode'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showBetaModal && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 sm:p-6 select-none font-sans">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowBetaModal(false)}
              className="absolute inset-0 bg-black/85 backdrop-blur-2xl"
            />
            <motion.div 
              initial={{ scale: 0.95, opacity: 0, y: 30 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 30 }}
              transition={{ type: "spring", duration: 0.5, bounce: 0.15 }}
              className="relative bg-proton-card/93 w-full max-w-lg rounded-[40px] border border-red-500/35 shadow-[0_0_50px_rgba(239,68,68,0.15)] overflow-hidden text-center p-8 sm:p-10 space-y-6"
            >
              {/* Outer Glowing Accents */}
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-[2px] bg-gradient-to-r from-transparent via-red-500/50 to-transparent" />
              
              <div className="flex flex-col items-center justify-center space-y-4">
                {/* Microanimated Locked Shield / Security Visual */}
                <div className="relative">
                  {/* Decorative rotating/pulsing ring */}
                  <motion.div 
                    animate={{ rotate: 360 }}
                    transition={{ repeat: Infinity, duration: 15, ease: "linear" }}
                    className="absolute -inset-4 rounded-full border border-dashed border-red-500/20"
                  />
                  <div className="w-16 h-16 rounded-full bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-500 shadow-[0_0_20px_rgba(239,68,68,0.2)]">
                    <Lock size={28} className="animate-pulse" />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] font-black uppercase tracking-[0.3em] text-red-500/80 font-mono">
                    {language === 'ka' ? 'წვდომის შეზღუდვა' : 'System Security'}
                  </div>
                  <h3 className="text-xl sm:text-2xl font-black tracking-widest text-proton-text uppercase font-sans">
                    {language === 'ka' ? 'PROTON Enterprise — ბეტა წვდომა' : 'PROTON Enterprise — Closed Beta'}
                  </h3>
                </div>
              </div>

              {/* Message Block */}
              <div className="space-y-4 py-4 border-y border-proton-border/40 text-left sm:text-center">
                <p className="text-sm font-bold text-proton-text leading-relaxed tracking-wide font-sans">
                  {language === 'ka'
                    ? 'ეს მოდული დროებით შეზღუდულია და იმყოფება დახურულ ტესტირებაში. ფუნქციონალი ხელმისაწვდომი გახდება შემდეგ ფაზაში.'
                    : 'This module is temporarily restricted and is undergoing closed beta testing. Full functionality will become available in the next phase.'}
                </p>
              </div>

              {/* Primary Interaction Button */}
              <button 
                onClick={() => setShowBetaModal(false)}
                className="w-full py-4 bg-gradient-to-r from-red-600 to-red-500 hover:from-red-500 hover:to-red-400 text-white rounded-3xl font-black text-xs uppercase tracking-[0.25em] shadow-[0_4px_20px_rgba(239,68,68,0.3)] hover:shadow-[0_4px_25px_rgba(239,68,68,0.45)] transition-all active:scale-98 tracking-widest cursor-pointer"
              >
                {language === 'ka' ? 'გასაგებია' : 'Got it'}
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {import.meta.env.DEV && <DebugPanel />}
    </div>
    );
  };

  return (
    <>
      {renderActiveRouteView()}

      <AnimatePresence>
        {showAuth && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[250] bg-black/80 backdrop-blur-xl flex items-start sm:items-center justify-center p-4 overflow-y-auto"
            onClick={closeAuthModal}
          >
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-md my-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <AuthFlow 
                key={authMode}
                initialMode={authMode}
                onGoogleSignIn={async () => {
                  await handleGoogleSignIn();
                  closeAuthModal();
                }} 
                onBack={closeAuthModal}
                language={language === 'ka' ? 'ka' : 'en'} 
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <CookieConsentBanner
        language={language === 'ka' ? 'ka' : 'en'}
        onOpenPrivacyPolicy={() => setCookieBannerPrivacyOpen(true)}
        forceOpen={cookiePreferencesOpen}
        onCloseForceOpen={() => setCookiePreferencesOpen(false)}
      />

      {cookieBannerPrivacyOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.market.legal.privacy_policy}
          className="fixed inset-0 z-[260] bg-[#0F172A]/60 backdrop-blur-xs overflow-y-auto p-4"
          onClick={() => setCookieBannerPrivacyOpen(false)}
        >
          <div
            className="max-w-4xl mx-auto my-8 rounded-2xl bg-[#FAFAFA] border border-[#E2E8F0] shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <LegalView
              type="privacy"
              language={language === 'ka' ? 'ka' : 'en'}
              t={t}
              currentTheme={{
                card: 'bg-white border-[#E2E8F0]',
                text: 'text-[#0F172A]',
                muted: 'text-[#475569]',
                accent: 'text-[#1D4ED8]',
              }}
              onBack={() => setCookieBannerPrivacyOpen(false)}
            />
          </div>
        </div>
      )}
    </>
  );
}