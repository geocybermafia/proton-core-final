import React, { useRef, useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sliders, X, Play, Pause, RotateCcw, Check, Scissors } from 'lucide-react';
import { Clip } from '../../types';
import { cn } from '../../lib/utils';
import { useFocusTrap } from '../../hooks/useFocusTrap';

export interface ClipAutoFixModalProps {
  isOpen: boolean;
  clip: Clip | null;
  language: 'en' | 'ka';
  getClipVideoUrl?: (clip: Clip) => string;
  onClose: () => void;
  onSaveTrim: (clip: Clip, trimStart: number, trimEnd: number) => Promise<void> | void;
}

export function ClipAutoFixModal({
  isOpen,
  clip,
  language,
  getClipVideoUrl,
  onClose,
  onSaveTrim,
}: ClipAutoFixModalProps) {
  const modalRef = useFocusTrap<HTMLDivElement>({
    isOpen: isOpen && !!clip,
    onClose,
  });
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState<number>(clip?.duration || 15);
  const [trimStart, setTrimStart] = useState<number>(clip?.trimStart || 0);
  const [trimEnd, setTrimEnd] = useState<number>(clip?.trimEnd || clip?.duration || 15);
  const [currentTime, setCurrentTime] = useState<number>(clip?.trimStart || 0);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (clip) {
      const dur = clip.duration && clip.duration > 0 ? clip.duration : 15;
      setDuration(dur);
      setTrimStart(clip.trimStart || 0);
      setTrimEnd(clip.trimEnd && clip.trimEnd > 0 ? clip.trimEnd : dur);
      setCurrentTime(clip.trimStart || 0);
      setIsPlaying(false);
    }
  }, [clip]);

  const handleLoadedMetadata = () => {
    if (videoRef.current && videoRef.current.duration) {
      const dur = videoRef.current.duration;
      setDuration(dur);
      if (!clip?.trimEnd || clip.trimEnd > dur) {
        setTrimEnd(dur);
      }
    }
  };

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
    } else {
      if (videoRef.current.currentTime < trimStart || videoRef.current.currentTime >= trimEnd) {
        videoRef.current.currentTime = trimStart;
      }
      videoRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
    }
  };

  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    const curr = videoRef.current.currentTime;
    setCurrentTime(curr);
    if (curr >= trimEnd) {
      videoRef.current.currentTime = trimStart;
      if (!isPlaying) {
        videoRef.current.pause();
      }
    }
  };

  const handleApplyPreset = (preset: 'full' | 'trim-intro' | 'trim-outro' | 'short-loop') => {
    if (preset === 'full') {
      setTrimStart(0);
      setTrimEnd(duration);
      if (videoRef.current) videoRef.current.currentTime = 0;
    } else if (preset === 'trim-intro') {
      const newStart = Math.min(1.0, Math.max(0, duration - 1));
      setTrimStart(newStart);
      if (videoRef.current) videoRef.current.currentTime = newStart;
    } else if (preset === 'trim-outro') {
      const newEnd = Math.max(1.0, duration - 1.0);
      setTrimEnd(newEnd);
    } else if (preset === 'short-loop') {
      setTrimStart(0);
      setTrimEnd(Math.min(10, duration));
      if (videoRef.current) videoRef.current.currentTime = 0;
    }
  };

  const handleSave = async () => {
    if (!clip) return;
    setIsSaving(true);
    try {
      await onSaveTrim(clip, trimStart, trimEnd);
      onClose();
    } catch {
      // Error toast already handled by parent; keep modal open so user can retry or cancel
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    setTrimStart(0);
    setTrimEnd(duration);
    if (videoRef.current) videoRef.current.currentTime = 0;
  };

  const resolvedVideoSrc = clip ? (getClipVideoUrl ? getClipVideoUrl(clip) : clip.videoUrl) : '';

  return (
    <AnimatePresence>
      {isOpen && clip && (
        <div 
          className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-2 sm:p-4 pb-16 lg:pb-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={language === 'ka' ? 'ვიდეოს მოჭრა და მორგება' : 'Video Trim & Loop Controls'}
        >
          <div className="absolute inset-0" onClick={onClose} />
          
          <motion.div
            ref={modalRef}
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="relative w-full max-w-lg bg-zinc-950 border border-white/[0.12] rounded-3xl overflow-hidden shadow-2xl flex flex-col z-10 max-h-[90dvh] sm:max-h-[88vh] my-auto"
          >
            {/* Modal Header */}
            <div className="p-3.5 sm:p-4 border-b border-white/[0.1] flex items-center justify-between bg-zinc-950 shrink-0">
              <div className="flex items-center gap-2.5">
                <Scissors className="text-proton-accent shrink-0" size={18} />
                <div>
                  <h3 className="font-bold text-xs sm:text-sm text-white">
                    {language === 'ka' ? 'ვიდეოს მოჭრა და მორგება' : 'Video Trim & Loop Controls'}
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    {language === 'ka' ? 'დააყენეთ საწყისი/საბოლოო წამები გლუვი ჩვენებისთვის' : 'Set precise start & end boundaries for seamless loop playback'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-white/[0.06] border border-white/[0.1] text-zinc-300 hover:text-white hover:bg-white/[0.12] transition-colors cursor-pointer"
                aria-label={language === 'ka' ? 'დახურვა' : 'Close trim modal'}
              >
                <X size={16} />
              </button>
            </div>

            {/* Scrollable Contents */}
            <div className="p-4 sm:p-5 overflow-y-auto flex-1 max-h-[62vh] sm:max-h-[70vh] space-y-4 sm:space-y-5 custom-scrollbar">
              {/* Interactive Video Preview Player */}
              <div className="relative aspect-[16/9] sm:aspect-video rounded-xl overflow-hidden bg-black border border-white/[0.1] flex items-center justify-center shadow-lg">
                <video
                  ref={videoRef}
                  src={resolvedVideoSrc}
                  playsInline
                  muted
                  onLoadedMetadata={handleLoadedMetadata}
                  onTimeUpdate={handleTimeUpdate}
                  onEnded={() => setIsPlaying(false)}
                  className="w-full h-full object-contain"
                />
                <button
                  type="button"
                  onClick={togglePlay}
                  className="absolute inset-0 m-auto w-12 h-12 min-w-[44px] min-h-[44px] rounded-full bg-black/65 backdrop-blur-md border border-white/20 text-white flex items-center justify-center hover:scale-105 transition-transform cursor-pointer shadow-lg z-10"
                  aria-label={isPlaying ? (language === 'ka' ? 'პაუზა' : 'Pause video') : (language === 'ka' ? 'დაკვრა' : 'Play video')}
                >
                  {isPlaying ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
                </button>
                <div className="absolute top-2 left-2 px-2.5 py-1 rounded-full bg-black/75 backdrop-blur-md text-[10px] font-mono font-semibold text-zinc-200 border border-white/[0.1]">
                  {currentTime.toFixed(1)}s / {duration.toFixed(1)}s
                </div>
                <div className="absolute top-2 right-2 px-2.5 py-1 rounded-full bg-zinc-900/90 text-[10px] font-semibold tracking-wide text-proton-accent border border-proton-accent/35">
                  Loop: {(trimEnd - trimStart).toFixed(1)}s
                </div>
              </div>

              {/* Sliders & Precision Controls */}
              <div className="space-y-4 bg-white/[0.04] border border-white/[0.08] p-4 rounded-xl">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Sliders size={14} className="text-proton-accent" />
                    {language === 'ka' ? 'მონაკვეთის პარამეტრები' : 'Boundary Markers'}
                  </span>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="min-h-[36px] px-2 text-[11px] text-zinc-400 hover:text-white flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <RotateCcw size={11} />
                    <span>{language === 'ka' ? 'საწყისი' : 'Reset'}</span>
                  </button>
                </div>

                {/* Trim Start Slider */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-zinc-400">{language === 'ka' ? 'საწყისი მარკერი (Start):' : 'Start Trim:'}</span>
                    <span className="font-mono text-proton-accent font-semibold">{trimStart.toFixed(1)}s</span>
                  </div>
                  <input
                    type="range"
                    aria-label={language === 'ka' ? 'საწყისი დრო' : 'Start trim time'}
                    min={0}
                    max={Math.max(0, trimEnd - 0.5)}
                    step={0.1}
                    value={trimStart}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setTrimStart(val);
                      if (videoRef.current) {
                        videoRef.current.currentTime = val;
                      }
                    }}
                    className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-proton-accent"
                  />
                </div>

                {/* Trim End Slider */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-zinc-400">{language === 'ka' ? 'საბოლოო მარკერი (End):' : 'End Trim:'}</span>
                    <span className="font-mono text-emerald-400 font-semibold">{trimEnd.toFixed(1)}s</span>
                  </div>
                  <input
                    type="range"
                    aria-label={language === 'ka' ? 'საბოლოო დრო' : 'End trim time'}
                    min={Math.min(duration, trimStart + 0.5)}
                    max={duration}
                    step={0.1}
                    value={trimEnd}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setTrimEnd(val);
                      if (videoRef.current) {
                        videoRef.current.currentTime = Math.max(trimStart, val - 0.5);
                      }
                    }}
                    className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-400"
                  />
                </div>

                {/* Quick Presets */}
                <div className="pt-2 border-t border-white/[0.06]">
                  <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider block mb-2">
                    {language === 'ka' ? 'სწრაფი შაბლონები:' : 'Quick Presets:'}
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => handleApplyPreset('full')}
                      className="min-h-[40px] sm:min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[11px] font-semibold text-white transition-colors text-center cursor-pointer"
                    >
                      {language === 'ka' ? 'მთლიანი ვიდეო' : 'Full Duration'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyPreset('trim-intro')}
                      className="min-h-[40px] sm:min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[11px] font-semibold text-proton-accent transition-colors text-center cursor-pointer"
                    >
                      {language === 'ka' ? 'საწყისი -1s' : 'Trim Intro 1s'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyPreset('trim-outro')}
                      className="min-h-[40px] sm:min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[11px] font-semibold text-emerald-300 transition-colors text-center cursor-pointer"
                    >
                      {language === 'ka' ? 'ბოლო -1s' : 'Trim Outro 1s'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyPreset('short-loop')}
                      className="min-h-[40px] sm:min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[11px] font-semibold text-amber-300 transition-colors text-center cursor-pointer"
                    >
                      {language === 'ka' ? '10s ციკლი' : '10s Loop'}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Action Footer */}
            <div className="p-3.5 sm:p-4 border-t border-white/[0.1] bg-zinc-950/95 backdrop-blur-md flex items-center justify-between gap-3 shrink-0 sticky bottom-0 z-20 pb-safe">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-zinc-300 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                {language === 'ka' ? 'გაუქმება' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSave}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-xs font-semibold transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Check size={14} />
                <span>{isSaving ? (language === 'ka' ? 'ინახება...' : 'Saving...') : (language === 'ka' ? 'შენახვა' : 'Apply & Save Trim')}</span>
              </button>
            </div>

          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
