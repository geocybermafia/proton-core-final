import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useClipPlayback } from '../hooks/useClipPlayback';
import { 
  Plus, 
  ShoppingBag,
  HardDrive,
  Search, 
  ChevronUp, 
  ChevronDown, 
  X, 
  TrendingUp, 
  LogIn, 
  CheckCircle2, 
  HelpCircle,
  Video,
  Scissors,
  Trash2,
  AlertTriangle,
  Loader2
} from 'lucide-react';
import { 
  collection, 
  onSnapshot, 
  query, 
  orderBy, 
  addDoc, 
  doc, 
  updateDoc, 
  getDoc,
  getDocs, 
  serverTimestamp, 
  runTransaction,
  writeBatch
} from 'firebase/firestore';
import { db, auth, googleProvider, signInWithGoogleRobust } from '../firebase';
import { uploadClipVideo, deleteClipVideoFromStorage } from '../lib/storageUtils';
import { cn } from '../lib/utils';
import { useAuth } from '../contexts/AuthContext';
import { beginAuthVisitorLinkIntent, cancelAuthVisitorLinkIntent } from '../utils/marketAnalyticsClient';
import { acquireSignupGate, resolveIsNewGoogleUser, safeEnsureUserAcquisitionRecord } from '../lib/userAcquisition';
import { trackLoginSuccess, trackSignUpSuccess } from '../utils/analytics';
import { useSeller } from '../contexts/SellerContext';
import { useToast } from './Toast';
import { Clip, ClipComment, ClipIssue, MarketplaceItem, Order } from '../types';

import { PRESET_LOOPS } from './clips/types';
import {
  MarketOrderRuleError,
  getAuthoritativeAvailableStock,
  getMaxOrderQuantity,
  placeVerifiedOrderInTransaction
} from '../lib/marketOrderRules';
import {
  ClipSecurityError,
  addClipCommentInTransaction,
  assertCanEditClip,
  buildVerifiedClipCreatePayload,
  deleteClipAndCommentsInBatch,
  deleteClipCommentInTransaction,
  toggleClipLikeInTransaction,
  validateClipTrimBounds
} from '../lib/clipsSecurity';
import { isUniqueDigitalAssetListing } from '../lib/listingClassification';
import { ClipPlayer } from './clips/ClipPlayer';
import { ClipCommentsDrawer } from './clips/ClipCommentsDrawer';
import { ClipUploadModal } from './clips/ClipUploadModal';
import { ClipStoreDrawer } from './clips/ClipStoreDrawer';
import { ClipAutoFixModal } from './clips/ClipAutoFixModal';

const PENDING_COMMENT_TEXT_KEY = 'proton_pending_comment_text';
const PENDING_ACTION_TYPE_KEY = 'proton_pending_action_type';
const PENDING_CLIP_ID_KEY = 'proton_pending_clip_id';

// Simple IndexedDB wrapper for local caching of larger videos
const initDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB is not supported in this browser environment'));
      return;
    }
    try {
      const request = indexedDB.open('proton-clips-cache', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('videos')) {
          db.createObjectStore('videos');
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB access denied or private browsing restriction'));
    } catch (e) {
      reject(e);
    }
  });
};

const MAX_CACHE_ENTRIES = 10;

const saveVideoToLocalCache = async (id: string, file: File | Blob): Promise<void> => {
  try {
    const db = await initDB();

    // Asynchronously evict oldest entries if capacity exceeded without blocking current write
    setTimeout(() => {
      try {
        const cleanupTx = db.transaction('videos', 'readwrite');
        const store = cleanupTx.objectStore('videos');
        const countReq = store.count();
        countReq.onsuccess = () => {
          if (countReq.result >= MAX_CACHE_ENTRIES) {
            const keysReq = store.getAllKeys();
            keysReq.onsuccess = () => {
              const keys = keysReq.result;
              if (keys && keys.length >= MAX_CACHE_ENTRIES) {
                const toDelete = keys.slice(0, keys.length - MAX_CACHE_ENTRIES + 1);
                toDelete.forEach(k => store.delete(k));
              }
            };
          }
        };
      } catch (err) {
        // Non-blocking cleanup failure is safely ignored
      }
    }, 50);

    return new Promise((resolve, reject) => {
      try {
        const transaction = db.transaction('videos', 'readwrite');
        const store = transaction.objectStore('videos');
        const request = store.put(file, id);
        request.onsuccess = () => resolve();
        request.onerror = (e) => reject(request.error || e);
        transaction.onerror = (e) => reject(transaction.error || e);
        transaction.onabort = (e) => reject(transaction.error || new Error('IndexedDB storage quota exceeded or transaction aborted'));
      } catch (e) {
        reject(e);
      }
    });
  } catch (err) {
    console.warn("[IndexedDB] Could not cache video locally:", err);
  }
};

const deleteVideoFromLocalCache = async (id: string): Promise<void> => {
  try {
    const db = await initDB();
    const transaction = db.transaction('videos', 'readwrite');
    const store = transaction.objectStore('videos');
    store.delete(id);
  } catch (e) {
    console.warn("[IndexedDB] Deletion from local cache failed:", e);
  }
};

const getVideoDuration = (fileOrUrl: File | string): Promise<number> => {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      window.URL.revokeObjectURL(video.src);
      resolve(video.duration || 0);
    };
    video.onerror = () => {
      resolve(0);
    };
    if (typeof fileOrUrl === 'string') {
      video.src = fileOrUrl;
    } else {
      video.src = URL.createObjectURL(fileOrUrl);
    }
  });
};

const generateThumbnailFromVideoUrl = (videoUrl: string): Promise<string> => {
  return new Promise((resolve, reject) => {
    try {
      const video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.src = videoUrl;
      video.muted = true;
      video.playsInline = true;
      video.currentTime = 0.5;

      const handleLoadedData = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 360;
          canvas.height = 640;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
            cleanup();
            resolve(dataUrl);
          } else {
            cleanup();
            reject(new Error("Canvas context is not available"));
          }
        } catch (err) {
          cleanup();
          reject(err);
        }
      };

      const handleError = () => {
        cleanup();
        reject(new Error("Failed to load video for thumbnail generation"));
      };

      const cleanup = () => {
        video.removeEventListener('seeked', handleLoadedData);
        video.removeEventListener('error', handleError);
        video.src = '';
      };

      video.addEventListener('seeked', handleLoadedData);
      video.addEventListener('error', handleError);
    } catch (e) {
      reject(e);
    }
  });
};

export interface ClipsViewProps {
  language: 'en' | 'ka';
  listings?: MarketplaceItem[];
  onOpenAuthModal?: () => void;
  onOpenCreatorProfile?: (creatorId: string, creatorName: string, creatorAvatar?: string) => boolean | void | Promise<boolean | void>;
  setActiveView?: (view: any) => void;
  user?: any;
  userProfile?: any;
}

