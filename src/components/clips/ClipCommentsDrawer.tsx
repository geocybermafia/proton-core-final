import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MessageSquare, X, Send, User as UserIcon, Sparkles, Trash2 } from 'lucide-react';
import { Clip, ClipComment } from '../../types';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { cn } from '../../lib/utils';

export interface ClipCommentsDrawerProps {
  isOpen: boolean;
  activeClip: Clip | null;
  comments: ClipComment[];
  commentText: string;
  isSubmittingComment: boolean;
  deletingCommentId?: string | null;
  currentUser: any | null;
  language: 'en' | 'ka';
  onClose: () => void;
  onChangeCommentText: (text: string) => void;
  onSubmitComment: (e: React.FormEvent) => void;
  onDeleteComment?: (comment: ClipComment) => void;
}

const formatCommentDate = (dateVal: any): string => {
  if (!dateVal) return '';
  if (typeof dateVal?.toDate === 'function') {
    return dateVal.toDate().toLocaleDateString();
  }
  if (typeof dateVal === 'object' && typeof dateVal?.seconds === 'number') {
    return new Date(dateVal.seconds * 1000).toLocaleDateString();
  }
  const parsed = new Date(dateVal);
  return isNaN(parsed.getTime()) ? '' : parsed.toLocaleDateString();
};

