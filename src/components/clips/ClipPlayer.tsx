import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Heart,
  MessageSquare,
  Share2,
  Sparkles,
  Tag,
  Trash2,
  User as UserIcon,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ShoppingBag,
  Music,
  Volume2,
  VolumeX,
  Volume1,
  Play,
  Pause,
  AlertCircle,
  RotateCcw,
  Plus,
  Scissors,
  MoreVertical,
  X,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { Clip } from '../../types';
import { cn } from '../../lib/utils';
import { formatTimecode } from './types';

interface ReelProgressBarProps {
  videoElement: HTMLVideoElement | null;
  clip: Clip;
  onScrubStateChange?: (isScrubbing: boolean) => void;
}

export function ReelProgressBar({ videoElement, clip, onScrubStateChange }: ReelProgressBarProps) {
  const [progress, setProgress] = useState(0);
  const [bufferedProgress, setBufferedProgress] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [dragProgress, setDragProgress] = useState(0);
  const [hoverFraction, setHoverFraction] = useState<number | null>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);

  const getTrimBounds = useCallback(() => {
    const rawDuration = videoElement?.duration;
    const duration = Number.isFinite(rawDuration) && (rawDuration ?? 0) > 0
      ? (rawDuration as number)
      : (clip.duration || 0);

    if (!Number.isFinite(duration) || duration <= 0) {
      return { duration: 0, start: 0, end: 0, total: 0 };
    }

    const start = Math.max(0, clip.trimStart || 0);
    const end = Math.min(duration, clip.trimEnd || duration);
    const total = Math.max(0.01, end - start);
    return { duration, start, end, total };
  }, [videoElement, clip.duration, clip.trimStart, clip.trimEnd]);

  useEffect(() => {
    if (!videoElement) return;

    const handleTimeUpdate = () => {
      if (isDragging) return;
      const { duration, start, end, total } = getTrimBounds();
      if (duration <= 0) return;

      const current = Math.min(end, Math.max(start, videoElement.currentTime)) - start;
      const percent = Math.min(100, Math.max(0, (current / total) * 100));
      setProgress(percent);

      if (videoElement.buffered && videoElement.buffered.length > 0) {
        try {
          const bufferedEnd = videoElement.buffered.end(videoElement.buffered.length - 1);
          const bufInRange = Math.min(end, Math.max(start, bufferedEnd)) - start;
          setBufferedProgress(Math.min(100, Math.max(0, (bufInRange / total) * 100)));
        } catch {
          // Ignore range errors on detached media
        }
      }
    };

    handleTimeUpdate();
    videoElement.addEventListener('timeupdate', handleTimeUpdate);
    videoElement.addEventListener('progress', handleTimeUpdate);
    return () => {
      videoElement.removeEventListener('timeupdate', handleTimeUpdate);
      videoElement.removeEventListener('progress', handleTimeUpdate);
    };
  }, [videoElement, getTrimBounds, isDragging]);

  const calculateFractionFromPointer = (clientX: number): number => {
    if (!progressBarRef.current) return 0;
    const rect = progressBarRef.current.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const clickX = clientX - rect.left;
    return Math.min(1, Math.max(0, clickX / rect.width));
  };

  const applySeek = (fraction: number) => {
    if (!videoElement) return;
    const { duration, start, end, total } = getTrimBounds();
    if (duration <= 0) return;

    const targetTime = start + fraction * total;
    if (Number.isFinite(targetTime)) {
      videoElement.currentTime = Math.min(end, Math.max(start, targetTime));
    }
  };

  const setDraggingState = (next: boolean) => {
    setIsDragging(next);
    onScrubStateChange?.(next);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const fraction = calculateFractionFromPointer(e.clientX);
    const percent = fraction * 100;

    setDraggingState(true);
    setDragProgress(percent);
    setHoverFraction(fraction);
    applySeek(fraction);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture unsupported
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const fraction = calculateFractionFromPointer(e.clientX);
    if (e.pointerType === 'mouse' || isDragging) {
      setHoverFraction(fraction);
    }
    if (!isDragging) return;
    e.stopPropagation();

    setDragProgress(fraction * 100);
    applySeek(fraction);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    e.stopPropagation();

    const fraction = calculateFractionFromPointer(e.clientX);
    applySeek(fraction);
    setProgress(fraction * 100);
    setDraggingState(false);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setDraggingState(false);
    setHoverFraction(null);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!videoElement) return;
    const { duration, start, end, total } = getTrimBounds();
    if (duration <= 0) return;

    let step = 0;
    if (e.key === 'ArrowLeft') step = -total * 0.05;
    else if (e.key === 'ArrowRight') step = total * 0.05;
    else if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      videoElement.currentTime = start;
      setProgress(0);
      return;
    } else if (e.key === 'End') {
      e.preventDefault();
      e.stopPropagation();
      videoElement.currentTime = end;
      setProgress(100);
      return;
    } else {
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    const newTime = Math.min(end, Math.max(start, videoElement.currentTime + step));
    videoElement.currentTime = newTime;
    const newPercent = Math.min(100, Math.max(0, ((newTime - start) / total) * 100));
    setProgress(newPercent);
  };

  const displayProgress = isDragging ? dragProgress : progress;
  const { duration, start, total } = getTrimBounds();
  const previewFraction = isDragging ? displayProgress / 100 : hoverFraction;
  const previewSeconds = previewFraction !== null && duration > 0
    ? start + previewFraction * total
    : null;

  return (
    <div
      ref={progressBarRef}
      role="slider"
      tabIndex={0}
      aria-label={typeof document !== 'undefined' && document.documentElement.lang === 'ka' ? 'ვიდეოს დროის ზოლი' : 'Video playback scrub bar'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(displayProgress)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={() => {
        if (!isDragging) setHoverFraction(null);
      }}
      onKeyDown={handleKeyDown}
      onClick={(e) => e.stopPropagation()}
      className="relative w-full h-6 md:h-5 flex items-center cursor-pointer group/scrub touch-none select-none focus:outline-none focus-visible:ring-1 focus-visible:ring-proton-accent rounded-full"
      style={{ touchAction: 'none' }}
    >
      {/* Floating Timestamp Tooltip on Hover / Scrub */}
      {previewFraction !== null && previewSeconds !== null && (
        <div
          className="absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded-md bg-zinc-950/95 border border-white/15 text-[11px] font-mono tabular-nums text-white shadow-lg pointer-events-none whitespace-nowrap"
          style={{ left: `${Math.min(94, Math.max(6, previewFraction * 100))}%` }}
        >
          {formatTimecode(previewSeconds)}
        </div>
      )}

      {/* Track */}
      <div
        className={cn(
          'w-full rounded-full bg-white/20 relative overflow-visible transition-all duration-150',
          isDragging ? 'h-1.5 bg-white/30' : 'h-[3px] group-hover/scrub:h-1.5'
        )}
      >
        {/* Buffered Segment */}
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-white/25 pointer-events-none transition-[width] duration-200"
          style={{ width: `${bufferedProgress}%` }}
        />

        {/* Played Segment */}
        <div
          className={cn(
            'h-full rounded-full bg-proton-accent relative transition-[width]',
            isDragging ? 'duration-0' : 'duration-75'
          )}
          style={{ width: `${displayProgress}%` }}
        >
          {/* Tactile Thumb */}
          <div
            className={cn(
              'absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 rounded-full bg-white shadow-md ring-2 ring-proton-accent/60 pointer-events-none transition-all duration-150',
              isDragging
                ? 'w-3.5 h-3.5 opacity-100 scale-100'
                : 'w-2.5 h-2.5 opacity-0 group-hover/scrub:opacity-100 scale-75 group-hover/scrub:scale-100'
            )}
          />
        </div>
      </div>
    </div>
  );
}