export const ClipsView: React.FC<ClipsViewProps> = ({
  language,
  listings = [],
  onOpenAuthModal,
  onOpenCreatorProfile: onOpenCreatorProfileProp,
  setActiveView
}) => {
  const { user: currentUser } = useAuth();
  const { sellerListings, allListings: sellerAllListings } = useSeller();
  const { showToast } = useToast();

  const [clips, setClips] = useState<Clip[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [likedClipIds, setLikedClipIds] = useState<{ [clipId: string]: boolean }>({});
  const likingInFlightRef = useRef<Set<string>>(new Set());
  const pendingActionInFlightRef = useRef<boolean>(false);
  const creatorProfileReqIdRef = useRef<number>(0);
  const isClipsMountedRef = useRef<boolean>(true);

  // Comment Drawer State
  const [isCommentsOpen, setIsCommentsOpen] = useState(false);
  const [activeClipForComments, setActiveClipForComments] = useState<Clip | null>(null);
  const [comments, setComments] = useState<ClipComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [localComments, setLocalComments] = useState<{ [clipId: string]: ClipComment[] }>({});
  const localCommentsRef = useRef<{ [clipId: string]: ClipComment[] }>({});
  useEffect(() => {
    localCommentsRef.current = localComments;
  }, [localComments]);

  // Creator Studio / Upload Modal State
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [uploadStep, setUploadStep] = useState<number>(1);
  const [newClipVideoUrl, setNewClipVideoUrl] = useState('');
  const [newClipCaption, setNewClipCaption] = useState('');
  const [newClipSound, setNewClipSound] = useState(PRESET_LOOPS[0].sound);
  const [newClipProductId, setNewClipProductId] = useState('');
  const [selectedPresetId, setSelectedPresetId] = useState<string>('potter-clay');
  const [localVideoFile, setLocalVideoFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [newClipThumbnail, setNewClipThumbnail] = useState<string>('');
  const [newClipDuration, setNewClipDuration] = useState<number>(0);
  const [isGeneratingThumbnail, setIsGeneratingThumbnail] = useState(false);
  const [videoQualityWarning, setVideoQualityWarning] = useState<{
    sizeMB: number;
    width: number;
    height: number;
    isHighRes: boolean;
    isLargeFile: boolean;
    isMovOrQuickTime?: boolean;
    isDecodeWarning?: boolean;
    acknowledged: boolean;
  } | null>(null);

  // Deterministic Object URL Lifecycle Ref
  const activeObjectUrlRef = useRef<string | null>(null);

  const revokeActiveObjectUrl = () => {
    if (activeObjectUrlRef.current) {
      try {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      } catch {
        // ignore
      }
      activeObjectUrlRef.current = null;
    }
  };

  // Revoke on component unmount
  useEffect(() => {
    isClipsMountedRef.current = true;
    return () => {
      isClipsMountedRef.current = false;
      creatorProfileReqIdRef.current += 1;
      revokeActiveObjectUrl();
    };
  }, []);

  // Playback & Filters State
  const [activeFilter, setActiveFilter] = useState<'none' | 'noir' | 'vintage' | 'warm' | 'glitch'>('none');
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [soundOverlay, setSoundOverlay] = useState<{ visible: boolean; muted: boolean }>({ visible: false, muted: false });
  const [doubleTapHearts, setDoubleTapHearts] = useState<{ [clipId: string]: boolean }>({});
  const [loadedVideoIds, setLoadedVideoIds] = useState<{ [clipId: string]: boolean }>({});
  const [bufferingVideoIds, setBufferingVideoIds] = useState<{ [clipId: string]: boolean }>({});
  const [failedVideoIds, setFailedVideoIds] = useState<{ [clipId: string]: boolean }>({});
  const [fallbackOverrideUrls, setFallbackOverrideUrls] = useState<{ [clipId: string]: string }>({});
  const [dynamicPlaceholderThumbnails, setDynamicPlaceholderThumbnails] = useState<{ [clipId: string]: string }>({});
  const [expandedCaptions, setExpandedCaptions] = useState<{ [clipId: string]: boolean }>({});

  // Auto-Fix State
  const [showAutoFixDialog, setShowAutoFixDialog] = useState(false);
  const [selectedClipForFix, setSelectedClipForFix] = useState<Clip | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [detectedIssues, setDetectedIssues] = useState<ClipIssue[]>([]);
  const [appliedFixes, setAppliedFixes] = useState<{ [clipId: string]: string[] }>({});
  const [previewingIssueId, setPreviewingIssueId] = useState<string | null>(null);

  // Shoppable & Tagging State
  const [taggingClip, setTaggingClip] = useState<Clip | null>(null);
  const [taggingProductId, setTaggingProductId] = useState<string>('');
  const [isSavingTag, setIsSavingTag] = useState(false);
  const [allListings, setAllListings] = useState<MarketplaceItem[]>([]);
  const [isLoadingListings, setIsLoadingListings] = useState(true);
  const [checkoutClip, setCheckoutClip] = useState<Clip | null>(null);
  const [checkoutQuantity, setCheckoutQuantity] = useState<number>(1);
  const [checkoutDeliveryNotes, setCheckoutDeliveryNotes] = useState<string>('');
  const [checkoutShippingDetails, setCheckoutShippingDetails] = useState({
    recipientName: currentUser?.displayName || '',
    phone: '',
    city: '',
    address: '',
    notes: ''
  });
  const [checkoutPaymentMethod, setCheckoutPaymentMethod] = useState<'proton_pay' | 'card' | 'crypto'>('proton_pay');
  const [isCheckingOut, setIsCheckingOut] = useState<boolean>(false);
  const [checkoutSuccessOrder, setCheckoutSuccessOrder] = useState<Order | null>(null);

  // Auth / Features Modals
  const [showFeaturesModal, setShowFeaturesModal] = useState(false);
  const [showAuthModalPrompt, setShowAuthModalPrompt] = useState(false);
  const [pendingActionType, setPendingActionType] = useState<'like' | 'comment' | null>(null);

  // Deletion Lifecycle State
  const [clipToDelete, setClipToDelete] = useState<Clip | null>(null);
  const [isDeletingClip, setIsDeletingClip] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);

  // Fetch Clips
  useEffect(() => {
    const q = query(collection(db, 'clips'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetched: Clip[] = [];
      snapshot.forEach((docSnap) => {
        fetched.push({ id: docSnap.id, ...(docSnap.data() as any) });
      });
      setClips(fetched);
      setLoading(false);
    }, (error) => {
      console.warn("Error fetching clips, loading demo clips:", error);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  // Resolve per-user like status from /clips/{clipId}/likes/{uid}
  useEffect(() => {
    const uid = currentUser?.uid;
    if (!uid) {
      setLikedClipIds({});
      return;
    }

    let cancelled = false;
    const realClips = clips.filter(c => c.id && !c.id.startsWith('preset-'));
    if (realClips.length === 0) return;

    Promise.all(
      realClips.map(async (c) => {
        try {
          const likeSnap = await getDoc(doc(db, 'clips', c.id, 'likes', uid));
          return [c.id, likeSnap.exists()] as const;
        } catch {
          return [c.id, false] as const;
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      setLikedClipIds(prev => {
        const next = { ...prev };
        for (const [id, liked] of entries) {
          next[id] = liked;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [clips, currentUser?.uid]);

  // Fetch Marketplace listings for tagging
  useEffect(() => {
    const fetchAllListings = async () => {
      try {
        setIsLoadingListings(true);
        const q = query(collection(db, 'listings'), orderBy('createdAt', 'desc'));
        const snap = await getDocs(q);
        const items: MarketplaceItem[] = [];
        snap.forEach(docSnap => {
          items.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        setAllListings(items);
      } catch (e) {
        console.warn("Could not fetch listings for clips:", e);
      } finally {
        setIsLoadingListings(false);
      }
    };
    fetchAllListings();
  }, []);

  // Filtered Clips
  const filteredClips = clips.filter(clip => {
    if (selectedTag && !clip.caption?.toLowerCase().includes(selectedTag.toLowerCase())) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const creatorQ = q.startsWith('@') ? q.slice(1).trim() : q;
      const matchCaption = clip.caption?.toLowerCase().includes(q);
      const matchCreator = creatorQ ? clip.creatorName?.toLowerCase().includes(creatorQ) : false;
      const matchSound = clip.soundName?.toLowerCase().includes(q);
      return matchCaption || matchCreator || matchSound;
    }
    return true;
  });

  // Playback Hook Integration
  const {
    currentIndex,
    isPlaying,
    isMuted,
    volume,
    setVideoVolume,
    videoRefs,
    togglePlay,
    toggleMute,
    registerVideoRef,
    handleScroll,
    scrollToClipIndex,
    clearProgrammaticScroll,
    resetPlayback,
    setIsPlaying
  } = useClipPlayback(filteredClips, containerRef);

  const fullscreenTogglesRef = useRef<{ [idx: number]: (() => void) | null }>({});
  const soundOverlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerSoundOverlay = useCallback((muted: boolean) => {
    setSoundOverlay({ visible: true, muted });
    if (soundOverlayTimerRef.current) {
      clearTimeout(soundOverlayTimerRef.current);
    }
    soundOverlayTimerRef.current = setTimeout(() => {
      setSoundOverlay({ visible: false, muted });
    }, 1100);
  }, []);

  useEffect(() => {
    return () => {
      if (soundOverlayTimerRef.current) {
        clearTimeout(soundOverlayTimerRef.current);
      }
    };
  }, []);

  // Scroll to index helper
  const scrollToIndex = useCallback((idx: number) => {
    scrollToClipIndex(idx, 'smooth');
  }, [scrollToClipIndex]);

  // Desktop Keyboard Playback & Navigation Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (filteredClips.length === 0) return;
      const anyModalOpen =
        isCommentsOpen ||
        isCreateOpen ||
        showAutoFixDialog ||
        Boolean(taggingClip) ||
        Boolean(checkoutClip) ||
        showFeaturesModal ||
        showAuthModalPrompt ||
        Boolean(clipToDelete);
      if (anyModalOpen) return;

      const activeTag = (document.activeElement?.tagName || '').toLowerCase();
      const isEditable =
        activeTag === 'input' ||
        activeTag === 'textarea' ||
        activeTag === 'select' ||
        (document.activeElement as HTMLElement | null)?.isContentEditable;
      if (isEditable) return;

      if (e.code === 'Space' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        togglePlay(currentIndex);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        const nextMuted = !isMuted;
        toggleMute();
        triggerSoundOverlay(nextMuted);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        fullscreenTogglesRef.current[currentIndex]?.();
      } else if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        if (currentIndex < filteredClips.length - 1) {
          scrollToIndex(currentIndex + 1);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (currentIndex > 0) {
          scrollToIndex(currentIndex - 1);
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const video = videoRefs.current[currentIndex];
        const activeClip = filteredClips[currentIndex];
        if (!video || !activeClip || !Number.isFinite(video.duration)) return;
        e.preventDefault();
        const start = Math.max(0, activeClip.trimStart || 0);
        const end = Math.min(video.duration, activeClip.trimEnd || video.duration);
        const delta = e.key === 'ArrowLeft' ? -5 : 5;
        video.currentTime = Math.min(end, Math.max(start, video.currentTime + delta));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    filteredClips,
    currentIndex,
    isMuted,
    isCommentsOpen,
    isCreateOpen,
    showAutoFixDialog,
    taggingClip,
    checkoutClip,
    showFeaturesModal,
    showAuthModalPrompt,
    clipToDelete,
    togglePlay,
    toggleMute,
    triggerSoundOverlay,
    scrollToIndex,
    videoRefs
  ]);

  // Handle Thumbnail Generation for uploaded/selected video only when Create modal is open
  useEffect(() => {
    if (!isCreateOpen) return;
    const activeUrl = newClipVideoUrl || PRESET_LOOPS.find(p => p.id === selectedPresetId)?.url;
    if (activeUrl) {
      setIsGeneratingThumbnail(true);
      generateThumbnailFromVideoUrl(activeUrl)
        .then((thumb) => {
          setNewClipThumbnail(thumb);
          setIsGeneratingThumbnail(false);
        })
        .catch(() => {
          setIsGeneratingThumbnail(false);
        });

      getVideoDuration(activeUrl).then(dur => {
        setNewClipDuration(dur);
      }).catch((err) => console.warn('Video fetch error:', err));
    }
  }, [isCreateOpen, newClipVideoUrl, selectedPresetId]);

  // Video URL helper
  const getClipVideoUrl = (clip: Clip, index?: number): string => {
    if (fallbackOverrideUrls[clip.id]) return fallbackOverrideUrls[clip.id];
    if (clip.videoUrl && clip.videoUrl.startsWith('http')) return clip.videoUrl;
    const fallbackIdx = (index !== undefined ? index : 0) % PRESET_LOOPS.length;
    return PRESET_LOOPS[fallbackIdx].url;
  };

  const handleRetryVideo = useCallback((id: string) => {
    setBufferingVideoIds(prev => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setFailedVideoIds(prev => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setFallbackOverrideUrls(prev => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const clearPendingAuthActionStorage = useCallback(() => {
    try {
      sessionStorage.removeItem(PENDING_COMMENT_TEXT_KEY);
      sessionStorage.removeItem(PENDING_ACTION_TYPE_KEY);
      sessionStorage.removeItem(PENDING_CLIP_ID_KEY);
    } catch (storageErr) {
      console.warn('[ClipsView] Failed to clear pending action storage:', storageErr);
    }
  }, []);

  // Like Action (Atomic per-user subcollection + transactional counter)
  const handleLike = async (clip: Clip): Promise<boolean> => {
    if (!currentUser) {
      try {
        sessionStorage.setItem(PENDING_ACTION_TYPE_KEY, 'like');
        sessionStorage.setItem(PENDING_CLIP_ID_KEY, clip.id);
        sessionStorage.removeItem(PENDING_COMMENT_TEXT_KEY);
      } catch (storageErr) {
        console.warn('[ClipsView] Failed to store pending like action:', storageErr);
      }
      setPendingActionType('like');
      setShowAuthModalPrompt(true);
      return false;
    }

    if (likingInFlightRef.current.has(clip.id)) return false;

    if (clip.id.startsWith('preset-')) {
      const wasLiked = Boolean(likedClipIds[clip.id]);
      const nextLiked = !wasLiked;
      const baseCount = clip.likesCount || 0;
      const nextCount = nextLiked ? baseCount + 1 : Math.max(0, baseCount - 1);
      setLikedClipIds(prev => ({ ...prev, [clip.id]: nextLiked }));
      setClips(prev => prev.map(c => (c.id === clip.id ? { ...c, likesCount: nextCount } : c)));
      return true;
    }

    likingInFlightRef.current.add(clip.id);
    const clipRef = doc(db, 'clips', clip.id);
    const likeRef = doc(db, 'clips', clip.id, 'likes', currentUser.uid);

    try {
      const result = await runTransaction(db, (transaction) =>
        toggleClipLikeInTransaction({
          tx: transaction,
          clipRef,
          likeRef,
          clipId: clip.id,
          userId: currentUser.uid,
          createdAt: serverTimestamp(),
        })
      );

      setLikedClipIds(prev => ({ ...prev, [clip.id]: result.liked }));
      setClips(prev => prev.map(c => (c.id === clip.id ? { ...c, likesCount: result.likesCount } : c)));
      return true;
    } catch (err: any) {
      console.error("[ClipsView] Atomic like transaction failed:", err);
      const errMsg = err instanceof ClipSecurityError
        ? (language === 'ka' ? err.messageKa : err.message)
        : (language === 'ka' ? 'მოწონების განახლება ვერ მოხერხდა' : 'Failed to update like');
      showToast(errMsg, 'error');
      return false;
    } finally {
      likingInFlightRef.current.delete(clip.id);
    }
  };

  // Double tap to like
  const handleDoubleTap = (clip: Clip) => {
    setDoubleTapHearts(prev => ({ ...prev, [clip.id]: true }));
    setTimeout(() => {
      setDoubleTapHearts(prev => ({ ...prev, [clip.id]: false }));
    }, 900);

    if (!likedClipIds[clip.id]) {
      handleLike(clip);
    }
  };

  // Delete Clip - Request Confirmation
  const handleDeleteClip = (clip: Clip) => {
    if (!currentUser) {
      if (onOpenAuthModal) onOpenAuthModal();
      return;
    }
    if (clip.creatorId !== currentUser.uid) {
      showToast(
        language === 'ka' ? 'თქვენ არ გაქვთ ამ კლიპის წაშლის უფლება' : 'You can only delete your own clips',
        'error'
      );
      return;
    }
    setClipToDelete(clip);
  };

  // Execute Full Deletion Lifecycle
  const confirmDeleteClip = async () => {
    if (!currentUser || !clipToDelete) {
      setClipToDelete(null);
      return;
    }
    if (clipToDelete.creatorId !== currentUser.uid) {
      setClipToDelete(null);
      showToast(
        language === 'ka' ? 'თქვენ არ გაქვთ ამ კლიპის წაშლის უფლება' : 'You can only delete your own clips',
        'error'
      );
      return;
    }

    const targetClip = clipToDelete;
    setIsDeletingClip(true);

    try {
      // 1. Pause active playback if deleting the currently playing clip
      setIsPlaying(false);

      // 2. Atomic Firestore deletion of clip + comments subcollection batch
      //    (server onClipDeleted Cloud Function sweeps any remaining likes or overflow comments > 450)
      const commentsSnapshot = await getDocs(collection(db, 'clips', targetClip.id, 'comments'));
      const batch = writeBatch(db);
      deleteClipAndCommentsInBatch({
        batch,
        clipRef: doc(db, 'clips', targetClip.id),
        commentRefs: commentsSnapshot.docs.map(cDoc => cDoc.ref),
        clipCreatorId: targetClip.creatorId,
        callerUid: currentUser.uid,
      });
      await batch.commit();

      // 3. Storage video cleanup (Firebase Storage deletion + external URL safety)
      try {
        await deleteClipVideoFromStorage(targetClip.videoUrl, targetClip.creatorId);
      } catch (storageErr) {
        console.warn("[ClipsView] Storage video deletion warning:", storageErr);
      }

      // 4. Local IndexedDB cache cleanup
      await deleteVideoFromLocalCache(targetClip.id);

      // 5. UI and State transition
      setClipToDelete(null);
      showToast(
        language === 'ka' ? 'კლიპი და მისი მონაცემები წარმატებით წაიშალა' : 'Clip and media deleted successfully',
        'success'
      );
    } catch (err: any) {
      console.error("[ClipsView] Delete clip lifecycle error:", err);
      const errMsg = err instanceof ClipSecurityError
        ? (language === 'ka' ? err.messageKa : err.message)
        : (language === 'ka' ? 'კლიპის წაშლა ვერ მოხერხდა' : 'Failed to delete clip. Please try again.');
      showToast(errMsg, 'error');
    } finally {
      setIsDeletingClip(false);
    }
  };

  // Share Clip
  const handleShareClip = async (clip: Clip) => {
    const url = window.location.href;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Proton Clip - @${clip.creatorName}`,
          text: clip.caption,
          url
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(url);
      showToast(
        language === 'ka' ? 'ბმული დაკოპირებულია!' : 'Clip link copied to clipboard!',
        'success'
      );
    } catch {
      showToast(
        language === 'ka' ? 'ბმულის კოპირება ვერ მოხერხდა' : 'Could not copy clip link',
        'error'
      );
    }
  };

  // Comments Handling (proper useEffect subscription + cleanup)
  useEffect(() => {
    if (!isCommentsOpen || !activeClipForComments?.id) return;
    const clipId = activeClipForComments.id;
    const commentsQuery = query(
      collection(db, 'clips', clipId, 'comments'),
      orderBy('createdAt', 'desc')
    );
    const unsubscribe = onSnapshot(commentsQuery, (snapshot) => {
      const loaded: ClipComment[] = [];
      snapshot.forEach(docSnap => {
        loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
      });
      setComments(loaded);
    }, () => {
      setComments(localCommentsRef.current[clipId] || []);
    });

    return () => unsubscribe();
  }, [isCommentsOpen, activeClipForComments?.id]);

  const handleOpenComments = (clip: Clip) => {
    setActiveClipForComments(clip);
    setComments(localCommentsRef.current[clip.id] || []);
    setIsCommentsOpen(true);
  };

  const submitCommentForClip = async (targetClip: Clip, rawText: string): Promise<boolean> => {
    const trimmed = rawText.trim();
    if (!trimmed) return false;

    if (!currentUser) {
      try {
        sessionStorage.setItem(PENDING_COMMENT_TEXT_KEY, rawText);
        sessionStorage.setItem(PENDING_ACTION_TYPE_KEY, 'comment');
        sessionStorage.setItem(PENDING_CLIP_ID_KEY, targetClip.id);
      } catch (storageErr) {
        console.warn('[ClipsView] Failed to store pending comment draft:', storageErr);
      }
      setPendingActionType('comment');
      setShowAuthModalPrompt(true);
      return false;
    }

    if (targetClip.id.startsWith('preset-')) {
      const demoComment: ClipComment = {
        id: `local-${Date.now()}`,
        clipId: targetClip.id,
        userId: currentUser.uid,
        userName: currentUser.displayName || 'Proton User',
        userAvatar: currentUser.photoURL || '',
        text: trimmed,
        createdAt: new Date().toISOString()
      };
      setLocalComments(prev => ({
        ...prev,
        [targetClip.id]: [demoComment, ...(prev[targetClip.id] || [])]
      }));
      setComments(prev => [demoComment, ...prev]);
      setCommentText('');
      showToast(
        language === 'ka' ? 'კომენტარი დაემატა!' : 'Comment posted!',
        'success'
      );
      return true;
    }

    setIsSubmittingComment(true);
    try {
      const clipId = targetClip.id;
      const clipRef = doc(db, 'clips', clipId);
      const commentRef = doc(collection(db, 'clips', clipId, 'comments'));

      const result = await runTransaction(db, (transaction) =>
        addClipCommentInTransaction({
          tx: transaction,
          clipRef,
          commentRef,
          clipId,
          commentId: commentRef.id,
          userId: currentUser.uid,
          userName: currentUser.displayName,
          userAvatar: currentUser.photoURL,
          text: rawText,
          createdAt: serverTimestamp(),
        })
      );

      setClips(prev => prev.map(c => (c.id === clipId ? { ...c, commentsCount: result.commentsCount } : c)));
      setActiveClipForComments(prev => (prev && prev.id === clipId ? { ...prev, commentsCount: result.commentsCount } : prev));
      setCommentText('');
      showToast(
        language === 'ka' ? 'კომენტარი დაემატა!' : 'Comment posted!',
        'success'
      );
      return true;
    } catch (err: any) {
      console.error("[ClipsView] Atomic comment submission failed:", err);
      const errMsg = err instanceof ClipSecurityError
        ? (language === 'ka' ? err.messageKa : err.message)
        : (language === 'ka' ? 'კომენტარის დამატება ვერ მოხერხდა' : 'Failed to post comment');
      showToast(errMsg, 'error');
      return false;
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim() || !activeClipForComments) return;
    await submitCommentForClip(activeClipForComments, commentText);
  };

  // Auto-execute queued guest like/comment once authenticated
  useEffect(() => {
    if (!currentUser) return;
    if (pendingActionInFlightRef.current) return;

    let storedAction: string | null = null;
    let storedClipId: string | null = null;
    let storedCommentText: string | null = null;

    try {
      storedAction = sessionStorage.getItem(PENDING_ACTION_TYPE_KEY);
      storedClipId = sessionStorage.getItem(PENDING_CLIP_ID_KEY);
      storedCommentText = sessionStorage.getItem(PENDING_COMMENT_TEXT_KEY);
    } catch (storageErr) {
      console.warn('[ClipsView] Failed to read queued action from sessionStorage:', storageErr);
      showToast(
        language === 'ka'
          ? 'შენახული მოქმედების წაკითხვა ვერ მოხერხდა'
          : 'Could not read queued action from browser storage',
        'error'
      );
      return;
    }

    if (!storedAction && !storedCommentText) return;

    const resolvedAction: 'like' | 'comment' | null =
      storedAction === 'comment' || (storedAction === null && Boolean(storedCommentText?.trim()))
        ? 'comment'
        : storedAction === 'like'
        ? 'like'
        : null;

    if (!resolvedAction || !storedClipId) {
      clearPendingAuthActionStorage();
      setPendingActionType(null);
      return;
    }

    const targetClip = clips.find((c) => c.id === storedClipId);
    if (!targetClip) {
      if (loading) return;
      clearPendingAuthActionStorage();
      setPendingActionType(null);
      showToast(
        language === 'ka'
          ? 'შენახული მოქმედებისთვის კლიპი ვერ მოიძებნა'
          : 'Target clip for your queued action could not be found',
        'error'
      );
      return;
    }

    // Clear sessionStorage keys BEFORE executing to guarantee idempotency across re-renders/reloads
    pendingActionInFlightRef.current = true;
    clearPendingAuthActionStorage();
    setPendingActionType(null);
    setShowAuthModalPrompt(false);

    const runQueuedAction = async () => {
      try {
        if (resolvedAction === 'like') {
          const likedOk = await handleLike(targetClip);
          if (likedOk) {
            showToast(
              language === 'ka'
                ? 'თქვენი მოწონება ავტომატურად დაფიქსირდა!'
                : 'Your queued like was applied!',
              'success'
            );
          }
        } else if (resolvedAction === 'comment') {
          const textToPost = storedCommentText || '';
          if (!textToPost.trim()) return;
          setActiveClipForComments(targetClip);
          setIsCommentsOpen(true);
          const postedOk = await submitCommentForClip(targetClip, textToPost);
          if (!postedOk) {
            setCommentText(textToPost);
          }
        }
      } catch (err: any) {
        console.error('[ClipsView] Queued post-auth action execution failed:', err);
        showToast(
          language === 'ka'
            ? `შენახული მოქმედების შესრულება ვერ მოხერხდა: ${err?.message || 'უცნობი შეცდომა'}`
            : `Failed to execute queued action: ${err?.message || 'Unknown error'}`,
          'error'
        );
      } finally {
        pendingActionInFlightRef.current = false;
      }
    };

    void runQueuedAction();
  }, [currentUser, clips, loading, language, clearPendingAuthActionStorage, showToast]);

  const handleDeleteComment = async (comment: ClipComment) => {
    if (!currentUser || !activeClipForComments) return;

    if (activeClipForComments.id.startsWith('preset-')) {
      setLocalComments(prev => ({
        ...prev,
        [activeClipForComments.id]: (prev[activeClipForComments.id] || []).filter(c => c.id !== comment.id)
      }));
      setComments(prev => prev.filter(c => c.id !== comment.id));
      return;
    }

    setDeletingCommentId(comment.id);
    try {
      const clipId = activeClipForComments.id;
      const result = await runTransaction(db, (transaction) =>
        deleteClipCommentInTransaction({
          tx: transaction,
          clipRef: doc(db, 'clips', clipId),
          commentRef: doc(db, 'clips', clipId, 'comments', comment.id),
          clipId,
          commentId: comment.id,
          callerUid: currentUser.uid,
        })
      );
      setClips(prev => prev.map(c => (c.id === clipId ? { ...c, commentsCount: result.commentsCount } : c)));
      setActiveClipForComments(prev => (prev && prev.id === clipId ? { ...prev, commentsCount: result.commentsCount } : prev));
      showToast(
        language === 'ka' ? 'კომენტარი წაიშალა' : 'Comment deleted',
        'success'
      );
    } catch (err: any) {
      console.error("[ClipsView] Atomic comment deletion failed:", err);
      const errMsg = err instanceof ClipSecurityError
        ? (language === 'ka' ? err.messageKa : err.message)
        : (language === 'ka' ? 'კომენტარის წაშლა ვერ მოხერხდა' : 'Failed to delete comment');
      showToast(errMsg, 'error');
    } finally {
      setDeletingCommentId(null);
    }
  };

  // Upload Modal File Handlers
  const handleLocalFileSelect = async (file: File) => {
    if (!file.type.startsWith('video/')) {
      showToast(
        language === 'ka' ? 'გთხოვთ აირჩიოთ ვალიდური ვიდეო ფაილი' : 'Please select a valid video file (.mp4)',
        'error'
      );
      return;
    }
    // Revoke previous object URL if one was already active
    revokeActiveObjectUrl();

    setLocalVideoFile(file);
    const objectUrl = URL.createObjectURL(file);
    activeObjectUrlRef.current = objectUrl;
    setNewClipVideoUrl(objectUrl);
    setSelectedPresetId('');

    // Inspect file size & resolution
    const sizeMB = +(file.size / (1024 * 1024)).toFixed(1);
    const isLargeFile = file.size > 50 * 1024 * 1024; // > 50MB
    const isMovOrQuickTime = file.type === 'video/quicktime' || file.name.toLowerCase().endsWith('.mov');

    const tempVideo = document.createElement('video');
    tempVideo.preload = 'metadata';
    tempVideo.src = objectUrl;
    tempVideo.onloadedmetadata = () => {
      const width = tempVideo.videoWidth || 0;
      const height = tempVideo.videoHeight || 0;
      const isHighRes = width >= 2160 || height >= 2160 || (width >= 1440 && height >= 2560);
      if (isLargeFile || isHighRes || isMovOrQuickTime) {
        setVideoQualityWarning({
          sizeMB,
          width,
          height,
          isHighRes,
          isLargeFile,
          isMovOrQuickTime,
          isDecodeWarning: false,
          acknowledged: false,
        });
      } else {
        setVideoQualityWarning(null);
      }
    };
    tempVideo.onerror = () => {
      setVideoQualityWarning({
        sizeMB,
        width: 0,
        height: 0,
        isHighRes: false,
        isLargeFile,
        isMovOrQuickTime,
        isDecodeWarning: true,
        acknowledged: false,
      });
    };
  };

  const handleCreateReel = async () => {
    if (!currentUser) {
      if (onOpenAuthModal) onOpenAuthModal();
      return;
    }

    let finalVideoUrl = '';

    if (localVideoFile) {
      setIsUploading(true);
      try {
        finalVideoUrl = await uploadClipVideo(
          currentUser.uid, 
          `clip_${Date.now()}`, 
          localVideoFile, 
          (p: number) => {
            setUploadProgress(p);
          }
        );
      } catch (err: any) {
        console.error("Storage upload error:", err);
        setIsUploading(false);
        const errMsg = err?.message || String(err);
        const isTimeout = errMsg.toLowerCase().includes('timed out') || err?.code === 'storage/timeout';
        const isRls = errMsg.toLowerCase().includes('row-level security') || 
                      errMsg.toLowerCase().includes('violates row-level') || 
                      err?.statusCode === '403' || 
                      err?.status === 403 ||
                      err?.statusCode === 403;

        let toastMessage = '';
        if (isTimeout) {
          toastMessage = language === 'ka'
            ? 'ვიდეოს ატვირთვას ძალიან დიდი დრო დასჭირდა. გთხოვთ, შეამოწმოთ ინტერნეტი და თავიდან სცადოთ.'
            : 'Video upload is taking too long. Please check your connection and try again.';
        } else if (isRls) {
          toastMessage = language === 'ka'
            ? 'Supabase Storage RLS შეცდომა: `clips` bucket-ს სჭირდება INSERT policy-ის ჩართვა Supabase SQL რედაქტორში.'
            : 'Supabase Storage RLS error: "clips" bucket requires an INSERT policy in Supabase SQL editor.';
        } else {
          toastMessage = language === 'ka' 
            ? `ვიდეოს ატვირთვა ვერ მოხერხდა: ${errMsg}` 
            : `Failed to upload video to cloud storage: ${errMsg}. Please retry.`;
        }

        showToast(toastMessage, 'error');
        return;
      }
    } else if (newClipVideoUrl && !newClipVideoUrl.startsWith('blob:')) {
      finalVideoUrl = newClipVideoUrl;
    } else {
      const preset = PRESET_LOOPS.find(p => p.id === selectedPresetId);
      finalVideoUrl = preset ? preset.url : PRESET_LOOPS[0].url;
    }

    if (!finalVideoUrl || finalVideoUrl.startsWith('blob:')) {
      setIsUploading(false);
      showToast(
        language === 'ka' 
          ? 'გთხოვთ აირჩიოთ ვალიდური ვიდეო ან პრესეტი' 
          : 'Please select a valid video file or preset loop before publishing.',
        'error'
      );
      return;
    }

    const taggedProduct = listings.find((l: MarketplaceItem) => l.id === newClipProductId) || allListings.find((l: MarketplaceItem) => l.id === newClipProductId);

    try {
      const newClipData = buildVerifiedClipCreatePayload({
        videoUrl: finalVideoUrl,
        caption: newClipCaption,
        soundName: newClipSound,
        creatorId: currentUser.uid,
        creatorName: currentUser.displayName,
        creatorAvatar: currentUser.photoURL,
        thumbnailUrl: newClipThumbnail,
        duration: newClipDuration,
        taggedListing: taggedProduct,
        createdAt: serverTimestamp(),
      });

      const docRef = await addDoc(collection(db, 'clips'), newClipData);

      if (localVideoFile) {
        await saveVideoToLocalCache(docRef.id, localVideoFile).catch(() => {});
      }

      // Cleanup local preview object URL if any
      revokeActiveObjectUrl();

      setIsUploading(false);
      setIsCreateOpen(false);
      setLocalVideoFile(null);
      setNewClipVideoUrl('');
      setNewClipCaption('');
      setUploadStep(1);

      showToast(
        language === 'ka' ? 'კლიპი წარმატებით გამოქვეყნდა!' : 'Clip published to feed!',
        'success'
      );
    } catch (err: any) {
      console.error("Firestore clip creation error:", err);
      setIsUploading(false);
      const errMsg = err instanceof ClipSecurityError
        ? (language === 'ka' ? err.messageKa : err.message)
        : (language === 'ka' ? 'ვიდეოს გამოქვეყნება ვერ მოხერხდა' : `Failed to publish clip: ${err?.message || 'Error'}`);
      showToast(errMsg, 'error');
    }
  };

  // Video Trimmer & Boundary Controls Handlers
  const handleRunAutoFix = (clip: Clip) => {
    setSelectedClipForFix(clip);
    setShowAutoFixDialog(true);
  };

  const handleSaveTrim = async (clip: Clip, trimStart: number, trimEnd: number) => {
    try {
      const verifiedBounds = validateClipTrimBounds(trimStart, trimEnd);
      // Persist to Firestore if valid clip owned by current user
      if (clip.id && !clip.id.startsWith('preset-')) {
        assertCanEditClip(clip, currentUser?.uid);
        const clipRef = doc(db, 'clips', clip.id);
        await updateDoc(clipRef, {
          trimStart: verifiedBounds.trimStart,
          trimEnd: verifiedBounds.trimEnd
        });
      }
      setClips(prev => prev.map(c => (c.id === clip.id ? { ...c, ...verifiedBounds } : c)));
      setSelectedClipForFix(prev => (prev && prev.id === clip.id ? { ...prev, ...verifiedBounds } : prev));
      showToast(
        language === 'ka' ? 'ვიდეოს პარამეტრები წარმატებით შეინახა!' : 'Video trim settings saved!',
        'success'
      );
    } catch (err: any) {
      console.warn("Could not persist trim settings to Firestore:", err);
      const errMsg = err instanceof ClipSecurityError
        ? (language === 'ka' ? err.messageKa : err.message)
        : (language === 'ka' ? 'ვიდეოს პარამეტრების შენახვა ვერ მოხერხდა' : 'Failed to save video trim settings');
      showToast(errMsg, 'error');
      throw err;
    }
  };

  // Product Tagging Handlers
  const handleSaveTagProduct = async () => {
    if (!taggingClip) return;
    setIsSavingTag(true);

    try {
      assertCanEditClip(taggingClip, currentUser?.uid);
      const clipRef = doc(db, 'clips', taggingClip.id);
      if (!taggingProductId) {
        await updateDoc(clipRef, {
          productId: null,
          productInfo: null
        });
        setClips(prev => prev.map(c => (c.id === taggingClip.id ? { ...c, productId: undefined, productInfo: undefined } : c)));
      } else {
        const item = sellerListings.find((l: MarketplaceItem) => l.id === taggingProductId) || 
                     (sellerAllListings || []).find((l: MarketplaceItem) => l.id === taggingProductId) || 
                     allListings.find((l: MarketplaceItem) => l.id === taggingProductId) || 
                     listings.find((l: MarketplaceItem) => l.id === taggingProductId);
        if (item) {
          const productInfo = {
            id: item.id,
            title: item.title,
            price: item.price,
            image: item.images?.[0] || item.image || '',
            category: item.category || 'Product'
          };
          await updateDoc(clipRef, {
            productId: item.id,
            productInfo
          });
          setClips(prev => prev.map(c => (c.id === taggingClip.id ? { ...c, productId: item.id, productInfo } : c)));
        }
      }
      setIsSavingTag(false);
      setTaggingClip(null);
      showToast(
        language === 'ka' ? 'პროდუქტის ტეგი განახლდა!' : 'Product tag updated successfully!',
        'success'
      );
    } catch (e: any) {
      console.warn("Saving tag error:", e);
      setIsSavingTag(false);
      const errMsg = e instanceof ClipSecurityError
        ? (language === 'ka' ? e.messageKa : e.message)
        : (language === 'ka' ? 'პროდუქტის მიბმა ვერ მოხერხდა' : 'Failed to update product tag');
      showToast(errMsg, 'error');
    }
  };

  // Shoppable Checkout Handlers
  const handleCompleteCheckout = async () => {
    if (!checkoutClip || !checkoutClip.productInfo) return;
    if (!currentUser) {
      if (onOpenAuthModal) onOpenAuthModal();
      return;
    }

    setIsCheckingOut(true);
    try {
      const productId = checkoutClip.productInfo.id || checkoutClip.productId;
      if (!productId) {
        throw new Error(language === 'ka' ? 'პროდუქტის იდენტიფიკატორი არ მოიძებნა' : 'Product identifier not found');
      }

      const isShippingComplete = Boolean(
        checkoutShippingDetails &&
        checkoutShippingDetails.recipientName.trim().length >= 2 &&
        checkoutShippingDetails.phone.trim().length >= 4 &&
        checkoutShippingDetails.city.trim().length >= 2 &&
        checkoutShippingDetails.address.trim().length >= 3
      );
      if (!isShippingComplete) {
        showToast(
          language === 'ka'
            ? 'ფიზიკური ნივთებისთვის გთხოვთ შეავსოთ მიმღების სახელი, ტელეფონი, ქალაქი და მისამართი.'
            : 'Please provide recipient name, phone, city, and delivery address for physical items.',
          'error'
        );
        setIsCheckingOut(false);
        return;
      }

      let committedOrderId = '';
      let finalOrderStatus: 'pending' | 'booked' = 'pending';
      let finalOrderType: 'service' | 'product' | 'project' = 'product';
      let finalOrderAmount = checkoutClip.productInfo.price * checkoutQuantity;
      let finalOrderCurrency = 'USD';
      let finalSellerId = checkoutClip.creatorId;
      let finalItemTitle = checkoutClip.productInfo.title;
      const isPreset = productId.startsWith('preset-') || checkoutClip.id.startsWith('preset-');

      if (!isPreset) {
        // Atomic Firestore transaction against real listing doc using canonical lifecycle rules
        const txSummary = await runTransaction(db, async (transaction) => {
          const listingRef = doc(db, 'listings', productId);
          const newOrderRef = doc(collection(db, 'orders'));

          const result = await placeVerifiedOrderInTransaction({
            tx: transaction,
            listingRef,
            newOrderRef,
            orderId: newOrderRef.id,
            listingId: productId,
            buyerId: currentUser.uid,
            fallbackTitle: checkoutClip.productInfo?.title || 'Shoppable Item',
            buyerInstructions: checkoutDeliveryNotes ? checkoutDeliveryNotes.trim() : 'Shoppable Clip Order Request',
            shippingDetails: {
              recipientName: checkoutShippingDetails.recipientName,
              phone: checkoutShippingDetails.phone,
              city: checkoutShippingDetails.city,
              address: checkoutShippingDetails.address,
              notes: checkoutDeliveryNotes,
              quantity: checkoutQuantity
            },
            fallbackBuyerName: currentUser.displayName || null,
            createdAt: serverTimestamp()
          });

          return {
            orderId: newOrderRef.id,
            status: result.validation.initialOrderStatus,
            orderType: result.validation.orderType,
            amount: Number(result.orderData.amount) || checkoutClip.productInfo!.price,
            currency: String(result.orderData.currency || 'USD'),
            sellerId: String(result.orderData.sellerId || checkoutClip.creatorId),
            itemTitle: String(result.orderData.itemTitle || checkoutClip.productInfo!.title),
            lockUpdate: result.lockUpdate
          };
        });

        committedOrderId = txSummary.orderId;
        finalOrderStatus = txSummary.status;
        finalOrderType = txSummary.orderType;
        finalOrderAmount = txSummary.amount;
        finalOrderCurrency = txSummary.currency;
        finalSellerId = txSummary.sellerId;
        finalItemTitle = txSummary.itemTitle;

        if (txSummary.lockUpdate) {
          const appliedLock = txSummary.lockUpdate;
          setAllListings(prev => prev.map(item => (
            item.id === productId
              ? { ...item, ...appliedLock }
              : item
          )));
        }
      } else {
        // Preset / Demo showcase checkout (simulated locally without attempting forbidden Firestore writes on non-existent listings)
        finalOrderStatus = 'pending';
        finalOrderType = 'product';
        finalOrderAmount = checkoutClip.productInfo.price * checkoutQuantity;
        committedOrderId = `demo-${Date.now()}`;
        showToast(
          language === 'ka'
            ? 'დემო კლიპის შეკვეთა წარმატებით სიმულირებულია!'
            : 'Demo preset clip order simulated successfully!',
          'success'
        );
      }

      setCheckoutSuccessOrder({
        id: committedOrderId || `ord-${Date.now()}`,
        listingId: productId,
        buyerId: currentUser.uid,
        sellerId: finalSellerId,
        currency: finalOrderCurrency,
        itemTitle: finalItemTitle,
        amount: finalOrderAmount,
        quantity: !isPreset && finalOrderType === 'project' ? 1 : checkoutQuantity,
        orderType: finalOrderType,
        status: finalOrderStatus,
        createdAt: Date.now()
      });
      setIsCheckingOut(false);

      showToast(
        language === 'ka' ? 'შეკვეთის მოთხოვნა წარმატებით გაეგზავნა გამყიდველს!' : 'Order request sent to seller successfully!',
        'success'
      );
    } catch (e: any) {
      console.error("Instant checkout error:", e);
      setIsCheckingOut(false);
      const localizedMsg = e instanceof MarketOrderRuleError
        ? (language === 'ka' ? e.messageKa : e.messageEn)
        : (e?.message || (language === 'ka' ? 'სისტემური შეცდომა' : 'Network or authorization error'));
      showToast(
        language === 'ka'
          ? `შეკვეთის გაფორმება ვერ მოხერხდა: ${localizedMsg}`
          : `Failed to place order: ${localizedMsg}`,
        'error'
      );
    }
  };

  const lastWheelTimeRef = useRef(0);
  const handleContainerWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (typeof window === 'undefined' || window.innerWidth < 768) {
      clearProgrammaticScroll();
      return;
    }
    if (filteredClips.length <= 1) return;
    const now = Date.now();
    if (now - lastWheelTimeRef.current < 450) {
      e.preventDefault();
      return;
    }
    if (Math.abs(e.deltaY) < 12) return;
    e.preventDefault();
    lastWheelTimeRef.current = now;
    const direction = e.deltaY > 0 ? 1 : -1;
    const nextIdx = Math.max(0, Math.min(filteredClips.length - 1, currentIndex + direction));
    if (nextIdx !== currentIndex) {
      scrollToIndex(nextIdx);
    }
  };

  return (
    <div
      data-testid="clips-view"
      className="relative w-full h-full flex-1 bg-zinc-950 flex flex-col overflow-hidden select-none"
    >
      {/* DEDICATED NON-OVERLAPPING TOP CINEMA BAR */}
      <header className="shrink-0 w-full z-30 px-3 sm:px-5 py-1.5 sm:py-2 border-b border-white/[0.07] bg-zinc-950/95 backdrop-blur-md flex items-center justify-between gap-2 min-w-0">
        {/* Search & Active Tag Filter */}
        <div className="flex items-center gap-2 min-w-0 flex-1 overflow-x-auto scrollbar-none">
          <div className="relative flex items-center flex-1 max-w-[200px] sm:max-w-[260px] min-w-[110px]">
            <Search size={14} className="absolute left-3 text-zinc-400 pointer-events-none shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={language === 'ka' ? 'ძიება...' : 'Search clips...'}
              className="w-full min-h-[38px] bg-white/[0.05] border border-white/[0.09] focus:border-proton-accent/60 rounded-full pl-8 pr-8 py-1.5 text-xs text-white placeholder:text-zinc-400 outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-1 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white cursor-pointer"
                aria-label={language === 'ka' ? 'ძიების გასუფთავება' : 'Clear search'}
              >
                <X size={13} />
              </button>
            )}
          </div>

          {selectedTag && (
            <div className="flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-proton-accent/15 border border-proton-accent/40 text-proton-accent text-xs font-medium shrink-0">
              <span className="truncate max-w-[90px] sm:max-w-[150px]">{selectedTag}</span>
              <button
                type="button"
                onClick={() => setSelectedTag(null)}
                className="min-w-[26px] min-h-[26px] flex items-center justify-center rounded-full hover:bg-proton-accent/20 cursor-pointer"
                aria-label={language === 'ka' ? 'ტეგის გასუფთავება' : 'Clear tag'}
              >
                <X size={12} />
              </button>
            </div>
          )}
        </div>

        {/* Action Controls: Guide & Create */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowFeaturesModal(true)}
            className="min-w-[44px] min-h-[44px] sm:min-h-[38px] px-2.5 sm:px-3.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-zinc-200 hover:text-white transition-colors text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            title={language === 'ka' ? 'შესაძლებლობები' : 'Clips Guide'}
            aria-label={language === 'ka' ? 'გიდი' : 'Guide'}
          >
            <HelpCircle size={15} className="text-proton-accent shrink-0" />
            <span className="hidden sm:inline">{language === 'ka' ? 'გიდი' : 'Guide'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!currentUser) {
                if (onOpenAuthModal) onOpenAuthModal();
                return;
              }
              setIsCreateOpen(true);
            }}
            className="min-w-[44px] min-h-[44px] sm:min-h-[38px] px-3 sm:px-4 rounded-full bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
            aria-label={language === 'ka' ? 'კლიპის შექმნა' : 'Create clip'}
          >
            <Plus size={15} strokeWidth={2.5} className="shrink-0" />
            <span className="hidden xs:inline">{language === 'ka' ? 'შექმნა' : 'Create'}</span>
          </button>
        </div>
      </header>

      {/* STAGE FEED VIEWPORT */}
      <div className="relative flex-1 min-h-0 w-full overflow-hidden">
        <div
          id="clips-container"
          ref={containerRef}
          onScroll={handleScroll}
          onWheel={handleContainerWheel}
          onTouchStart={clearProgrammaticScroll}
          className="w-full h-full overflow-y-scroll snap-y snap-mandatory scroll-smooth scrollbar-none flex flex-col items-center justify-start"
        >
          {loading ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-center my-auto">
              <div className="p-4 rounded-full bg-white/[0.05] border border-white/[0.1] text-proton-accent">
                <svg className="animate-spin h-7 w-7" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3.5" />
                  <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
              </div>
              <p className="text-xs font-medium text-zinc-300 tracking-wide">
                {language === 'ka' ? 'კლიპები იტვირთება...' : 'Loading Clips...'}
              </p>
            </div>
          ) : filteredClips.length === 0 ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-4 text-center p-6 my-auto">
              <div className="p-5 rounded-3xl bg-white/[0.04] border border-white/[0.08] text-zinc-400">
                <Video size={36} className="opacity-60" />
              </div>
              <div className="space-y-1.5 max-w-xs">
                <h3 className="text-base font-semibold text-white">
                  {language === 'ka' ? 'კლიპები ვერ მოიძებნა' : 'No Clips Found'}
                </h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  {searchQuery || selectedTag
                    ? (language === 'ka' ? 'სცადეთ სხვა საძიებო სიტყვა ან მოხსენით ფილტრი.' : 'Try a different keyword or clear active tags.')
                    : (language === 'ka' ? 'იყავით პირველი, ვინც ატვირთავს მოკლე ვიდეოს!' : 'Be the first creator to publish a video clip.')}
                </p>
              </div>
              {(searchQuery || selectedTag) ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedTag(null);
                  }}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  {language === 'ka' ? 'ფილტრის გასუფთავება' : 'Clear Filters'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (!currentUser && onOpenAuthModal) {
                      onOpenAuthModal();
                      return;
                    }
                    setIsCreateOpen(true);
                  }}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-xs font-semibold transition-colors flex items-center gap-2 cursor-pointer"
                >
                  <Plus size={16} />
                  <span>{language === 'ka' ? 'ვიდეოს დამატება' : 'Add First Clip'}</span>
                </button>
              )}
            </div>
          ) : (
            filteredClips.map((clip, idx) => (
              <ClipPlayer
                key={clip.id}
                clip={clip}
                index={idx}
                currentIndex={currentIndex}
                totalClips={filteredClips.length}
                isPlaying={isPlaying}
                isMuted={isMuted}
                volume={volume}
                isBuffering={!!bufferingVideoIds[clip.id]}
                isMounted={Math.abs(idx - currentIndex) <= 1}
                activeFilter={activeFilter}
                showFiltersPanel={showFiltersPanel}
                soundOverlay={soundOverlay}
                doubleTapHearts={doubleTapHearts}
                loadedVideoIds={loadedVideoIds}
                failedVideoIds={failedVideoIds}
                dynamicPlaceholderThumbnails={dynamicPlaceholderThumbnails}
                appliedFixes={appliedFixes}
                expandedCaptions={expandedCaptions}
                commentsCount={clip.commentsCount || (localComments[clip.id]?.length || 0)}
                isLikedByMe={Boolean(likedClipIds[clip.id])}
                currentUser={currentUser}
                hasSellerListings={sellerListings.length > 0}
                language={language}
                videoRefCallback={(index, el) => registerVideoRef(index, el)}
                videoElement={videoRefs.current[idx] || null}
                getClipVideoUrl={(c, i) => getClipVideoUrl(c, i)}
                onTogglePlay={(index) => togglePlay(index)}
                onDoubleTap={(c) => handleDoubleTap(c)}
                onToggleMute={() => {
                  const nextMuted = !isMuted;
                  toggleMute();
                  triggerSoundOverlay(nextMuted);
                }}
                onVolumeChange={(nextVol) => setVideoVolume(nextVol)}
                onFullscreenRequestRef={(i, fn) => {
                  fullscreenTogglesRef.current[i] = fn;
                }}
                onLikeToggle={(c) => handleLike(c)}
                onOpenComments={() => handleOpenComments(clip)}
                onShareClip={(c) => handleShareClip(c)}
                onToggleFiltersPanel={() => setShowFiltersPanel(prev => !prev)}
                onRunAutoFix={(c) => handleRunAutoFix(c)}
                onOpenTagging={(c) => {
                  setTaggingClip(c);
                  setTaggingProductId(c.productId || '');
                }}
                onDeleteClip={(c) => handleDeleteClip(c)}
                onOpenCreatorProfile={(id, name, avatar) => {
                  const applyFallbackFilter = () => {
                    setSelectedTag(null);
                    setSearchQuery(`@${name}`);
                    resetPlayback();
                  };

                  const requestId = ++creatorProfileReqIdRef.current;
                  const cleanId = typeof id === 'string' ? id.trim() : '';

                  if (!onOpenCreatorProfileProp || !cleanId || cleanId.startsWith('proton-system')) {
                    applyFallbackFilter();
                    return;
                  }

                  void (async () => {
                    try {
                      const opened = await onOpenCreatorProfileProp(cleanId, name, avatar);
                      if (!isClipsMountedRef.current || requestId !== creatorProfileReqIdRef.current) {
                        return;
                      }
                      if (opened !== true) {
                        applyFallbackFilter();
                      }
                    } catch {
                      if (!isClipsMountedRef.current || requestId !== creatorProfileReqIdRef.current) {
                        return;
                      }
                      applyFallbackFilter();
                    }
                  })();
                }}
                onHashtagClick={(tag) => {
                  setSelectedTag(tag);
                  resetPlayback();
                }}
                onToggleExpandCaption={(id) => setExpandedCaptions(prev => ({ ...prev, [id]: !prev[id] }))}
                onOpenCheckout={(c) => {
                  setCheckoutClip(c);
                  setCheckoutQuantity(1);
                  setCheckoutSuccessOrder(null);
                  setIsPlaying(false);
                }}
                onVideoMetadataLoad={async (id, e) => {
                  const videoEl = e.currentTarget;
                  if (!clip.thumbnailUrl && !dynamicPlaceholderThumbnails[id]) {
                    try {
                      const thumb = await generateThumbnailFromVideoUrl(videoEl.src);
                      setDynamicPlaceholderThumbnails(prev => ({ ...prev, [id]: thumb }));
                    } catch {}
                  }
                }}
                onVideoPlayStateChange={(playing) => setIsPlaying(playing)}
                onVideoBufferingStateChange={(buffering) => {
                  setBufferingVideoIds(prev => {
                    if (prev[clip.id] === buffering) return prev;
                    return { ...prev, [clip.id]: buffering };
                  });
                }}
                onVideoLoadSuccess={(id) => {
                  setLoadedVideoIds(prev => ({ ...prev, [id]: true }));
                  setBufferingVideoIds(prev => {
                    if (!prev[id]) return prev;
                    const next = { ...prev };
                    delete next[id];
                    return next;
                  });
                }}
                onRetryVideo={(id) => handleRetryVideo(id)}
                onVideoFallback={(id, url) => {
                  setBufferingVideoIds(prev => {
                    if (!prev[id]) return prev;
                    const next = { ...prev };
                    delete next[id];
                    return next;
                  });
                  if (url) {
                    setFallbackOverrideUrls(prev => ({ ...prev, [id]: url }));
                    setFailedVideoIds(prev => {
                      const next = { ...prev };
                      delete next[id];
                      return next;
                    });
                  } else {
                    setFailedVideoIds(prev => ({ ...prev, [id]: true }));
                  }
                }}
              />
            ))
          )}
        </div>

        {/* DESKTOP CINEMA STAGE UP / DOWN STEPPER */}
        {filteredClips.length > 1 && (
          <div className="hidden md:flex flex-col items-center gap-2 absolute right-3 lg:right-6 top-1/2 -translate-y-1/2 z-30">
            <button
              type="button"
              onClick={() => scrollToIndex(Math.max(0, currentIndex - 1))}
              disabled={currentIndex === 0}
              aria-label={language === 'ka' ? 'წინა კლიპი' : 'Previous Clip'}
              title={language === 'ka' ? 'წინა კლიპი (ArrowUp)' : 'Previous Clip (ArrowUp)'}
              className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-zinc-900/90 hover:bg-zinc-800 disabled:opacity-25 disabled:pointer-events-none border border-white/[0.1] text-white shadow-xl backdrop-blur-md transition-colors flex items-center justify-center cursor-pointer"
            >
              <ChevronUp size={20} />
            </button>
            <button
              type="button"
              onClick={() => scrollToIndex(Math.min(filteredClips.length - 1, currentIndex + 1))}
              disabled={currentIndex >= filteredClips.length - 1}
              aria-label={language === 'ka' ? 'შემდეგი კლიპი' : 'Next Clip'}
              title={language === 'ka' ? 'შემდეგი კლიპი (ArrowDown)' : 'Next Clip (ArrowDown)'}
              className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-zinc-900/90 hover:bg-zinc-800 disabled:opacity-25 disabled:pointer-events-none border border-white/[0.1] text-white shadow-xl backdrop-blur-md transition-colors flex items-center justify-center cursor-pointer"
            >
              <ChevronDown size={20} />
            </button>
          </div>
        )}
      </div>

      {/* EXTRACTED SUB-COMPONENTS */}

      {/* 1. Comments Drawer */}
      <ClipCommentsDrawer
        isOpen={isCommentsOpen}
        activeClip={activeClipForComments}
        comments={comments}
        commentText={commentText}
        isSubmittingComment={isSubmittingComment}
        deletingCommentId={deletingCommentId}
        currentUser={currentUser}
        language={language}
        onClose={() => setIsCommentsOpen(false)}
        onChangeCommentText={(t) => setCommentText(t)}
        onSubmitComment={handleCommentSubmit}
        onDeleteComment={handleDeleteComment}
      />

      {/* 2. Upload Modal */}
      <ClipUploadModal
        isOpen={isCreateOpen}
        uploadStep={uploadStep}
        isDragging={isDragging}
        localVideoFile={localVideoFile}
        selectedPresetId={selectedPresetId}
        newClipVideoUrl={newClipVideoUrl}
        newClipCaption={newClipCaption}
        newClipSound={newClipSound}
        newClipProductId={newClipProductId}
        newClipThumbnail={newClipThumbnail}
        newClipDuration={newClipDuration}
        isGeneratingThumbnail={isGeneratingThumbnail}
        isUploading={isUploading}
        uploadProgress={uploadProgress}
        listings={sellerListings.length > 0 ? sellerListings : (allListings.length > 0 ? allListings : listings)}
        language={language}
        videoQualityWarning={videoQualityWarning}
        onAcknowledgeQualityWarning={() => {
          if (videoQualityWarning) {
            setVideoQualityWarning({ ...videoQualityWarning, acknowledged: true });
          }
        }}
        onClose={() => {
          setIsCreateOpen(false);
          setLocalVideoFile(null);
          revokeActiveObjectUrl();
          setNewClipVideoUrl('');
          setVideoQualityWarning(null);
          setUploadStep(1);
        }}
        setUploadStep={setUploadStep}
        setNewClipVideoUrl={setNewClipVideoUrl}
        setSelectedPresetId={setSelectedPresetId}
        setNewClipSound={setNewClipSound}
        setNewClipCaption={setNewClipCaption}
        setNewClipProductId={setNewClipProductId}
        onLocalFileSelect={handleLocalFileSelect}
        onRemoveLocalFile={() => {
          setLocalVideoFile(null);
          revokeActiveObjectUrl();
          setNewClipVideoUrl('');
          setVideoQualityWarning(null);
          setSelectedPresetId('potter-clay');
        }}
        onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={(e) => { e.preventDefault(); setIsDragging(false); }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            handleLocalFileSelect(e.dataTransfer.files[0]);
          }
        }}
        onHashtagClick={(tag) => {
          if (newClipCaption.includes(tag)) {
            setNewClipCaption(newClipCaption.replace(tag, '').trim());
          } else {
            setNewClipCaption(prev => (prev ? `${prev} ${tag}` : tag));
          }
        }}
        onStepNext={() => {
          if (uploadStep === 1) {
            const previewUrl = newClipVideoUrl || PRESET_LOOPS.find(p => p.id === selectedPresetId)?.url;
            if (!previewUrl) {
              showToast(
                language === 'ka' ? 'გთხოვთ შეარჩიოთ ვიდეო ფაილი ან ნიმუში' : 'Please select a video template or upload a file first',
                'warning'
              );
              return;
            }
          }
          setUploadStep(prev => prev + 1);
        }}
        onSubmitCreate={handleCreateReel}
      />

      {/* 3. Shoppable Store & Tagging Drawer */}
      <ClipStoreDrawer
        taggingClip={taggingClip}
        taggingProductId={taggingProductId}
        isSavingTag={isSavingTag}
        sellerListings={sellerListings}
        allListings={allListings}
        listings={listings}
        isLoadingListings={isLoadingListings}
        getClipVideoUrl={(c) => getClipVideoUrl(c)}
        onCloseTagging={() => setTaggingClip(null)}
        onSelectTagProductId={(id) => setTaggingProductId(id)}
        onSaveTagProduct={handleSaveTagProduct}
        checkoutClip={checkoutClip}
        checkoutQuantity={checkoutQuantity}
        availableStock={(() => {
          const targetId = checkoutClip?.productInfo?.id || checkoutClip?.productId;
          if (!targetId) return undefined;
          const matchedListing = [...allListings, ...listings].find(l => l.id === targetId);
          return getAuthoritativeAvailableStock(matchedListing);
        })()}
        maxOrderQuantity={(() => {
          const targetId = checkoutClip?.productInfo?.id || checkoutClip?.productId;
          if (!targetId) return 10;
          const matchedListing = [...allListings, ...listings].find(l => l.id === targetId);
          if (checkoutClip?.productInfo && isUniqueDigitalAssetListing(checkoutClip.productInfo)) {
            return 1;
          }
          return getMaxOrderQuantity(matchedListing);
        })()}
        checkoutDeliveryNotes={checkoutDeliveryNotes}
        checkoutShippingDetails={checkoutShippingDetails}
        checkoutPaymentMethod={checkoutPaymentMethod}
        isCheckingOut={isCheckingOut}
        checkoutSuccessOrder={checkoutSuccessOrder}
        language={language}
        onCloseCheckout={() => {
          setCheckoutClip(null);
          setCheckoutSuccessOrder(null);
          setIsPlaying(true);
        }}
        onChangeQuantity={(updater) => {
          if (checkoutClip?.productInfo && isUniqueDigitalAssetListing(checkoutClip.productInfo)) {
            setCheckoutQuantity(1);
            return;
          }
          const targetId = checkoutClip?.productInfo?.id || checkoutClip?.productId;
          const matchedListing = targetId ? [...allListings, ...listings].find(l => l.id === targetId) : undefined;
          const cap = Math.max(1, getMaxOrderQuantity(matchedListing));
          setCheckoutQuantity((prev) => Math.max(1, Math.min(cap, updater(prev))));
        }}
        onChangeDeliveryNotes={(notes) => setCheckoutDeliveryNotes(notes)}
        onChangeCheckoutShippingDetails={(details) => setCheckoutShippingDetails(details)}
        onChangePaymentMethod={(method) => setCheckoutPaymentMethod(method)}
        onSubmitCheckout={handleCompleteCheckout}
        onContinueWatchingAfterCheckout={() => {
          setCheckoutClip(null);
          setCheckoutSuccessOrder(null);
          setIsPlaying(true);
        }}
      />

      {/* 4. Video Precision Trimmer Modal */}
      <ClipAutoFixModal
        isOpen={showAutoFixDialog}
        clip={selectedClipForFix}
        language={language}
        getClipVideoUrl={(c) => getClipVideoUrl(c)}
        onClose={() => setShowAutoFixDialog(false)}
        onSaveTrim={handleSaveTrim}
      />

      {/* 5. Filters Drawer Modal */}
      <AnimatePresence>
        {showFiltersPanel && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="absolute bottom-24 sm:bottom-20 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] sm:w-auto max-w-[calc(100%-1.5rem)] bg-zinc-950/95 backdrop-blur-xl border border-white/[0.12] rounded-2xl p-2 shadow-2xl flex flex-wrap items-center justify-center gap-1.5"
          >
            {[
              { id: 'none', labelEn: 'Normal', labelKa: 'ჩვეულებრივი' },
              { id: 'noir', labelEn: 'Noir B&W', labelKa: 'ნუარი' },
              { id: 'vintage', labelEn: 'Vintage', labelKa: 'ვინტაჟი' },
              { id: 'warm', labelEn: 'Warm Sun', labelKa: 'თბილი' },
              { id: 'glitch', labelEn: 'Cyberpunk', labelKa: 'გლიჩი' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setActiveFilter(f.id as any)}
                className={cn(
                  'min-h-[40px] sm:min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0',
                  activeFilter === f.id
                    ? 'bg-proton-accent text-proton-on-accent'
                    : 'bg-white/[0.05] hover:bg-white/[0.1] text-zinc-200'
                )}
              >
                {language === 'ka' ? f.labelKa : f.labelEn}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowFiltersPanel(false)}
              aria-label={language === 'ka' ? 'დახურვა' : 'Close filters'}
              className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer shrink-0"
            >
              <X size={16} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 6. Auth Prompt Modal for Anonymous Users */}
      <AnimatePresence>
        {showAuthModalPrompt && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 select-none font-sans">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowAuthModalPrompt(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-md"
            />
            <motion.div
              initial={{ scale: 0.94, opacity: 0, y: 16 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.94, opacity: 0, y: 16 }}
              transition={{ duration: 0.2 }}
              className="relative bg-zinc-950 w-full max-w-md rounded-3xl border border-white/[0.12] shadow-2xl overflow-hidden p-6 sm:p-8 space-y-5 text-center"
            >
              <button
                type="button"
                onClick={() => setShowAuthModalPrompt(false)}
                aria-label={language === 'ka' ? 'დახურვა' : 'Close'}
                className="absolute top-4 right-4 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 hover:text-white transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>

              <div className="flex flex-col items-center justify-center space-y-3">
                <div className="w-14 h-14 rounded-full bg-proton-accent/15 border border-proton-accent/30 flex items-center justify-center text-proton-accent">
                  <LogIn size={24} />
                </div>
                <div>
                  <h3 className="text-lg font-bold tracking-tight text-white">
                    {language === 'ka' ? 'ავტორიზაცია საჭიროა' : 'Sign In Required'}
                  </h3>
                  <p className="text-xs text-zinc-400 font-mono mt-1">
                    {language === 'ka' ? 'Proton Clips სესია' : 'Proton Clips Session'}
                  </p>
                </div>
              </div>

              <div className="bg-white/[0.04] rounded-2xl p-4 border border-white/[0.08] text-left space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                  <CheckCircle2 size={16} />
                  <span>
                    {language === 'ka' ? 'შენახული მოქმედება / მონახაზი' : 'Saved Action & Draft Safe'}
                  </span>
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed font-sans">
                  {pendingActionType === 'comment'
                    ? (language === 'ka'
                        ? 'თქვენი კომენტარის ტექსტი უსაფრთხოდ შენახულია. სისტემაში შესვლისთანავე იგი ავტომატურად გამოქვეყნდება!'
                        : 'Your comment draft is safely stored in your browser. As soon as you sign in, it will be automatically posted!')
                    : (language === 'ka'
                        ? 'თქვენი მოწონება შენახულია. შესვლისთანავე კლიპი ავტომატურად მოიწონება!'
                        : 'Your like action is queued. As soon as you sign in, the clip will be automatically liked!')
                  }
                </p>
              </div>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    const releaseSignupGate = acquireSignupGate();
                    try {
                      beginAuthVisitorLinkIntent('google_popup', auth.currentUser?.uid);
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
                        setShowAuthModalPrompt(false);
                      }
                    } catch (err: any) {
                      cancelAuthVisitorLinkIntent();
                      if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
                        // user cancelled
                      } else {
                        console.warn('Sign in popup error:', err);
                        if (onOpenAuthModal) onOpenAuthModal();
                      }
                    } finally {
                      releaseSignupGate();
                    }
                  }}
                  className="w-full min-h-[44px] py-3 px-4 bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent rounded-2xl font-semibold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogIn size={16} />
                  <span>
                    {language === 'ka' ? 'Google-ით შესვლა' : 'Sign in with Google'}
                  </span>
                </button>

                {onOpenAuthModal && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAuthModalPrompt(false);
                      onOpenAuthModal();
                    }}
                    className="w-full min-h-[44px] py-2.5 px-4 bg-transparent hover:bg-white/[0.06] text-zinc-300 hover:text-white rounded-xl text-xs font-medium transition-colors cursor-pointer"
                  >
                    {language === 'ka' ? 'სხვა ავტორიზაციის მეთოდი' : 'Other Sign In Options'}
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 7. Features & Guide Modal */}
      <AnimatePresence>
        {showFeaturesModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-zinc-950 border border-white/[0.12] rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl relative"
            >
              <button
                type="button"
                onClick={() => setShowFeaturesModal(false)}
                aria-label={language === 'ka' ? 'დახურვა' : 'Close'}
                className="absolute top-4 right-4 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 hover:text-white transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>

              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-proton-accent/15 text-proton-accent border border-proton-accent/30">
                  <TrendingUp size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">
                    {language === 'ka' ? 'Proton Clips შესაძლებლობები' : 'Proton Clips Capabilities'}
                  </h3>
                  <p className="text-[11px] text-zinc-400 font-mono">Cinema Stage Playback</p>
                </div>
              </div>

              <div className="space-y-2.5 text-xs text-zinc-300">
                <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.06] space-y-1">
                  <div className="font-semibold text-white flex items-center gap-2">
                    <ShoppingBag size={14} className="text-proton-accent" />
                    <span>{language === 'ka' ? 'Shoppable ვიდეოები' : 'In-Video Instant Checkout'}</span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {language === 'ka' ? 'დაუკავშირდი გამყიდველს პირდაპირ. გადახდისა და მიწოდების პირობები მომხმარებლებს შორის თანხმდება.' : 'Connect directly with sellers. Payment and delivery arrangements are agreed between users.'}
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.06] space-y-1">
                  <div className="font-semibold text-white flex items-center gap-2">
                    <Scissors size={14} className="text-proton-accent" />
                    <span>{language === 'ka' ? 'ვიდეოს მოჭრა & ციკლის კონტროლი' : 'Precision Video Trimmer & Loop Controls'}</span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {language === 'ka' ? 'ინტრო/აუტრო მონაკვეთების მორგება, საწყისი და საბოლოო მარკერების შერჩევა, ვიდეოს სკრაბინგი და გლუვი ციკლური ჩვენება.' : 'Adjust intro/outro boundaries, scrub frames, set custom loop ranges, and persist creator trim settings.'}
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.06] space-y-1">
                  <div className="font-semibold text-white flex items-center gap-2">
                    <HardDrive size={14} className="text-emerald-400" />
                    <span>{language === 'ka' ? 'IndexedDB ოფლაინ ქეშირება' : 'IndexedDB Offline Video Caching'}</span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {language === 'ka' ? 'ვიდეოები ინახება ლოკალურად მომენტალური ჩატვირთვისთვის.' : 'Videos cache locally in browser IndexedDB for instant, zero-lag playback.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowFeaturesModal(false)}
                className="w-full min-h-[44px] py-2.5 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent font-semibold text-xs transition-colors cursor-pointer"
              >
                {language === 'ka' ? 'გასაგებია' : 'Got it'}
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 8. Delete Clip Confirmation Modal */}
      <AnimatePresence>
        {clipToDelete && (
          <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 select-none font-sans">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                if (!isDeletingClip) setClipToDelete(null);
              }}
              className="absolute inset-0 bg-black/80 backdrop-blur-md"
            />
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              transition={{ type: "spring", duration: 0.4, bounce: 0.15 }}
              className="relative bg-zinc-950 w-full max-w-sm rounded-3xl border border-red-500/30 shadow-2xl overflow-hidden p-6 space-y-5 text-center"
            >
              <button
                type="button"
                onClick={() => {
                  if (!isDeletingClip) setClipToDelete(null);
                }}
                disabled={isDeletingClip}
                aria-label={language === 'ka' ? 'დახურვა' : 'Close'}
                className="absolute top-4 right-4 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                <X size={18} />
              </button>

              <div className="flex flex-col items-center justify-center space-y-3">
                <div className="w-14 h-14 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 shadow-inner">
                  <Trash2 size={26} />
                </div>
                <div>
                  <h3 className="text-lg font-bold tracking-tight text-white">
                    {language === 'ka' ? 'კლიპის წაშლა' : 'Delete Clip'}
                  </h3>
                  <p className="text-xs text-red-400 font-mono mt-1 font-semibold">
                    {language === 'ka' ? 'შეუქცევადი მოქმედება' : 'Permanent Action'}
                  </p>
                </div>
              </div>

              <div className="bg-white/[0.04] rounded-2xl p-4 border border-white/[0.08] text-left space-y-2 text-xs text-zinc-300">
                <div className="flex items-center gap-2 text-amber-400 font-semibold">
                  <AlertTriangle size={15} />
                  <span>{language === 'ka' ? 'ყურადღება' : 'Warning'}</span>
                </div>
                <p className="text-zinc-200 leading-relaxed font-sans text-xs">
                  {language === 'ka' 
                    ? 'ნამდვილად გსურთ ამ კლიპის წაშლა? ვიდეო ფაილი, კომენტარები და ყველა ასოცირებული მონაცემი შეუქცევად წაიშლება.' 
                    : 'Are you sure you want to delete this clip? The video file, comments, and all associated metadata will be permanently deleted.'}
                </p>
                {clipToDelete.caption && (
                  <p className="text-zinc-400 text-[11px] truncate italic border-t border-white/[0.06] pt-2">
                    "{clipToDelete.caption}"
                  </p>
                )}
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={isDeletingClip}
                  onClick={() => setClipToDelete(null)}
                  className="flex-1 min-h-[44px] py-3 rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] text-white font-semibold text-xs transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {language === 'ka' ? 'გაუქმება' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={isDeletingClip}
                  onClick={confirmDeleteClip}
                  className="flex-1 min-h-[44px] py-3 rounded-2xl bg-red-600 hover:bg-red-500 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {isDeletingClip ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>{language === 'ka' ? 'იშლება...' : 'Deleting...'}</span>
                    </>
                  ) : (
                    <>
                      <Trash2 size={15} />
                      <span>{language === 'ka' ? 'წაშლა' : 'Delete'}</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
};

export default ClipsView;
