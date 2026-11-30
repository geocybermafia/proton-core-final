import React, { useState, useEffect, useRef, useCallback } from 'react';

export function useClipPlayback(clips: any[], containerRef: React.RefObject<HTMLDivElement | null>) {
  const clipsLength = clips.length;
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [volume, setVolumeState] = useState(0.85);

  // Keep a mapping of index -> HTMLVideoElement
  const videoRefs = useRef<{ [key: number]: HTMLVideoElement | null }>({});
  // Keep track of active play promises to avoid AbortError interruptions
  const playPromises = useRef<{ [key: number]: Promise<void> | null }>({});

  const serializedUrls = clips.map(c => c ? `${c.id || ''}:${c.videoUrl || ''}` : '').join(',');

  // Safely register video element references
  const registerVideoRef = useCallback((index: number, el: HTMLVideoElement | null) => {
    if (el) {
      el.muted = isMuted;
      el.volume = volume;
      videoRefs.current[index] = el;
    } else {
      delete videoRefs.current[index];
      delete playPromises.current[index];
    }
  }, [isMuted, volume]);

  const safePlay = useCallback(async (video: HTMLVideoElement, idx: number) => {
    try {
      const promise = video.play();
      playPromises.current[idx] = promise;
      await promise;
      playPromises.current[idx] = null;
      if (idx === currentIndex) {
        setIsPlaying(true);
      }
    } catch (error: any) {
      playPromises.current[idx] = null;
      if (error?.name === 'AbortError') {
        // Interrupted by pause or fast scrolling; expected browser behavior
        return;
      }
      console.warn("Playback play request failed/blocked by browser autoplay rules:", error);
      if (!video.muted) {
        video.muted = true;
        setIsMuted(true);
        try {
          await video.play();
          if (idx === currentIndex) setIsPlaying(true);
        } catch {
          if (idx === currentIndex) setIsPlaying(false);
        }
      } else {
        if (idx === currentIndex) setIsPlaying(false);
      }
    }
  }, [currentIndex]);

  const safePause = useCallback(async (video: HTMLVideoElement, idx: number) => {
    const pending = playPromises.current[idx];
    if (pending) {
      try {
        await pending;
      } catch {
        // ignore
      }
    }
    try {
      video.pause();
    } catch (e) {
      console.warn("Failed to pause video:", e);
    }
  }, []);

  // Track active programmatic smooth scroll so intermediate scroll events do not revert currentIndex
  const programmaticScrollRef = useRef<{
    targetTop: number;
    targetIndex: number;
    safetyTimer: ReturnType<typeof setTimeout> | null;
  } | null>(null);

  const clearProgrammaticScroll = useCallback(() => {
    if (programmaticScrollRef.current?.safetyTimer) {
      clearTimeout(programmaticScrollRef.current.safetyTimer);
    }
    programmaticScrollRef.current = null;
  }, []);

  useEffect(() => {
    return () => clearProgrammaticScroll();
  }, [clearProgrammaticScroll]);

  // Clamp currentIndex if filtered clips list shrinks below active index
  useEffect(() => {
    if (clipsLength === 0 && currentIndex !== 0) {
      setCurrentIndex(0);
    } else if (clipsLength > 0 && currentIndex >= clipsLength) {
      setCurrentIndex(0);
      if (containerRef.current) {
        containerRef.current.scrollTop = 0;
      }
    }
  }, [clipsLength, currentIndex, containerRef]);

  const scrollToClipIndex = useCallback((index: number, behavior: ScrollBehavior = 'smooth') => {
    const clampedIndex = Math.max(0, Math.min(Math.max(0, clipsLength - 1), index));
    const container = containerRef.current;

    if (!container) {
      setCurrentIndex(clampedIndex);
      setIsPlaying(true);
      return;
    }

    const height = container.clientHeight;
    const targetTop = clampedIndex * height;

    clearProgrammaticScroll();

    if (behavior === 'smooth' && Math.abs(container.scrollTop - targetTop) > 4 && height > 0) {
      const safetyTimer = setTimeout(() => {
        programmaticScrollRef.current = null;
      }, 900);
      programmaticScrollRef.current = {
        targetTop,
        targetIndex: clampedIndex,
        safetyTimer,
      };
    }

    setCurrentIndex(clampedIndex);
    setIsPlaying(true);
    container.scrollTo({
      top: targetTop,
      behavior,
    });
  }, [clipsLength, containerRef, clearProgrammaticScroll]);

  // Toggles play/pause for a specific index or currently active clip
  const togglePlay = useCallback((index: number) => {
    const video = videoRefs.current[index];
    if (video) {
      if (!video.paused && index === currentIndex) {
        safePause(video, index);
        setIsPlaying(false);
      } else {
        if (index !== currentIndex) {
          scrollToClipIndex(index, 'smooth');
        } else {
          safePlay(video, index);
        }
      }
    }
  }, [currentIndex, safePause, safePlay, scrollToClipIndex]);

  const toggleMute = useCallback(() => {
    setIsMuted(prev => {
      const nextMuted = !prev;
      if (!nextMuted && volume === 0) {
        setVolumeState(0.75);
      }
      return nextMuted;
    });
  }, [volume]);

  const setVideoVolume = useCallback((nextVolume: number) => {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(nextVolume) ? nextVolume : 0.85));
    setVolumeState(clamped);
    if (clamped === 0) {
      setIsMuted(true);
    } else if (isMuted) {
      setIsMuted(false);
    }
  }, [isMuted]);

  // Sync mute and volume state changes to all video elements dynamically
  useEffect(() => {
    Object.values(videoRefs.current).forEach(video => {
      if (video) {
        video.muted = isMuted;
        video.volume = volume;
      }
    });
  }, [isMuted, volume]);

  // Manage active index playback, pause inactive ones, and handle play-pause promise collisions safely
  useEffect(() => {
    const activeVideo = videoRefs.current[currentIndex];

    // Pause all non-active video elements
    Object.keys(videoRefs.current).forEach((key) => {
      const idx = parseInt(key, 10);
      const video = videoRefs.current[idx];
      if (video && idx !== currentIndex) {
        safePause(video, idx);
        try {
          video.currentTime = 0;
        } catch (e) {
          // ignore
        }
      }
    });

    if (activeVideo) {
      if (isPlaying) {
        if (activeVideo.paused) {
          safePlay(activeVideo, currentIndex);
        }
      } else {
        if (!activeVideo.paused) {
          safePause(activeVideo, currentIndex);
        }
      }
    }
  }, [currentIndex, isPlaying, clipsLength, serializedUrls, safePause, safePlay]);

  // Clear programmatic scroll guard cleanly if browser fires scrollend
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handleScrollEnd = () => {
      clearProgrammaticScroll();
    };
    container.addEventListener('scrollend', handleScrollEnd);
    return () => {
      container.removeEventListener('scrollend', handleScrollEnd);
    };
  }, [containerRef, clearProgrammaticScroll]);

  // Handle active slide tracking via native element scrolls
  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const container = e.currentTarget;
    const scrollPosition = container.scrollTop;
    const height = container.clientHeight;
    if (height === 0) return;

    const pending = programmaticScrollRef.current;
    if (pending) {
      if (Math.abs(scrollPosition - pending.targetTop) <= 4) {
        clearProgrammaticScroll();
      } else {
        return;
      }
    }

    const newIndex = Math.round(scrollPosition / height);
    if (newIndex !== currentIndex && newIndex >= 0 && newIndex < clipsLength) {
      setCurrentIndex(newIndex);
      setIsPlaying(true); // Automatically play the newly scrolled clip
    }
  }, [currentIndex, clipsLength, clearProgrammaticScroll]);

  // Reset states
  const resetPlayback = useCallback(() => {
    clearProgrammaticScroll();
    setCurrentIndex(0);
    setIsPlaying(true);
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
    }
    Object.keys(videoRefs.current).forEach(key => {
      const idx = parseInt(key, 10);
      const video = videoRefs.current[idx];
      if (video) {
        safePause(video, idx);
        try {
          video.currentTime = 0;
        } catch (e) {
          console.warn(e);
        }
      }
    });
  }, [containerRef, safePause, clearProgrammaticScroll]);

  // Clean up and release decoding memory resources completely on unmount (extremely crucial for SPAs with heavy video streams)
  useEffect(() => {
    return () => {
      clearProgrammaticScroll();
      Object.keys(videoRefs.current).forEach(key => {
        const idx = parseInt(key, 10);
        const video = videoRefs.current[idx];
        if (video) {
          try {
            video.pause();
            video.removeAttribute('src');
            video.load();
          } catch (err) {
            console.warn("Failed to clean up video resources on unmount:", err);
          }
        }
      });
      videoRefs.current = {};
      playPromises.current = {};
    };
  }, [clearProgrammaticScroll]);

  return {
    currentIndex,
    setCurrentIndex,
    isPlaying,
    setIsPlaying,
    isMuted,
    setIsMuted,
    volume,
    setVideoVolume,
    videoRefs,
    registerVideoRef,
    togglePlay,
    toggleMute,
    handleScroll,
    scrollToClipIndex,
    clearProgrammaticScroll,
    resetPlayback
  };
}