export interface ClipPlayerProps {
  clip: Clip;
  index: number;
  currentIndex: number;
  totalClips: number;
  isPlaying: boolean;
  isMuted: boolean;
  volume?: number;
  isBuffering: boolean;
  isMounted?: boolean;
  activeFilter: 'none' | 'noir' | 'vintage' | 'warm' | 'glitch';
  showFiltersPanel: boolean;
  soundOverlay: { visible: boolean; muted: boolean };
  doubleTapHearts: { [clipId: string]: boolean };
  loadedVideoIds: { [clipId: string]: boolean };
  failedVideoIds: { [clipId: string]: boolean };
  dynamicPlaceholderThumbnails: { [clipId: string]: string };
  appliedFixes: { [clipId: string]: string[] };
  expandedCaptions: { [clipId: string]: boolean };
  commentsCount: number;
  isLikedByMe?: boolean;
  currentUser: any | null;
  hasSellerListings: boolean;
  language: 'en' | 'ka';
  videoRefCallback: (index: number, el: HTMLVideoElement | null) => void;
  videoElement: HTMLVideoElement | null;
  getClipVideoUrl: (clip: Clip, index: number) => string;
  onTogglePlay: (index: number) => void;
  onDoubleTap: (clip: Clip) => void;
  onToggleMute: () => void;
  onVolumeChange?: (volume: number) => void;
  onLikeToggle: (clip: Clip) => void;
  onOpenComments: () => void;
  onShareClip: (clip: Clip) => void;
  onToggleFiltersPanel: () => void;
  onRunAutoFix: (clip: Clip) => void;
  onOpenTagging: (clip: Clip) => void;
  onDeleteClip: (clip: Clip) => void;
  onOpenCreatorProfile: (creatorId: string, creatorName: string, creatorAvatar?: string) => void;
  onHashtagClick: (tag: string) => void;
  onToggleExpandCaption: (clipId: string) => void;
  onOpenCheckout: (clip: Clip) => void;
  onVideoMetadataLoad: (clipId: string, e: React.SyntheticEvent<HTMLVideoElement>) => void;
  onVideoPlayStateChange: (isPlaying: boolean) => void;
  onVideoBufferingStateChange: (isBuffering: boolean) => void;
  onVideoLoadSuccess: (clipId: string) => void;
  onVideoFallback?: (clipId: string, fallbackUrl?: string) => void;
  onRetryVideo?: (clipId: string) => void;
  onFullscreenRequestRef?: (index: number, toggleFn: (() => void) | null) => void;
}