export function ClipCommentsDrawer({
  isOpen,
  activeClip,
  comments,
  commentText,
  isSubmittingComment,
  deletingCommentId = null,
  currentUser,
  language,
  onClose,
  onChangeCommentText,
  onSubmitComment,
  onDeleteComment,
}: ClipCommentsDrawerProps) {
  const drawerRef = useFocusTrap<HTMLDivElement>({
    isOpen: isOpen && !!activeClip,
    onClose,
  });

  const [keyboardInset, setKeyboardInset] = useState(0);
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const commentsEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    const handleViewportChange = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      // On desktop / tablet (viewport width >= 640px), modal is centered, so no keyboard inset shift needed
      if (window.innerWidth >= 640) {
        setKeyboardInset(0);
        return;
      }
      const bottomOffset = Math.max(0, window.innerHeight - (vv.height + vv.offsetTop));
      setKeyboardInset(bottomOffset);
    };

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', handleViewportChange);
      vv.addEventListener('scroll', handleViewportChange);
      handleViewportChange();
    }

    return () => {
      if (vv) {
        vv.removeEventListener('resize', handleViewportChange);
        vv.removeEventListener('scroll', handleViewportChange);
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && comments.length > 0) {
      commentsEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [isOpen, comments.length]);

  const handleInputFocus = () => {
    setTimeout(() => {
      inputRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 150);
  };

  return (
    <AnimatePresence>
      {isOpen && activeClip && (
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25, ease: "easeInOut" }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm"
          style={keyboardInset > 0 ? {
            bottom: `${keyboardInset}px`,
            height: `calc(100% - ${keyboardInset}px)`
          } : undefined}
          role="dialog"
          aria-modal="true"
          aria-label={language === 'ka' ? 'კომენტარები' : 'Comments'}
        >
          {/* Backdrop click interceptor */}
          <div
            onClick={onClose}
            className="absolute inset-0"
          />

          <motion.div
            ref={drawerRef}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 200 }}
            className="relative w-full max-w-lg bg-zinc-950 border-t sm:border border-white/[0.12] rounded-t-3xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col max-h-[75vh] sm:max-h-[80vh] z-10"
            style={keyboardInset > 0 ? {
              maxHeight: `calc(100dvh - ${keyboardInset}px - 1rem)`
            } : undefined}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.1]">
              <div className="flex items-center gap-2">
                <MessageSquare className="text-proton-accent" size={18} />
                <h3 className="font-bold text-white text-sm">
                  {language === 'ka' ? 'კომენტარები' : 'Comments'}
                  <span className="text-xs font-mono text-proton-accent ml-1.5 font-semibold">
                    ({comments.length})
                  </span>
                </h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={language === 'ka' ? 'დახურვა' : 'Close comments'}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-white/[0.08] text-zinc-400 hover:text-white transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Comments List */}
            <div className="flex-1 overflow-y-auto space-y-3.5 my-4 pr-1 custom-scrollbar">
              {comments.length === 0 ? (
                <motion.div 
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25 }}
                  className="py-10 px-4 text-center flex flex-col items-center justify-center space-y-3 my-auto"
                >
                  <div className="w-12 h-12 rounded-2xl bg-proton-accent/15 border border-proton-accent/30 flex items-center justify-center text-proton-accent">
                    <MessageSquare size={22} className="opacity-90" />
                  </div>
                  <div className="space-y-1 max-w-xs">
                    <h4 className="text-xs font-bold text-white tracking-wide">
                      {language === 'ka' ? 'კომენტარები ჯერ არ არის' : 'No comments yet'}
                    </h4>
                    <p className="text-xs text-zinc-400 leading-relaxed font-sans">
                      {language === 'ka' 
                        ? 'იყავით პირველი, ვინც საკუთარ აზრს გაუზიარებს ავტორსა და საზოგადოებას.' 
                        : 'Be the first to share your thoughts with the creator and community.'}
                    </p>
                  </div>
                  <div className="pt-1">
                    <span className="text-[10px] font-mono font-semibold text-zinc-300 bg-white/[0.05] px-3 py-1 rounded-full border border-white/[0.1] inline-flex items-center gap-1.5">
                      <Sparkles size={10} className="text-proton-accent" />
                      {language === 'ka' ? 'დაწერეთ პირველი კომენტარი' : 'Write the first comment'}
                    </span>
                  </div>
                </motion.div>
              ) : (
                <>
                  {comments.map((comment) => {
                    const canDelete = Boolean(
                      onDeleteComment &&
                      currentUser?.uid &&
                      (comment.userId === currentUser.uid || activeClip.creatorId === currentUser.uid)
                    );
                    const isDeleting = deletingCommentId === comment.id;
                    return (
                      <div key={comment.id} className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-zinc-900 border border-white/[0.1] overflow-hidden shrink-0 aspect-square flex items-center justify-center text-xs font-semibold text-zinc-300">
                          {comment.userAvatar && !failedAvatars[comment.id] ? (
                            <img 
                              referrerPolicy="no-referrer" 
                              src={comment.userAvatar} 
                              alt={comment.userName} 
                              onError={() => setFailedAvatars(prev => ({ ...prev, [comment.id]: true }))}
                              className="w-full h-full object-cover aspect-square" 
                              loading="lazy" 
                            />
                          ) : (
                            <UserIcon size={14} />
                          )}
                        </div>
                        <div className="flex-1 min-w-0 bg-white/[0.04] rounded-2xl p-3 border border-white/[0.06] space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-white truncate">
                              @{comment.userName}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[10px] text-zinc-400 font-mono">
                                {formatCommentDate(comment.createdAt)}
                              </span>
                              {canDelete && (
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => onDeleteComment?.(comment)}
                                  aria-label={language === 'ka' ? 'კომენტარის წაშლა' : 'Delete comment'}
                                  title={language === 'ka' ? 'კომენტარის წაშლა' : 'Delete comment'}
                                  className="p-1 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-40 cursor-pointer"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-xs text-zinc-300 leading-relaxed break-words font-sans">
                            {comment.text}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={commentsEndRef} />
                </>
              )}
            </div>

            {/* Input Form */}
            <form 
              onSubmit={onSubmitComment} 
              className={cn(
                "pt-2 border-t border-white/[0.1] flex items-center gap-2",
                keyboardInset > 0 ? "pb-2 sm:pb-0" : "pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:pb-0"
              )}
            >
              <input
                ref={inputRef}
                type="text"
                onFocus={handleInputFocus}
                value={commentText}
                onChange={(e) => onChangeCommentText(e.target.value)}
                placeholder={language === 'ka' ? 'დაწერე კომენტარი...' : 'Add a comment...'}
                aria-label={language === 'ka' ? 'კომენტარის ტექსტი' : 'Comment text'}
                className="flex-1 min-h-[44px] bg-white/[0.05] border border-white/[0.1] focus:border-proton-accent/60 outline-none rounded-xl py-2.5 px-3.5 text-xs text-white placeholder:text-zinc-500 transition-colors font-sans"
              />
              <button
                type="submit"
                disabled={isSubmittingComment || !commentText.trim()}
                aria-label={language === 'ka' ? 'კომენტარის გაგზავნა' : 'Send comment'}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-proton-accent hover:bg-proton-accent-hover disabled:opacity-40 disabled:pointer-events-none text-proton-on-accent transition-colors cursor-pointer flex-shrink-0"
              >
                <Send size={15} />
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