export function ClipPlayer({
  clip,
  index: idx,
  currentIndex,
  totalClips,
  isPlaying,
  isMuted,
  volume = 0.85,
  isBuffering,
  isMounted,
  activeFilter,
  showFiltersPanel,
  soundOverlay,
  doubleTapHearts,
  loadedVideoIds,
  failedVideoIds,
  dynamicPlaceholderThumbnails,
  expandedCaptions,
  commentsCount,
  isLikedByMe: isLikedByMeProp,
  currentUser,
  hasSellerListings: _hasSellerListings,
  language,
  videoRefCallback,
  videoElement,
  getClipVideoUrl,
  onTogglePlay,
  onDoubleTap,
  onToggleMute,
  onVolumeChange,
  onLikeToggle,
  onOpenComments,
  onShareClip,
  onToggleFiltersPanel,
  onRunAutoFix,
  onOpenTagging,
  onDeleteClip,
  onOpenCreatorProfile,
  onHashtagClick,
  onToggleExpandCaption,
  onOpenCheckout,
  onVideoMetadataLoad,
  onVideoPlayStateChange,
  onVideoBufferingStateChange,
  onVideoLoadSuccess,
  onVideoFallback,
  onRetryVideo,
  onFullscreenRequestRef
}: ClipPlayerProps) {
  const isLikedByMe = isLikedByMeProp ?? Boolean(clip.likes?.includes(currentUser?.uid || ''));
  const hasProduct = !!clip.productId;
  const isVirtualMounted = isMounted ?? (Math.abs(idx - currentIndex) <= 1);
  const isCurrentActive = idx === currentIndex;

  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const [localVideoEl, setLocalVideoEl] = useState<HTMLVideoElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentTime, setCurrentTime] = useState<number>(clip.trimStart || 0);
  const [duration, setDuration] = useState<number>(clip.duration || 0);
  const [videoRatio, setVideoRatio] = useState<number>(9 / 16);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [controlsAwake, setControlsAwake] = useState(true);
  const [brokenAvatarUrl, setBrokenAvatarUrl] = useState<string | null>(null);
  const [brokenProductImgUrl, setBrokenProductImgUrl] = useState<string | null>(null);

  const playerContainerRef = useRef<HTMLDivElement>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isTrimmed = Boolean(
    (clip.trimStart && clip.trimStart > 0) ||
    (clip.trimEnd && clip.trimEnd < (clip.duration || 100))
  );

  // Adaptive aspect classification
  const isLandscape = videoRatio > 1.08;
  const isSquare = videoRatio >= 0.92 && videoRatio <= 1.08;

  // Idle auto-dim logic for uninterrupted desktop cinema playback
  const activeCaptionExpanded = Boolean(expandedCaptions[clip.id]);
  const wakeControls = useCallback(() => {
    setControlsAwake(true);
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (isCurrentActive && isPlaying && !isScrubbing && !isMobileMoreOpen && !showFiltersPanel && !activeCaptionExpanded) {
      idleTimerRef.current = setTimeout(() => {
        setControlsAwake(false);
      }, 2600);
    }
  }, [isCurrentActive, isPlaying, isScrubbing, isMobileMoreOpen, showFiltersPanel, activeCaptionExpanded]);

  useEffect(() => {
    if (!isPlaying || isScrubbing || isMobileMoreOpen || showFiltersPanel || activeCaptionExpanded || !isCurrentActive) {
      setControlsAwake(true);
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      return;
    }
    wakeControls();
    return () => {
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, [isPlaying, isScrubbing, isMobileMoreOpen, showFiltersPanel, activeCaptionExpanded, isCurrentActive, wakeControls]);

  // Fullscreen sync across browser events (including iOS Safari native webkitendfullscreen)
  useEffect(() => {
    const handleFullscreenChange = () => {
      const activeEl = document.fullscreenElement || (document as any).webkitFullscreenElement;
      setIsFullscreen(Boolean(activeEl && (activeEl === playerContainerRef.current || activeEl === localVideoEl)));
    };

    const handleWebkitBeginFullscreen = () => {
      setIsFullscreen(true);
    };

    const handleWebkitEndFullscreen = () => {
      setIsFullscreen(false);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);

    if (localVideoEl) {
      localVideoEl.addEventListener('webkitbeginfullscreen', handleWebkitBeginFullscreen as EventListener);
      localVideoEl.addEventListener('webkitendfullscreen', handleWebkitEndFullscreen as EventListener);
    }

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      if (localVideoEl) {
        localVideoEl.removeEventListener('webkitbeginfullscreen', handleWebkitBeginFullscreen as EventListener);
        localVideoEl.removeEventListener('webkitendfullscreen', handleWebkitEndFullscreen as EventListener);
      }
    };
  }, [localVideoEl]);

  const exitFullscreenIfNeeded = useCallback(async () => {
    const activeEl = document.fullscreenElement || (document as any).webkitFullscreenElement;
    if (!activeEl) return;
    try {
      if (document.exitFullscreen) {
        await document.exitFullscreen();
      } else if ((document as any).webkitExitFullscreen) {
        await (document as any).webkitExitFullscreen();
      }
    } catch {
      // Ignore fullscreen exit errors
    }
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      const container = playerContainerRef.current;
      const isCurrentlyFs = Boolean(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement
      );

      if (isCurrentlyFs) {
        await exitFullscreenIfNeeded();
        setIsFullscreen(false);
      } else {
        if (container?.requestFullscreen) {
          await container.requestFullscreen();
          setIsFullscreen(true);
        } else if ((container as any)?.webkitRequestFullscreen) {
          await (container as any).webkitRequestFullscreen();
          setIsFullscreen(true);
        } else if (localVideoEl && (localVideoEl as any).webkitEnterFullscreen) {
          (localVideoEl as any).webkitEnterFullscreen();
          setIsFullscreen(true);
        }
      }
    } catch (err) {
      console.warn('Fullscreen toggle error:', err);
    }
  }, [exitFullscreenIfNeeded, localVideoEl]);

  useEffect(() => {
    if (!onFullscreenRequestRef) return;
    onFullscreenRequestRef(idx, toggleFullscreen);
    return () => onFullscreenRequestRef(idx, null);
  }, [idx, toggleFullscreen, onFullscreenRequestRef]);

  // Touch gesture & double-tap state
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const isSwipingRef = useRef(false);
  const lastTapRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTouchTimeRef = useRef<number>(0);
  const lastDoubleTapFiredRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (idx !== currentIndex) {
      setIsMobileMoreOpen(false);
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = null;
      touchStartRef.current = null;
    }
  }, [idx, currentIndex]);

  const handleVideoTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    wakeControls();
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      time: Date.now()
    };
    isSwipingRef.current = false;
    lastTouchTimeRef.current = Date.now();
  };

  const handleVideoTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStartRef.current || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = Math.abs(touch.clientX - touchStartRef.current.x);
    const dy = Math.abs(touch.clientY - touchStartRef.current.y);

    if (dx > 12 || dy > 12) {
      isSwipingRef.current = true;
    }
  };

  const handleVideoTouchEnd = () => {
    lastTouchTimeRef.current = Date.now();
    if (!touchStartRef.current) return;
    const now = Date.now();
    const tapDuration = now - touchStartRef.current.time;
    const wasSwiping = isSwipingRef.current;
    const touchPoint = touchStartRef.current;
    touchStartRef.current = null;

    if (wasSwiping || tapDuration > 450) {
      lastTapRef.current = null;
      return;
    }

    const prevTap = lastTapRef.current;
    if (prevTap) {
      const timeDiff = now - prevTap.time;
      const dist = Math.hypot(touchPoint.x - prevTap.x, touchPoint.y - prevTap.y);

      if (timeDiff >= 50 && timeDiff <= 350 && dist < 40) {
        if (singleTapTimerRef.current) {
          clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastTapRef.current = null;
        lastDoubleTapFiredRef.current = now;
        onDoubleTap(clip);
        return;
      }
    }

    lastTapRef.current = {
      x: touchPoint.x,
      y: touchPoint.y,
      time: now
    };

    if (singleTapTimerRef.current) {
      clearTimeout(singleTapTimerRef.current);
    }
    singleTapTimerRef.current = setTimeout(() => {
      onTogglePlay(idx);
      singleTapTimerRef.current = null;
      lastTapRef.current = null;
    }, 240);
  };

  const handleVideoClick = () => {
    wakeControls();
    if (Date.now() - lastTouchTimeRef.current < 600) {
      return;
    }
    onTogglePlay(idx);
  };

  const handleVideoDoubleClick = () => {
    if (Date.now() - lastDoubleTapFiredRef.current < 600) {
      return;
    }
    lastDoubleTapFiredRef.current = Date.now();
    onDoubleTap(clip);
  };

  const resolvedVideoEl = videoElement || localVideoEl;
  const ambientBackdropUrl = clip.thumbnailUrl || dynamicPlaceholderThumbnails[clip.id] || '';
  const shouldDimDesktopChrome =
    !controlsAwake &&
    isPlaying &&
    !isScrubbing &&
    !isMobileMoreOpen &&
    !showFiltersPanel &&
    !activeCaptionExpanded;

  const VolumeIcon = isMuted || volume === 0 ? VolumeX : volume < 0.45 ? Volume1 : Volume2;

  const showCreatorAvatar = Boolean(clip.creatorAvatar && brokenAvatarUrl !== clip.creatorAvatar);
  const showProductImg = Boolean(clip.productInfo?.image && brokenProductImgUrl !== clip.productInfo.image);

  const renderTransportDock = (isBelowDesktopVideo: boolean) => {
    if (idx !== currentIndex) return null;
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        onMouseMove={wakeControls}
        className={cn(
          'flex flex-col transition-opacity duration-300 pointer-events-auto',
          isBelowDesktopVideo
            ? cn(
                'hidden md:flex shrink-0 w-full bg-zinc-950/95 border-t border-white/[0.08] px-3.5 py-1.5 gap-0.5',
                shouldDimDesktopChrome && 'md:opacity-45 hover:md:opacity-100'
              )
            : cn(
                isFullscreen ? 'flex' : 'flex md:hidden',
                'px-3 sm:px-4 pb-2 pt-0.5 gap-1',
                isFullscreen && shouldDimDesktopChrome && 'md:opacity-0 md:pointer-events-none'
              )
        )}
      >
        <ReelProgressBar
          videoElement={resolvedVideoEl}
          clip={clip}
          onScrubStateChange={setIsScrubbing}
        />

        <div className="flex items-center justify-between gap-2">
          {/* Left Transport Cluster: Play/Pause + Timecode */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTogglePlay(idx);
              }}
              aria-label={
                isPlaying
                  ? (language === 'ka' ? 'პაუზა' : 'Pause')
                  : (language === 'ka' ? 'დაკვრა' : 'Play')
              }
              title={
                isPlaying
                  ? (language === 'ka' ? 'პაუზა (Space)' : 'Pause (Space)')
                  : (language === 'ka' ? 'დაკვრა (Space)' : 'Play (Space)')
              }
              className={cn(
                'rounded-xl bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.1] text-white flex items-center justify-center transition-colors cursor-pointer shrink-0',
                isBelowDesktopVideo ? 'w-9 h-9 min-w-[36px] min-h-[36px]' : 'min-w-[44px] min-h-[44px]'
              )}
            >
              {isPlaying ? (
                <Pause size={16} className="fill-white" />
              ) : (
                <Play size={16} className="fill-white ml-0.5" />
              )}
            </button>

            <div
              className="px-2 py-1 rounded-lg bg-black/45 border border-white/[0.08] text-[11px] font-mono tabular-nums text-zinc-200 flex items-center gap-1 shrink-0"
              title={language === 'ka' ? 'დროის კოდი' : 'Playback time'}
            >
              <span>{formatTimecode(currentTime)}</span>
              <span className="text-zinc-500">/</span>
              <span className="text-zinc-400">{formatTimecode(duration || clip.duration)}</span>
            </div>
          </div>

          {/* Right Transport Cluster: Mute + Desktop Volume Slider + Fullscreen */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center gap-1 rounded-xl bg-white/[0.06] border border-white/[0.08] pr-1 sm:pr-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleMute();
                }}
                aria-label={isMuted ? (language === 'ka' ? 'ხმის ჩართვა' : 'Unmute') : (language === 'ka' ? 'ხმის გათიშვა' : 'Mute')}
                title={isMuted ? (language === 'ka' ? 'ხმის ჩართვა (M)' : 'Unmute (M)') : (language === 'ka' ? 'ხმის გათიშვა (M)' : 'Mute (M)')}
                className={cn(
                  'rounded-xl hover:bg-white/[0.1] text-white flex items-center justify-center transition-colors cursor-pointer',
                  isBelowDesktopVideo ? 'w-9 h-9 min-w-[36px] min-h-[36px]' : 'min-w-[44px] min-h-[44px]'
                )}
              >
                <VolumeIcon size={16} />
              </button>

              {onVolumeChange && (
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    e.stopPropagation();
                    onVolumeChange(parseFloat(e.target.value));
                  }}
                  onClick={(e) => e.stopPropagation()}
                  aria-label={language === 'ka' ? 'ხმის სიმძლავრე' : 'Volume'}
                  className="hidden sm:block w-14 md:w-20 h-1 accent-[var(--proton-accent)] cursor-pointer"
                />
              )}
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleFullscreen();
              }}
              aria-label={
                isFullscreen
                  ? (language === 'ka' ? 'სრული ეკრანიდან გამოსვლა' : 'Exit Fullscreen')
                  : (language === 'ka' ? 'სრული ეკრანი' : 'Fullscreen')
              }
              title={
                isFullscreen
                  ? (language === 'ka' ? 'სრული ეკრანიდან გამოსვლა (F)' : 'Exit Fullscreen (F)')
                  : (language === 'ka' ? 'სრული ეკრანი (F)' : 'Fullscreen (F)')
              }
              className={cn(
                'rounded-xl bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.1] text-white flex items-center justify-center transition-colors cursor-pointer',
                isBelowDesktopVideo ? 'w-9 h-9 min-w-[36px] min-h-[36px]' : 'min-w-[44px] min-h-[44px]'
              )}
            >
              {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className="w-full h-full min-h-full flex-shrink-0 snap-start snap-always relative flex items-center justify-center p-0 md:py-3 md:pl-4 md:pr-20 lg:py-4 lg:pl-6 lg:pr-24 overflow-hidden"
    >
      {/* CINEMA STAGE COMPOSITION: VIDEO FRAME + DESKTOP EXTERNAL ACTION RAIL */}
      <div className="w-full h-full flex items-center justify-center md:gap-4 lg:gap-6 max-w-6xl mx-auto">

        {/* MAIN VIDEO STAGE FRAME */}
        <div
          ref={playerContainerRef}
          onMouseMove={wakeControls}
          onMouseEnter={wakeControls}
          onMouseLeave={() => {
            if (isCurrentActive && isPlaying && !isScrubbing && !isMobileMoreOpen && !showFiltersPanel && !activeCaptionExpanded) {
              setControlsAwake(false);
            }
          }}
          className={cn(
            'clips-player relative bg-zinc-950 overflow-hidden flex flex-col justify-between group pointer-events-auto select-none',
            // Mobile: edge-to-edge full bleed canvas
            'w-full h-full rounded-none border-0 shadow-none',
            // Desktop: sculpted obsidian Cinema Stage (video stage + below-video transport dock)
            !isFullscreen && 'md:rounded-[24px] md:border md:border-white/[0.1] md:shadow-[0_24px_80px_rgba(0,0,0,0.85)] md:shrink-0',
            !isFullscreen && !isLandscape && !isSquare && 'md:h-full md:max-h-[min(100%,860px)] md:w-fit md:min-w-[310px] md:max-w-[min(calc(100%-5.5rem),520px)]',
            !isFullscreen && isSquare && 'md:h-full md:max-h-[min(100%,720px)] md:w-fit md:min-w-[340px] md:max-w-[min(calc(100%-5.5rem),680px)]',
            !isFullscreen && isLandscape && 'md:w-[min(calc(100%-5.5rem),920px)] md:h-auto md:max-h-full',
            // Fullscreen: zero border, true aspect ratio preserved via object-contain
            isFullscreen && 'fixed inset-0 z-50 w-screen h-screen max-w-none max-h-none rounded-none border-none shadow-none bg-black'
          )}
          style={{ '--clip-ratio': String(videoRatio) } as React.CSSProperties}
        >
          {/* VIDEO STAGE AREA (Holds video + overlaid HUDs; Desktop Transport Dock sits below when !isFullscreen) */}
          <div
            className={cn(
              'relative w-full flex-1 min-h-0 overflow-hidden bg-black',
              !isFullscreen && 'md:[aspect-ratio:var(--clip-ratio)] md:shrink-0',
              !isFullscreen && !isLandscape && 'md:w-auto md:mx-auto md:max-w-full'
            )}
          >
          {/* VIDEO CANVAS & AMBIENT MATTE */}
          <div
            className="absolute inset-0 z-0 flex items-center justify-center overflow-hidden cursor-pointer bg-zinc-950"
            onTouchStart={handleVideoTouchStart}
            onTouchMove={handleVideoTouchMove}
            onTouchEnd={handleVideoTouchEnd}
            onClick={handleVideoClick}
            onDoubleClick={handleVideoDoubleClick}
          >
            {/* Subtle blurred ambient matte for letterboxed frames */}
            {ambientBackdropUrl && (
              <img
                referrerPolicy="no-referrer"
                src={ambientBackdropUrl}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover opacity-20 blur-2xl scale-110 pointer-events-none select-none"
              />
            )}

            {isVirtualMounted ? (
              <video
                ref={el => {
                  videoRefCallback(idx, el);
                  setLocalVideoEl(el);
                }}
                src={getClipVideoUrl(clip, idx)}
                loop
                playsInline
                muted={isMuted}
                preload={isCurrentActive ? 'auto' : 'none'}
                autoPlay={isCurrentActive && isPlaying}
                className={cn(
                  'relative z-[1] w-full h-full object-contain transition-all duration-300',
                  activeFilter === 'noir' && 'grayscale contrast-[1.2] brightness-95',
                  activeFilter === 'vintage' && 'sepia brightness-[0.88] contrast-[1.05] saturate-[1.25]',
                  activeFilter === 'warm' && 'saturate-[1.45] contrast-[1.05] brightness-[0.96] sepia-[0.1]',
                  activeFilter === 'glitch' && 'animate-proton-glitch brightness-[1.05] contrast-[1.18] saturate-[1.35]'
                )}
                onPlay={() => { if (isCurrentActive) onVideoPlayStateChange(true); }}
                onPause={() => { if (isCurrentActive) onVideoPlayStateChange(false); }}
                onWaiting={() => { if (isCurrentActive) onVideoBufferingStateChange(true); }}
                onStalled={() => { if (isCurrentActive) onVideoBufferingStateChange(true); }}
                onPlaying={() => { if (isCurrentActive) onVideoBufferingStateChange(false); }}
                onCanPlay={() => { if (isCurrentActive) onVideoBufferingStateChange(false); }}
                onLoadedData={() => {
                  onVideoLoadSuccess(clip.id);
                  if (isCurrentActive) onVideoBufferingStateChange(false);
                }}
                onError={() => {
                  console.warn('Video play/decode error for ID', clip.id);
                  if (isCurrentActive) onVideoBufferingStateChange(false);
                  if (onVideoFallback) {
                    onVideoFallback(clip.id, '');
                  }
                }}
                onLoadedMetadata={(e) => {
                  const video = e.currentTarget;
                  const vDuration = video.duration;
                  if (Number.isFinite(vDuration) && vDuration > 0) {
                    setDuration(vDuration);
                  }
                  if (video.videoWidth > 0 && video.videoHeight > 0) {
                    const naturalRatio = video.videoWidth / video.videoHeight;
                    setVideoRatio(Math.min(2.35, Math.max(0.42, naturalRatio)));
                  }
                  onVideoMetadataLoad(clip.id, e);
                }}
                onTimeUpdate={(e) => {
                  const video = e.currentTarget;
                  const tStart = clip.trimStart || 0;
                  const tEnd = clip.trimEnd || video.duration || Infinity;

                  if (video.currentTime < tStart) {
                    video.currentTime = tStart;
                  }
                  if (video.currentTime > tEnd) {
                    video.currentTime = tStart;
                    video.play().catch(() => {});
                  }

                  setCurrentTime(video.currentTime);
                  if (Number.isFinite(video.duration) && video.duration > 0 && duration === 0) {
                    setDuration(video.duration);
                  }
                }}
              />
            ) : (
              <div className="relative z-[1] w-full h-full flex items-center justify-center bg-zinc-950">
                {(clip.thumbnailUrl || dynamicPlaceholderThumbnails[clip.id]) ? (
                  <img
                    src={clip.thumbnailUrl || dynamicPlaceholderThumbnails[clip.id]}
                    alt={clip.caption || 'Clip preview'}
                    className="w-full h-full object-contain opacity-75"
                    loading="lazy"
                  />
                ) : (
                  <div className="w-full h-full bg-zinc-950 flex items-center justify-center">
                    <div className="w-12 h-12 rounded-full bg-white/[0.06] border border-white/[0.1] flex items-center justify-center text-white/50">
                      <Play size={20} className="ml-0.5" />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Double-Tap Like Heart Feedback */}
            {doubleTapHearts[clip.id] && (
              <motion.div
                initial={{ scale: 0.2, opacity: 0 }}
                animate={{ scale: [0.4, 1.25, 1.0, 1.15, 0], opacity: [0, 1, 1, 1, 0] }}
                transition={{ duration: 0.75, ease: 'easeOut' }}
                className="absolute pointer-events-none z-30 flex items-center justify-center bg-black/25 backdrop-blur-xs p-5 rounded-full"
              >
                <Heart className="text-rose-500 fill-rose-500 stroke-none drop-shadow-xl" size={72} />
              </motion.div>
            )}

            {/* Sound Mute / Unmute Overlay Toast */}
            {soundOverlay.visible && idx === currentIndex && (
              <motion.div
                initial={{ scale: 0.85, opacity: 0 }}
                animate={{ scale: 1, opacity: 0.92 }}
                exit={{ scale: 1.1, opacity: 0 }}
                className="absolute pointer-events-none z-30 bg-zinc-950/85 px-4 py-3 rounded-2xl flex flex-col items-center justify-center gap-1 border border-white/[0.12] shadow-2xl backdrop-blur-md"
              >
                {soundOverlay.muted ? (
                  <>
                    <VolumeX className="text-white" size={26} />
                    <span className="text-[11px] font-semibold text-white tracking-wide">
                      {language === 'ka' ? 'დამუტულია' : 'Muted'}
                    </span>
                  </>
                ) : (
                  <>
                    <Volume2 className="text-proton-accent" size={26} />
                    <span className="text-[11px] font-semibold text-white tracking-wide">
                      {language === 'ka' ? 'ხმა ჩართულია' : 'Sound On'}
                    </span>
                  </>
                )}
              </motion.div>
            )}

            {/* Initial Loading Skeleton Overlay */}
            {!loadedVideoIds[clip.id] && !failedVideoIds[clip.id] && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-zinc-950 overflow-hidden">
                {(dynamicPlaceholderThumbnails[clip.id] || clip.thumbnailUrl) ? (
                  <img
                    referrerPolicy="no-referrer"
                    src={dynamicPlaceholderThumbnails[clip.id] || clip.thumbnailUrl}
                    alt="Loading clip preview"
                    className="w-full h-full object-contain pointer-events-none opacity-55 blur-xs"
                  />
                ) : (
                  <div className="absolute inset-0 bg-gradient-to-b from-zinc-900/70 via-zinc-950 to-black" />
                )}
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-black/45 backdrop-blur-xs">
                  <div className="p-3.5 rounded-full bg-white/[0.06] border border-white/[0.12] backdrop-blur-md">
                    <svg className="animate-spin h-6 w-6 text-proton-accent" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3.5" />
                      <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                  </div>
                  <span className="text-[11px] font-mono font-medium tracking-wider text-zinc-300 uppercase">
                    {language === 'ka' ? 'ვიდეო იტვირთება...' : 'Loading Clip...'}
                  </span>
                </div>
              </div>
            )}

            {/* Playback Error & Retry Overlay */}
            {failedVideoIds[clip.id] && (
              <div className="absolute inset-0 z-20 bg-zinc-950/92 flex flex-col items-center justify-center p-6 text-center gap-4 pointer-events-auto overflow-hidden">
                {clip.thumbnailUrl && (
                  <img
                    src={clip.thumbnailUrl}
                    alt={clip.caption || 'Clip thumbnail'}
                    className="absolute inset-0 w-full h-full object-contain opacity-20 blur-sm pointer-events-none"
                  />
                )}
                <div className="relative z-10 p-3.5 bg-red-500/10 border border-red-500/30 text-red-400 rounded-full">
                  <AlertCircle size={26} />
                </div>
                <p className="relative z-10 text-xs text-zinc-200 font-medium max-w-[290px] leading-relaxed">
                  {language === 'ka'
                    ? 'კლიპის ჩატვირთვა ვერ მოხერხდა. შესაძლოა, ვიდეოს ფორმატი ბრაუზერის მიერ არ იყოს მხარდაჭერილი.'
                    : 'Unable to load this clip. The video format may not be supported by your browser.'}
                </p>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRetryVideo?.(clip.id);
                    if (localVideoEl) {
                      localVideoEl.load();
                      localVideoEl.play().catch(() => {});
                    }
                  }}
                  className="relative z-10 min-h-[44px] px-5 py-2.5 rounded-xl bg-proton-accent/15 hover:bg-proton-accent/25 text-proton-accent border border-proton-accent/40 text-xs font-semibold transition-all cursor-pointer flex items-center gap-2"
                >
                  <RotateCcw size={15} />
                  <span>{language === 'ka' ? 'თავიდან სცადე' : 'Retry'}</span>
                </button>
              </div>
            )}

            {/* Scanline overlay only for Glitch filter */}
            {activeFilter === 'glitch' && (
              <div className="absolute inset-0 pointer-events-none z-10 bg-[linear-gradient(rgba(18,16,16,0)_50%,_rgba(0,0,0,0.2)_50%)] bg-[size:100%_4px] opacity-60 mix-blend-overlay" />
            )}

            {/* Buffering Spinner */}
            <AnimatePresence>
              {isBuffering && idx === currentIndex && loadedVideoIds[clip.id] && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute pointer-events-none z-10 bg-black/35 p-3.5 rounded-full flex items-center justify-center backdrop-blur-xs"
                >
                  <svg className="animate-spin h-7 w-7 text-proton-accent" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3.5" />
                    <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Center Paused Affordance */}
            <AnimatePresence>
              {!isPlaying && idx === currentIndex && !failedVideoIds[clip.id] && loadedVideoIds[clip.id] && (
                <motion.div
                  initial={{ scale: 0.75, opacity: 0 }}
                  animate={{ scale: 1, opacity: 0.92 }}
                  exit={{ scale: 1.15, opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="absolute pointer-events-none z-10 w-16 h-16 rounded-full bg-black/55 border border-white/15 flex items-center justify-center shadow-2xl backdrop-blur-md"
                >
                  <Play className="text-white fill-white ml-1" size={28} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* TOP STAGE STATUS STRIP (Index + Active State Chips, Auto-dims on Desktop Idle) */}
          <div
            className={cn(
              'absolute top-3 left-3 right-3 z-20 flex items-center justify-between pointer-events-none transition-opacity duration-300',
              shouldDimDesktopChrome && 'md:opacity-0'
            )}
          >
            <div className={cn('flex items-center gap-2', shouldDimDesktopChrome ? 'pointer-events-auto md:pointer-events-none' : 'pointer-events-auto')}>
              <div className="px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md text-[11px] font-mono tabular-nums font-semibold text-zinc-100 border border-white/[0.12] shadow-sm">
                {idx + 1} / {totalClips}
              </div>

              {isTrimmed && (
                <div className="px-2 py-1 rounded-full bg-black/60 backdrop-blur-md text-[11px] font-medium text-proton-accent border border-proton-accent/30">
                  {language === 'ka' ? 'მოჭრილი' : 'Trimmed'}
                </div>
              )}
            </div>

            {isFullscreen && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFullscreen();
                }}
                className={cn(
                  'min-w-[44px] min-h-[44px] px-3 rounded-full bg-black/70 hover:bg-black/90 backdrop-blur-md border border-white/15 text-white flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer',
                  shouldDimDesktopChrome ? 'pointer-events-auto md:pointer-events-none' : 'pointer-events-auto'
                )}
                aria-label={language === 'ka' ? 'სრული ეკრანიდან გამოსვლა' : 'Exit Fullscreen'}
              >
                <Minimize2 size={16} />
                <span className="hidden sm:inline">{language === 'ka' ? 'გამოსვლა' : 'Exit'}</span>
              </button>
            )}
          </div>

          {/* MOBILE RIGHT THUMB ACTION RAIL (Screens < md, positioned safely above Cinema Transport Dock) */}
          <div className="flex md:hidden absolute right-3 bottom-[92px] z-20 flex-col items-center gap-2 pointer-events-none">
            {/* Creator Avatar (unified 44x44 tap target) */}
            <button
              type="button"
              onClick={async (e) => {
                e.stopPropagation();
                await exitFullscreenIfNeeded();
                onOpenCreatorProfile(clip.creatorId, clip.creatorName, clip.creatorAvatar);
              }}
              aria-label={language === 'ka' ? `ავტორი: @${clip.creatorName}` : `Creator: @${clip.creatorName}`}
              className="relative pointer-events-auto w-11 h-11 min-w-[44px] min-h-[44px] rounded-full border border-white/30 bg-zinc-900 shadow-lg flex items-center justify-center text-white cursor-pointer"
            >
              <span className="w-full h-full rounded-full overflow-hidden flex items-center justify-center">
                {showCreatorAvatar ? (
                  <img
                    referrerPolicy="no-referrer"
                    src={clip.creatorAvatar}
                    alt={clip.creatorName}
                    onError={() => setBrokenAvatarUrl(clip.creatorAvatar || '')}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <UserIcon size={18} />
                )}
              </span>
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-proton-accent text-proton-on-accent flex items-center justify-center border border-black pointer-events-none">
                <Plus size={10} strokeWidth={3} />
              </span>
            </button>

            {/* Like */}
            <div className="flex flex-col items-center gap-0.5 pointer-events-auto">
              <motion.button
                type="button"
                whileTap={{ scale: 0.82 }}
                onClick={(e) => {
                  e.stopPropagation();
                  onLikeToggle(clip);
                }}
                aria-label={isLikedByMe ? (language === 'ka' ? 'მოწონების გაუქმება' : 'Unlike clip') : (language === 'ka' ? 'კლიპის მოწონება' : 'Like clip')}
                className={cn(
                  'min-w-[44px] min-h-[44px] rounded-full bg-black/55 backdrop-blur-md border transition-colors shadow-lg cursor-pointer flex items-center justify-center',
                  isLikedByMe
                    ? 'border-rose-500/50 text-rose-400 bg-rose-500/20'
                    : 'border-white/[0.15] text-white hover:bg-black/75'
                )}
              >
                <Heart className={cn('h-5 w-5', isLikedByMe && 'fill-rose-500 text-rose-500')} />
              </motion.button>
              <span className="text-[11px] font-semibold tabular-nums text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
                {clip.likesCount || 0}
              </span>
            </div>

            {/* Comments */}
            <div className="flex flex-col items-center gap-0.5 pointer-events-auto">
              <button
                type="button"
                onClick={async (e) => {
                  e.stopPropagation();
                  await exitFullscreenIfNeeded();
                  onOpenComments();
                }}
                aria-label={language === 'ka' ? `კომენტარები (${commentsCount})` : `Comments (${commentsCount})`}
                className="min-w-[44px] min-h-[44px] rounded-full bg-black/55 backdrop-blur-md border border-white/[0.15] text-white hover:bg-black/75 transition-colors shadow-lg cursor-pointer flex items-center justify-center"
              >
                <MessageSquare className="h-5 w-5" />
              </button>
              <span className="text-[11px] font-semibold tabular-nums text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
                {commentsCount}
              </span>
            </div>

            {/* Share */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onShareClip(clip);
              }}
              aria-label={language === 'ka' ? 'კლიპის გაზიარება' : 'Share clip'}
              className="pointer-events-auto min-w-[44px] min-h-[44px] rounded-full bg-black/55 backdrop-blur-md border border-white/[0.15] text-white hover:bg-black/75 transition-colors shadow-lg cursor-pointer flex items-center justify-center"
            >
              <Share2 className="h-5 w-5" />
            </button>

            {/* More Tools */}
            <div className="flex flex-col items-center gap-0.5 pointer-events-auto">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMobileMoreOpen(prev => !prev);
                }}
                className={cn(
                  'min-w-[44px] min-h-[44px] rounded-full border backdrop-blur-md transition-colors shadow-lg cursor-pointer flex items-center justify-center relative',
                  isMobileMoreOpen
                    ? 'bg-proton-accent/25 border-proton-accent text-white'
                    : 'bg-black/55 border-white/[0.15] text-white hover:bg-black/75'
                )}
                aria-label={language === 'ka' ? 'მეტი ხელსაწყო' : 'More actions'}
                aria-expanded={isMobileMoreOpen}
              >
                <MoreVertical className="h-5 w-5" />
                {(showFiltersPanel || isTrimmed || clip.productId) && !isMobileMoreOpen && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-proton-accent border border-black" />
                )}
              </button>
              <span className="text-[11px] font-medium text-white/90 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
                {language === 'ka' ? 'მეტი' : 'More'}
              </span>
            </div>
          </div>

          {/* MOBILE "MORE TOOLS" POPOVER MENU */}
          <AnimatePresence>
            {isMobileMoreOpen && (
              <>
                <div
                  className="md:hidden absolute inset-0 z-30 pointer-events-auto bg-black/35 backdrop-blur-[2px]"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMobileMoreOpen(false);
                  }}
                />
                <motion.div
                  initial={{ opacity: 0, scale: 0.94, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.94, y: 8 }}
                  transition={{ duration: 0.14 }}
                  className="md:hidden absolute right-14 bottom-[96px] z-40 w-52 max-w-[calc(100%-4.5rem)] rounded-2xl bg-zinc-950/95 border border-white/[0.14] shadow-2xl backdrop-blur-xl p-1.5 flex flex-col gap-1 pointer-events-auto select-none"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="px-3 py-1 flex items-center justify-between border-b border-white/[0.08] text-zinc-400">
                    <span className="text-[11px] font-semibold uppercase tracking-wider">
                      {language === 'ka' ? 'ხელსაწყოები' : 'Clip Tools'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsMobileMoreOpen(false)}
                      aria-label={language === 'ka' ? 'დახურვა' : 'Close menu'}
                      className="min-w-[44px] min-h-[44px] -mr-1.5 flex items-center justify-center rounded-xl hover:bg-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      await exitFullscreenIfNeeded();
                      onToggleFiltersPanel();
                      setIsMobileMoreOpen(false);
                    }}
                    className={cn(
                      'w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between text-left text-xs font-semibold transition-colors cursor-pointer',
                      showFiltersPanel
                        ? 'bg-proton-accent/20 text-white border border-proton-accent/40'
                        : 'text-zinc-100 hover:bg-white/[0.08]'
                    )}
                  >
                    <div className="flex items-center gap-2.5">
                      <Sparkles size={16} className="text-proton-accent" />
                      <span>{language === 'ka' ? 'ფილტრები' : 'Filters'}</span>
                    </div>
                  </button>

                  {clip.creatorId === currentUser?.uid && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await exitFullscreenIfNeeded();
                        onRunAutoFix(clip);
                        setIsMobileMoreOpen(false);
                      }}
                      className={cn(
                        'w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between text-left text-xs font-semibold transition-colors cursor-pointer',
                        isTrimmed
                          ? 'bg-proton-accent/20 text-white border border-proton-accent/40'
                          : 'text-zinc-100 hover:bg-white/[0.08]'
                      )}
                    >
                      <div className="flex items-center gap-2.5">
                        <Scissors size={16} className="text-zinc-300" />
                        <span>{language === 'ka' ? 'ვიდეოს მოჭრა' : 'Trim & Adjust'}</span>
                      </div>
                      {isTrimmed && (
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-proton-accent/20 text-proton-accent font-mono">
                          {language === 'ka' ? 'მოჭრილი' : 'Trimmed'}
                        </span>
                      )}
                    </button>
                  )}

                  {clip.creatorId === currentUser?.uid && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await exitFullscreenIfNeeded();
                        onOpenTagging(clip);
                        setIsMobileMoreOpen(false);
                      }}
                      className={cn(
                        'w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between text-left text-xs font-semibold transition-colors cursor-pointer',
                        clip.productId
                          ? 'bg-proton-accent/20 text-white border border-proton-accent/40'
                          : 'text-zinc-100 hover:bg-white/[0.08]'
                      )}
                    >
                      <div className="flex items-center gap-2.5">
                        <Tag size={16} className="text-zinc-300" />
                        <span>{clip.productId ? (language === 'ka' ? 'პროდუქტი მიბმულია' : 'Tagged') : (language === 'ka' ? 'პროდუქტის მიბმა' : 'Tag Product')}</span>
                      </div>
                    </button>
                  )}

                  {clip.creatorId === currentUser?.uid && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await exitFullscreenIfNeeded();
                        onDeleteClip(clip);
                        setIsMobileMoreOpen(false);
                      }}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                    >
                      <Trash2 size={16} />
                      <span>{language === 'ka' ? 'კლიპის წაშლა' : 'Delete Clip'}</span>
                    </button>
                  )}
                </motion.div>
              </>
            )}
          </AnimatePresence>

          {/* BOTTOM CINEMA HUD: COMPACT METADATA OVERLAY + MOBILE/FULLSCREEN TRANSPORT DOCK */}
          <div
            className={cn(
              'absolute bottom-0 left-0 right-0 z-20 flex flex-col justify-end bg-gradient-to-t from-black/88 via-black/45 to-transparent pt-6 md:pt-5 pointer-events-none transition-all duration-300',
              shouldDimDesktopChrome && 'md:opacity-0 md:translate-y-1'
            )}
          >
            {/* METADATA, PRODUCT CARD & SOUND INFO */}
            <div className="px-3 sm:px-4 pb-1.5 md:pb-2 pr-16 md:pr-4 flex flex-col gap-1 text-left">
              {/* Creator Handle + Inline Audio Attribution on Desktop */}
              <div
                className={cn(
                  'flex items-center justify-between gap-2 min-w-0 max-w-full',
                  shouldDimDesktopChrome ? 'pointer-events-auto md:pointer-events-none' : 'pointer-events-auto'
                )}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      await exitFullscreenIfNeeded();
                      onOpenCreatorProfile(clip.creatorId, clip.creatorName, clip.creatorAvatar);
                    }}
                    aria-label={language === 'ka' ? `ავტორი: @${clip.creatorName}` : `Creator: @${clip.creatorName}`}
                    className="font-bold text-xs sm:text-[13px] text-white hover:underline flex items-center gap-1 cursor-pointer truncate min-w-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
                  >
                    <span className="truncate">@{clip.creatorName}</span>
                    {clip.creatorId.startsWith('proton-system') && (
                      <CheckCircle2 size={13} className="text-proton-accent shrink-0" />
                    )}
                  </button>
                  <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/[0.08] border border-white/[0.12] text-zinc-200 font-medium shrink-0">
                    {clip.creatorId.startsWith('proton-system')
                      ? (language === 'ka' ? 'ოფიციალური' : 'Official')
                      : (language === 'ka' ? 'ავტორი' : 'Creator')}
                  </span>
                </div>

                {/* Desktop Compact Audio Pill in same row to preserve vertical frame */}
                <div className="hidden md:flex items-center gap-1.5 text-zinc-300 min-w-0 max-w-[200px] shrink">
                  <Music size={11} className="text-zinc-300 shrink-0" />
                  <span className="text-[11px] font-mono text-zinc-200 truncate">
                    {clip.soundName || `Original Audio - @${clip.creatorName}`}
                  </span>
                </div>
              </div>

              {/* Caption & Hashtags */}
              {(() => {
                const isExpanded = !!expandedCaptions[clip.id];
                const rawCaption = clip.caption || '';
                const isLongCaption = rawCaption.length > 75 || rawCaption.split('\n').length > 2;

                if (!rawCaption) return null;

                return (
                  <div
                    className={cn(
                      'w-full max-w-md',
                      shouldDimDesktopChrome ? 'pointer-events-auto md:pointer-events-none' : 'pointer-events-auto'
                    )}
                  >
                    <div
                      className={cn(
                        'transition-all duration-200',
                        isExpanded
                          ? 'max-h-28 sm:max-h-36 overflow-y-auto bg-zinc-950/85 backdrop-blur-md p-2 rounded-xl border border-white/[0.1] shadow-xl custom-scrollbar'
                          : 'overflow-hidden'
                      )}
                    >
                      <p
                        className={cn(
                          'text-xs font-normal text-zinc-100 leading-snug drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] select-text',
                          !isExpanded && 'line-clamp-1 md:line-clamp-2'
                        )}
                      >
                        {rawCaption.split(' ').map((word: string, i: number) => {
                          if (word.startsWith('#')) {
                            return (
                              <span
                                key={i}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onHashtagClick(word);
                                }}
                                className="text-proton-accent font-semibold hover:underline cursor-pointer mr-1"
                              >
                                {word}{' '}
                              </span>
                            );
                          }
                          return word + ' ';
                        })}
                      </p>
                    </div>

                    {isLongCaption && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleExpandCaption(clip.id);
                        }}
                        className="mt-0.5 text-[11px] font-semibold text-zinc-300 hover:text-white cursor-pointer flex items-center gap-1 focus:outline-none"
                      >
                        <span>
                          {isExpanded
                            ? (language === 'ka' ? 'ნაკლების ჩვენება' : 'Show less')
                            : (language === 'ka' ? 'მეტის ნახვა' : 'Show more')}
                        </span>
                        <ChevronDown size={13} className={cn('transition-transform duration-200', isExpanded && 'rotate-180')} />
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* Compact Tagged Product Shoppable Card */}
              {hasProduct && clip.productInfo && (() => {
                const isSoldOut =
                  (clip.productInfo as any).status === 'sold' ||
                  (clip.productInfo as any).isSold ||
                  (clip.productInfo as any).quantity === 0;

                if (isSoldOut) {
                  return (
                    <div
                      className={cn(
                        'bg-zinc-950/85 border border-white/[0.1] rounded-xl px-2 py-1.5 w-full max-w-[260px] sm:max-w-[290px] flex items-center justify-between gap-2 backdrop-blur-md opacity-80',
                        shouldDimDesktopChrome ? 'pointer-events-auto md:pointer-events-none' : 'pointer-events-auto'
                      )}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-zinc-800 border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                          {showProductImg ? (
                            <img
                              referrerPolicy="no-referrer"
                              src={clip.productInfo.image}
                              onError={() => setBrokenProductImgUrl(clip.productInfo?.image || '')}
                              className="w-full h-full object-cover grayscale"
                              alt={clip.productInfo.title}
                            />
                          ) : (
                            <ShoppingBag size={13} className="text-zinc-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex items-center gap-1.5">
                          <h4 className="text-xs font-semibold text-zinc-300 truncate">{clip.productInfo.title}</h4>
                          <span className="text-[11px] font-mono text-zinc-400 line-through shrink-0">${clip.productInfo.price}</span>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-lg bg-zinc-800 text-[11px] font-semibold text-zinc-300 shrink-0">
                        {language === 'ka' ? 'ამოსყიდულია' : 'Sold Out'}
                      </span>
                    </div>
                  );
                }

                return (
                  <button
                    type="button"
                    id={`btn-clip-shop-${clip.id}`}
                    onClick={async (e) => {
                      e.stopPropagation();
                      await exitFullscreenIfNeeded();
                      onOpenCheckout(clip);
                    }}
                    className={cn(
                      'bg-zinc-950/90 hover:bg-zinc-900 border border-white/[0.14] hover:border-proton-accent/60 rounded-xl px-2 py-1.5 w-full max-w-[265px] sm:max-w-[300px] flex items-center justify-between gap-2 shadow-xl backdrop-blur-md transition-all cursor-pointer group/shop text-left',
                      shouldDimDesktopChrome ? 'pointer-events-auto md:pointer-events-none' : 'pointer-events-auto'
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-lg bg-white/[0.06] border border-white/[0.1] overflow-hidden shrink-0 flex items-center justify-center">
                        {showProductImg ? (
                          <img
                            referrerPolicy="no-referrer"
                            src={clip.productInfo.image}
                            onError={() => setBrokenProductImgUrl(clip.productInfo?.image || '')}
                            className="w-full h-full object-cover"
                            alt={clip.productInfo.title}
                          />
                        ) : (
                          <ShoppingBag size={13} className="text-proton-accent" />
                        )}
                      </div>
                      <div className="min-w-0 flex items-center gap-1.5">
                        <h4 className="text-xs font-semibold text-white truncate">
                          {clip.productInfo.title}
                        </h4>
                        <span className="text-[11px] font-mono text-emerald-400 font-semibold shrink-0">
                          ${clip.productInfo.price}
                        </span>
                      </div>
                    </div>
                    <span className="px-2 py-1 rounded-lg bg-proton-accent group-hover/shop:bg-proton-accent-hover text-proton-on-accent text-[11px] font-semibold flex items-center gap-1 transition-colors shrink-0">
                      <ShoppingBag size={11} />
                      <span>{language === 'ka' ? 'ყიდვა' : 'Buy Now'}</span>
                      <ChevronRight size={11} />
                    </span>
                  </button>
                );
              })()}

              {/* Mobile Audio Track Attribution (Desktop shows inline with creator handle above) */}
              <div className="flex md:hidden items-center gap-1.5 text-zinc-300 pointer-events-auto min-w-0 max-w-[260px]">
                <Music size={11} className="text-zinc-300 shrink-0" />
                <span className="text-[11px] font-mono text-zinc-200 truncate">
                  {clip.soundName || `Original Audio - @${clip.creatorName}`}
                </span>
              </div>
            </div>

            {/* Mobile & Fullscreen Transport Dock inside video overlay */}
            {renderTransportDock(false)}
          </div>
          </div>

          {/* Desktop Non-Overlapping Transport Dock BELOW the video canvas */}
          {!isFullscreen && renderTransportDock(true)}
        </div>

        {/* DESKTOP ADJACENT EXTERNAL ACTION RAIL (Outside video frame on md+ viewports) */}
        <div className="hidden md:flex flex-col items-center justify-end gap-3.5 shrink-0 pb-2">
          {/* Creator Avatar */}
          <button
            type="button"
            onClick={() => onOpenCreatorProfile(clip.creatorId, clip.creatorName, clip.creatorAvatar)}
            aria-label={language === 'ka' ? `ავტორი: @${clip.creatorName}` : `Creator: @${clip.creatorName}`}
            className="relative w-11 h-11 min-w-[44px] min-h-[44px] rounded-full border border-white/20 hover:border-proton-accent bg-zinc-900 transition-colors shadow-lg flex items-center justify-center text-white cursor-pointer"
          >
            <span className="w-full h-full rounded-full overflow-hidden flex items-center justify-center">
              {showCreatorAvatar ? (
                <img
                  referrerPolicy="no-referrer"
                  src={clip.creatorAvatar}
                  alt={clip.creatorName}
                  onError={() => setBrokenAvatarUrl(clip.creatorAvatar || '')}
                  className="w-full h-full object-cover"
                />
              ) : (
                <UserIcon size={18} />
              )}
            </span>
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-proton-accent text-proton-on-accent flex items-center justify-center border border-zinc-950 pointer-events-none">
              <Plus size={10} strokeWidth={3} />
            </span>
          </button>

          {/* Like */}
          <div className="flex flex-col items-center gap-1">
            <motion.button
              type="button"
              whileTap={{ scale: 0.85 }}
              onClick={() => onLikeToggle(clip)}
              aria-label={isLikedByMe ? (language === 'ka' ? 'მოწონების გაუქმება' : 'Unlike clip') : (language === 'ka' ? 'კლიპის მოწონება' : 'Like clip')}
              className={cn(
                'w-11 h-11 min-w-[44px] min-h-[44px] rounded-full border backdrop-blur-md transition-colors shadow-lg cursor-pointer flex items-center justify-center',
                isLikedByMe
                  ? 'bg-rose-500/20 border-rose-500/50 text-rose-400'
                  : 'bg-zinc-900/90 border-white/[0.1] text-white hover:bg-zinc-800'
              )}
            >
              <Heart className={cn('h-5 w-5', isLikedByMe && 'fill-rose-500 text-rose-500')} />
            </motion.button>
            <span className="text-[11px] font-semibold tabular-nums text-zinc-300">
              {clip.likesCount || 0}
            </span>
          </div>

          {/* Comments */}
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenComments();
              }}
              aria-label={language === 'ka' ? `კომენტარები (${commentsCount})` : `Comments (${commentsCount})`}
              className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-white/[0.1] text-white backdrop-blur-md transition-colors shadow-lg cursor-pointer flex items-center justify-center"
            >
              <MessageSquare className="h-5 w-5" />
            </button>
            <span className="text-[11px] font-semibold tabular-nums text-zinc-300">
              {commentsCount}
            </span>
          </div>

          {/* Share */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onShareClip(clip);
            }}
            aria-label={language === 'ka' ? 'კლიპის გაზიარება' : 'Share clip'}
            title={language === 'ka' ? 'გაზიარება' : 'Share'}
            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-white/[0.1] text-white backdrop-blur-md transition-colors shadow-lg cursor-pointer flex items-center justify-center"
          >
            <Share2 className="h-5 w-5" />
          </button>

          {/* Filters */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFiltersPanel();
            }}
            aria-label={language === 'ka' ? 'ფილტრები' : 'Filters'}
            title={language === 'ka' ? 'ფილტრები' : 'Filters'}
            className={cn(
              'w-11 h-11 min-w-[44px] min-h-[44px] rounded-full border backdrop-blur-md transition-colors shadow-lg cursor-pointer flex items-center justify-center',
              showFiltersPanel
                ? 'bg-proton-accent/20 border-proton-accent text-proton-accent'
                : 'bg-zinc-900/90 border-white/[0.1] text-zinc-200 hover:bg-zinc-800'
            )}
          >
            <Sparkles className="h-5 w-5" />
          </button>

          {/* Trim & Adjust (Owner only) */}
          {clip.creatorId === currentUser?.uid && (
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={() => onRunAutoFix(clip)}
                aria-label={language === 'ka' ? 'ვიდეოს მოჭრა და მორგება' : 'Trim and adjust video'}
                title={language === 'ka' ? 'ვიდეოს მოჭრა და მორგება' : 'Trim & Adjust Video'}
                className={cn(
                  'w-11 h-11 min-w-[44px] min-h-[44px] rounded-full border backdrop-blur-md transition-colors shadow-lg cursor-pointer flex items-center justify-center',
                  isTrimmed
                    ? 'bg-proton-accent/20 border-proton-accent text-proton-accent'
                    : 'bg-zinc-900/90 border-white/[0.1] text-zinc-200 hover:bg-zinc-800'
                )}
              >
                <Scissors className="h-5 w-5" />
              </button>
              <span className="text-[11px] font-medium text-zinc-400">
                {language === 'ka' ? 'მოჭრა' : 'Trim'}
              </span>
            </div>
          )}

          {/* Tag Product (Owner only) */}
          {clip.creatorId === currentUser?.uid && (
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenTagging(clip);
                }}
                aria-label={language === 'ka' ? 'პროდუქტის მიბმა' : 'Tag Product'}
                title={language === 'ka' ? 'პროდუქტის მიბმა' : 'Tag Product'}
                className={cn(
                  'w-11 h-11 min-w-[44px] min-h-[44px] rounded-full border backdrop-blur-md transition-colors shadow-lg cursor-pointer flex items-center justify-center',
                  clip.productId
                    ? 'bg-proton-accent/20 border-proton-accent text-proton-accent'
                    : 'bg-zinc-900/90 border-white/[0.1] text-zinc-200 hover:bg-zinc-800'
                )}
              >
                <Tag className="h-5 w-5" />
              </button>
              <span className="text-[11px] font-medium text-zinc-400">
                {clip.productId ? (language === 'ka' ? 'მიბმული' : 'Tagged') : (language === 'ka' ? 'მიბმა' : 'Tag')}
              </span>
            </div>
          )}

          {/* Delete Clip (Owner only) */}
          {clip.creatorId === currentUser?.uid && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteClip(clip);
              }}
              aria-label={language === 'ka' ? 'კლიპის წაშლა' : 'Delete Clip'}
              title={language === 'ka' ? 'კლიპის წაშლა' : 'Delete Clip'}
              className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-red-500/15 hover:bg-red-500/30 border border-red-500/30 text-red-400 backdrop-blur-md transition-colors shadow-lg cursor-pointer flex items-center justify-center"
            >
              <Trash2 className="h-5 w-5" />
            </button>
          )}
        </div>

      </div>
    </div>
  );
}
