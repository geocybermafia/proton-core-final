import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Briefcase,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FolderPlus,
  Globe,
  Image as ImageIcon,
  Loader2,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Send,
  Shield,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  PortfolioItem,
  ProfessionKey,
  PublicProfile,
  PublicProfileContactKey,
  PublicProfileThemePreset,
} from '../../types';
import {
  AVAILABILITY_LABELS,
  MAX_PORTFOLIO_ITEMS,
  MAX_PUBLIC_SKILLS,
  PROFESSION_KEYS,
  PROFESSION_LABELS,
  PUBLIC_CONTACT_CHANNEL_META,
  PUBLIC_PROFILE_AVAILABILITIES,
  PUBLIC_PROFILE_THEMES,
  PublicHandleValidationError,
  PublicProfileDraftErrors,
  PublicProfileWriteInput,
  THEME_PRESET_LABELS,
  addSkillToList,
  buildPublicProfileWritePayload,
  createEmptyPublicProfileDraft,
  evaluatePublicProfileCompleteness,
  getHandleValidationMessage,
  normalizePublicHandle,
  profileToPublicProfileDraft,
  reorderPortfolioItems,
  sanitizePortfolioItems,
  sanitizePublicExternalUrl,
  sanitizePublicProfileContacts,
  updateSkillInList,
  validatePublicHandle,
  validatePublicProfileDraft,
} from '../../lib/publicProfile';
import {
  checkHandleAvailability,
  deleteMyPublicProfile,
  getMyPublicProfile,
  saveMyPublicProfile,
} from '../../services/publicProfileService';
import { uploadAvatarImage } from '../../lib/storageUtils';
import { getClientCanonicalBaseUrl } from '../../lib/seo';
import { cn } from '../../lib/utils';
import { PublicProfileView } from './PublicProfileView';

export interface PublicProfileEditorProps {
  /** Strictly the authenticated Firebase Auth user UID (`user.uid`). */
  uid: string;
  language: 'ka' | 'en';
  /** Optional display name suggestion for first-time empty draft only. Never passes private email/phone. */
  defaultDisplayName?: string;
  /** Optional existing http(s) account avatar URL offered only via explicit user click. */
  accountAvatarUrl?: string;
  onDirtyChange?: (isDirty: boolean) => void;
  onOpenPublicRoute?: (handle: string) => void;
  onOpenMarket?: () => void;
}

type HandleCheckState =
  | { status: 'idle' }
  | { status: 'checking'; handle: string }
  | { status: 'available'; handle: string; reason?: 'owned_by_self' }
  | { status: 'unavailable'; handle: string; reason: PublicHandleValidationError | 'taken' }
  | { status: 'permission_blocked'; handle: string }
  | { status: 'error'; handle: string };

type EditorBanner = {
  type: 'success' | 'error' | 'info';
  message: string;
} | null;

const THEME_SWATCH_STYLES: Record<PublicProfileThemePreset, string> = {
  minimal: 'from-proton-accent/25 via-proton-card to-proton-bg',
  editorial: 'from-proton-secondary/30 via-proton-card to-proton-bg',
  'dark-studio': 'from-zinc-700/80 via-proton-card to-proton-bg',
  emerald: 'from-emerald-500/30 via-proton-card to-proton-bg',
};

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

function getContactChannelIcon(key: PublicProfileContactKey) {
  switch (key) {
    case 'email':
      return Mail;
    case 'phone':
      return Phone;
    case 'whatsapp':
      return MessageCircle;
    case 'telegram':
      return Send;
    default:
      return Globe;
  }
}

function serializeDraftForDirtyCheck(draft: PublicProfileWriteInput): string {
  return JSON.stringify({
    handle: normalizePublicHandle(draft.handle),
    displayName: draft.displayName,
    headline: draft.headline,
    professionKey: draft.professionKey,
    bioKa: draft.bioKa || '',
    bioEn: draft.bioEn || '',
    location: draft.location,
    avatarUrl: draft.avatarUrl,
    coverUrl: draft.coverUrl,
    skills: draft.skills,
    portfolioItems: draft.portfolioItems,
    contacts: draft.contacts,
    enabledContacts: draft.enabledContacts || {},
    availability: draft.availability,
    themePreset: draft.themePreset,
    showListings: draft.showListings,
    showReviews: draft.showReviews,
  });
}

function createPortfolioItemId(): string {
  return `pf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export const PublicProfileEditor: React.FC<PublicProfileEditorProps> = ({
  uid,
  language,
  defaultDisplayName = '',
  accountAvatarUrl,
  onDirtyChange,
  onOpenPublicRoute,
  onOpenMarket,
}) => {
  const isKa = language === 'ka';

  const [loading, setLoading] = useState(true);
  const [recheckingAccess, setRecheckingAccess] = useState(false);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedProfile, setSavedProfile] = useState<PublicProfile | null>(null);
  const [draft, setDraft] = useState<PublicProfileWriteInput>(() =>
    createEmptyPublicProfileDraft(defaultDisplayName)
  );
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() =>
    serializeDraftForDirtyCheck(createEmptyPublicProfileDraft(defaultDisplayName))
  );

  const [errors, setErrors] = useState<PublicProfileDraftErrors>({});
  const [banner, setBanner] = useState<EditorBanner>(null);
  const [savingAction, setSavingAction] = useState<'draft' | 'publish' | 'unpublish' | 'delete' | null>(null);
  const [confirmUnpublishOpen, setConfirmUnpublishOpen] = useState(false);
  const [confirmIncompletePublishOpen, setConfirmIncompletePublishOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Refs to prevent data loss on language/account-name changes and rapid double-submits
  const isKaRef = useRef(isKa);
  const defaultDisplayNameRef = useRef(defaultDisplayName);
  const isSavingRef = useRef(false);
  const editorTopRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    isKaRef.current = isKa;
  }, [isKa]);
  useEffect(() => {
    defaultDisplayNameRef.current = defaultDisplayName;
  }, [defaultDisplayName]);

  // Handle availability state
  const [handleCheck, setHandleCheck] = useState<HandleCheckState>({ status: 'idle' });
  const handleCheckNonceRef = useRef(0);

  // Bilingual bio active tab (switching never overwrites the other language)
  const [bioLangTab, setBioLangTab] = useState<'ka' | 'en'>(language);

  // Avatar upload state
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarUploadNotice, setAvatarUploadNotice] = useState<string | null>(null);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  // Skills local editor state
  const [newSkillText, setNewSkillText] = useState('');
  const [skillFeedback, setSkillFeedback] = useState<string | null>(null);
  const [editingSkillIdx, setEditingSkillIdx] = useState<number | null>(null);
  const [editingSkillValue, setEditingSkillValue] = useState('');

  // Portfolio expanded editor state
  const [expandedPortfolioId, setExpandedPortfolioId] = useState<string | null>(null);

  // Copy link feedback
  const [copiedLink, setCopiedLink] = useState(false);

  // Live preview modal state
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewLang, setPreviewLang] = useState<'ka' | 'en'>(language);

  const safeAccountAvatar = useMemo(
    () => sanitizePublicExternalUrl(accountAvatarUrl, 2000),
    [accountAvatarUrl]
  );

  const isDirty = useMemo(
    () => serializeDraftForDirtyCheck(draft) !== savedSnapshot,
    [draft, savedSnapshot]
  );

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // Warn browser tab close/refresh when unsaved changes exist
  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  // Close preview modal on Escape (unless a nested portfolio lightbox is open)
  useEffect(() => {
    if (!isPreviewOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[data-portfolio-lightbox="true"]')) {
          return;
        }
        setIsPreviewOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPreviewOpen]);

  const loadOwnerProfile = useCallback(
    async (options?: { preserveLocalEdits?: boolean }) => {
      if (!uid) return;
      const preserveLocalEdits = Boolean(options?.preserveLocalEdits);
      const kaNow = isKaRef.current;
      const fallbackName = defaultDisplayNameRef.current;
      if (preserveLocalEdits) {
        setRecheckingAccess(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const existing = await getMyPublicProfile(uid);
        setPermissionBlocked(false);
        if (existing) {
          const hydrated = profileToPublicProfileDraft(existing);
          setSavedProfile(existing);
          setDraft(hydrated);
          setSavedSnapshot(serializeDraftForDirtyCheck(hydrated));
          setHandleCheck({
            status: 'available',
            handle: existing.handle,
            reason: 'owned_by_self',
          });
        } else {
          setSavedProfile(null);
          if (!preserveLocalEdits) {
            const empty = createEmptyPublicProfileDraft(fallbackName);
            setDraft(empty);
            setSavedSnapshot(serializeDraftForDirtyCheck(empty));
            setHandleCheck({ status: 'idle' });
          } else {
            setBanner({
              type: 'success',
              message: kaNow
                ? 'სერვერთან წვდომა აღდგენილია. თქვენი ლოკალური ცვლილებები შენარჩუნებულია — ახლა შეგიძლიათ შენახვა.'
                : 'Cloud storage access is now available. Your local edits were preserved — you can save now.',
            });
          }
        }
      } catch (err: any) {
        const code = typeof err?.code === 'string' ? err.code : '';
        if (code === 'permission-denied') {
          setPermissionBlocked(true);
          setSavedProfile(null);
          if (!preserveLocalEdits) {
            const empty = createEmptyPublicProfileDraft(fallbackName);
            setDraft(empty);
            setSavedSnapshot(serializeDraftForDirtyCheck(empty));
            setHandleCheck({ status: 'idle' });
          }
        } else {
          console.error('[PublicProfileEditor] Unexpected error loading profile:', err);
          if (preserveLocalEdits) {
            setBanner({
              type: 'error',
              message: kaNow
                ? 'წვდომის შემოწმება ვერ მოხერხდა. შეამოწმეთ ინტერნეტ-კავშირი და სცადეთ თავიდან.'
                : 'Could not verify storage access. Check your connection and try again.',
            });
          } else {
            setLoadError(
              kaNow
                ? 'პროფესიული პროფილის ჩატვირთვა ვერ მოხერხდა. სცადეთ თავიდან.'
                : 'Could not load your professional profile. Please try again.'
            );
          }
        }
      } finally {
        setLoading(false);
        setRecheckingAccess(false);
      }
    },
    [uid]
  );

  useEffect(() => {
    loadOwnerProfile();
  }, [loadOwnerProfile]);

  // Debounced live username availability check
  useEffect(() => {
    if (loading) return;
    const normalized = normalizePublicHandle(draft.handle);
    if (!normalized) {
      setHandleCheck({ status: 'idle' });
      return;
    }

    const validation = validatePublicHandle(normalized);
    if (!validation.valid) {
      setHandleCheck({
        status: 'unavailable',
        handle: normalized,
        reason: validation.error || 'invalid_chars',
      });
      return;
    }

    if (savedProfile && savedProfile.handle === validation.normalized) {
      setHandleCheck({
        status: 'available',
        handle: validation.normalized,
        reason: 'owned_by_self',
      });
      return;
    }

    // Avoid firing doomed Firestore reads when rules are already known to deny access.
    if (permissionBlocked) {
      setHandleCheck({ status: 'permission_blocked', handle: validation.normalized });
      return;
    }

    const nonce = ++handleCheckNonceRef.current;
    setHandleCheck({ status: 'checking', handle: validation.normalized });

    const timer = window.setTimeout(async () => {
      try {
        const result = await checkHandleAvailability(validation.normalized, uid);
        if (handleCheckNonceRef.current !== nonce) return;
        if (result.available) {
          setHandleCheck({
            status: 'available',
            handle: result.normalized,
            reason: result.reason === 'owned_by_self' ? 'owned_by_self' : undefined,
          });
        } else {
          setHandleCheck({
            status: 'unavailable',
            handle: result.normalized,
            reason: (result.reason as PublicHandleValidationError | 'taken') || 'taken',
          });
        }
      } catch (err: any) {
        if (handleCheckNonceRef.current !== nonce) return;
        const code = typeof err?.code === 'string' ? err.code : '';
        if (code === 'permission-denied') {
          setPermissionBlocked(true);
          setHandleCheck({ status: 'permission_blocked', handle: validation.normalized });
        } else {
          console.warn('[PublicProfileEditor] Handle availability check failed:', err);
          setHandleCheck({ status: 'error', handle: validation.normalized });
        }
      }
    }, 400);

    return () => window.clearTimeout(timer);
  }, [draft.handle, savedProfile, uid, loading, permissionBlocked]);

  const updateField = <K extends keyof PublicProfileWriteInput>(
    key: K,
    value: PublicProfileWriteInput[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setBanner(null);
    if (key in errors) {
      setErrors((prev) => {
        const next = { ...prev };
        delete (next as any)[key];
        return next;
      });
    }
  };

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setAvatarUploadNotice(null);
    if (!file.type.startsWith('image/')) {
      setAvatarUploadNotice(
        isKa
          ? 'აირჩიეთ სურათის ფაილი (PNG, JPG, WebP).'
          : 'Please select an image file (PNG, JPG, WebP).'
      );
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setAvatarUploadNotice(
        isKa
          ? 'ავატარის მაქსიმალური ზომაა 5 MB.'
          : 'Avatar image must be 5 MB or smaller.'
      );
      return;
    }

    setUploadingAvatar(true);
    try {
      const downloadUrl = await uploadAvatarImage(uid, file);
      const safe = sanitizePublicExternalUrl(downloadUrl, 2000);
      if (safe) {
        updateField('avatarUrl', safe);
        setAvatarUploadNotice(
          isKa
            ? 'სურათი აიტვირთა. ცვლილების შესანახად დააჭირეთ შენახვას.'
            : 'Image uploaded. Save your profile to keep this change.'
        );
      } else {
        setAvatarUploadNotice(
          isKa
            ? 'ატვირთული მისამართი არავალიდურია. ჩასვით https:// ბმული.'
            : 'Uploaded URL was invalid. Please paste an https:// image URL.'
        );
      }
    } catch {
      setAvatarUploadNotice(
        isKa
          ? 'პირდაპირი ატვირთვა ამ გარემოში ხელმიუწვდომელია. ჩასვით https:// სურათის ბმული.'
          : 'Direct image upload is unavailable in this environment. Paste an https:// image URL instead.'
      );
    } finally {
      setUploadingAvatar(false);
    }
  };

  // Skills handlers
  const handleAddSkill = () => {
    setSkillFeedback(null);
    const result = addSkillToList(draft.skills, newSkillText);
    if (!result.ok) {
      if (result.reason === 'empty') {
        setSkillFeedback(isKa ? 'შეიყვანეთ უნარის დასახელება.' : 'Enter a skill name.');
      } else if (result.reason === 'duplicate') {
        setSkillFeedback(isKa ? 'ეს უნარი უკვე დამატებულია.' : 'This skill is already added.');
      } else {
        setSkillFeedback(
          isKa
            ? `მაქსიმუმ ${MAX_PUBLIC_SKILLS} უნარის დამატებაა შესაძლებელი.`
            : `You can add up to ${MAX_PUBLIC_SKILLS} skills.`
        );
      }
      return;
    }
    updateField('skills', result.skills);
    setNewSkillText('');
  };

  const handleSaveSkillEdit = (index: number) => {
    setSkillFeedback(null);
    const result = updateSkillInList(draft.skills, index, editingSkillValue);
    if (!result.ok) {
      if (result.reason === 'empty') {
        setSkillFeedback(isKa ? 'უნარი ცარიელი ვერ იქნება.' : 'Skill cannot be empty.');
      } else if (result.reason === 'duplicate') {
        setSkillFeedback(isKa ? 'ეს უნარი უკვე არსებობს.' : 'This skill already exists.');
      }
      return;
    }
    updateField('skills', result.skills);
    setEditingSkillIdx(null);
    setEditingSkillValue('');
  };

  const handleRemoveSkill = (index: number) => {
    setSkillFeedback(null);
    updateField(
      'skills',
      draft.skills.filter((_, i) => i !== index)
    );
    if (editingSkillIdx === index) {
      setEditingSkillIdx(null);
      setEditingSkillValue('');
    }
  };

  // Portfolio handlers
  const handleAddPortfolioItem = () => {
    if (draft.portfolioItems.length >= MAX_PORTFOLIO_ITEMS) return;
    const newItem: PortfolioItem = {
      id: createPortfolioItemId(),
      title: '',
      category: '',
      description: '',
      imageUrl: '',
      externalUrl: '',
    };
    updateField('portfolioItems', [...draft.portfolioItems, newItem]);
    setExpandedPortfolioId(newItem.id);
  };

  const handleUpdatePortfolioItem = (
    id: string,
    patch: Partial<Omit<PortfolioItem, 'id'>>
  ) => {
    setDraft((prev) => ({
      ...prev,
      portfolioItems: prev.portfolioItems.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }));
    setBanner(null);
    if (errors.portfolioItemErrors?.[id]) {
      setErrors((prev) => {
        if (!prev.portfolioItemErrors) return prev;
        const nextItemErrors = { ...prev.portfolioItemErrors };
        delete nextItemErrors[id];
        const hasMore = Object.keys(nextItemErrors).length > 0;
        return {
          ...prev,
          portfolioItemErrors: hasMore ? nextItemErrors : undefined,
          portfolioItems: hasMore ? prev.portfolioItems : undefined,
        };
      });
    }
  };

  const handleRemovePortfolioItem = (id: string) => {
    updateField(
      'portfolioItems',
      draft.portfolioItems.filter((item) => item.id !== id)
    );
    if (expandedPortfolioId === id) {
      setExpandedPortfolioId(null);
    }
  };

  const handleMovePortfolioItem = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= draft.portfolioItems.length) return;
    updateField('portfolioItems', reorderPortfolioItems(draft.portfolioItems, index, target));
  };

  // Contact handlers
  const handleContactValueChange = (key: PublicProfileContactKey, value: string) => {
    setDraft((prev) => ({
      ...prev,
      contacts: {
        ...prev.contacts,
        [key]: value,
      },
    }));
    setBanner(null);
    if (errors.contacts?.[key]) {
      setErrors((prev) => {
        if (!prev.contacts) return prev;
        const nextContacts = { ...prev.contacts };
        delete nextContacts[key];
        return {
          ...prev,
          contacts: Object.keys(nextContacts).length > 0 ? nextContacts : undefined,
        };
      });
    }
  };

  const handleToggleContact = (key: PublicProfileContactKey) => {
    setDraft((prev) => {
      const currentEnabled = Boolean(prev.enabledContacts?.[key]);
      return {
        ...prev,
        enabledContacts: {
          ...prev.enabledContacts,
          [key]: !currentEnabled,
        },
      };
    });
    setBanner(null);
    if (errors.contacts?.[key]) {
      setErrors((prev) => {
        if (!prev.contacts) return prev;
        const nextContacts = { ...prev.contacts };
        delete nextContacts[key];
        return {
          ...prev,
          contacts: Object.keys(nextContacts).length > 0 ? nextContacts : undefined,
        };
      });
    }
  };

  // Save / Publish / Unpublish handler (synchronous ref guard prevents rapid double-submits)
  const persistProfile = async (
    targetPublished: boolean,
    action: 'draft' | 'publish' | 'unpublish'
  ) => {
    if (permissionBlocked || isSavingRef.current) {
      return;
    }
    setBanner(null);
    setConfirmUnpublishOpen(false);
    setConfirmIncompletePublishOpen(false);
    setConfirmDeleteOpen(false);

    const validationResult = validatePublicProfileDraft(draft);
    if (!validationResult.valid) {
      setErrors(validationResult.errors);
      setBanner({
        type: 'error',
        message: isKa
          ? 'შენახვამდე გაასწორეთ მონიშნული ველები.'
          : 'Please fix the highlighted fields before saving.',
      });
      return;
    }

    const normalizedHandle = normalizePublicHandle(draft.handle);
    if (
      handleCheck.status === 'unavailable' &&
      handleCheck.handle === normalizedHandle &&
      handleCheck.reason === 'taken'
    ) {
      setBanner({
        type: 'error',
        message: getHandleValidationMessage('taken', language),
      });
      return;
    }

    isSavingRef.current = true;
    setSavingAction(action);
    setErrors({});

    try {
      const payload = buildPublicProfileWritePayload(draft, { isPublished: targetPublished });
      const saved = await saveMyPublicProfile(uid, payload);
      const hydrated = profileToPublicProfileDraft(saved);

      setSavedProfile(saved);
      setDraft(hydrated);
      setSavedSnapshot(serializeDraftForDirtyCheck(hydrated));
      setHandleCheck({
        status: 'available',
        handle: saved.handle,
        reason: 'owned_by_self',
      });

      if (action === 'publish') {
        setBanner({
          type: 'success',
          message: isKa
            ? `პროფილი გამოქვეყნდა: /u/${saved.handle}`
            : `Profile published at /u/${saved.handle}`,
        });
      } else if (action === 'unpublish') {
        setBanner({
          type: 'info',
          message: isKa
            ? 'პროფილი დაიმალა (მონახაზი). სტუმრები მას ვეღარ ნახავენ.'
            : 'Profile unpublished (Draft). Guests can no longer view it.',
        });
      } else {
        setBanner({
          type: 'success',
          message: isKa
            ? 'ცვლილებები შენახულია.'
            : 'Changes saved.',
        });
      }
    } catch (err: any) {
      const code = typeof err?.code === 'string' ? err.code : '';
      if (code === 'already-exists') {
        setHandleCheck({
          status: 'unavailable',
          handle: normalizedHandle,
          reason: 'taken',
        });
        setBanner({
          type: 'error',
          message: getHandleValidationMessage('taken', language),
        });
      } else if (code === 'permission-denied') {
        setPermissionBlocked(true);
        setBanner({
          type: 'error',
          message: isKa
            ? 'ცვლილებები ბაზაში არ შენახულა: სერვერმა წვდომა შეზღუდა. თქვენი შეტანილი მონაცემები შენარჩუნებულია.'
            : 'Changes were NOT saved: database access is currently restricted. Your form input has been preserved.',
        });
      } else {
        console.error('[PublicProfileEditor] Unexpected error saving profile:', err);
        setBanner({
          type: 'error',
          message: isKa
            ? 'შენახვა ვერ მოხერხდა. თქვენი შეტანილი მონაცემები შენარჩუნებულია — სცადეთ თავიდან.'
            : 'Could not save your profile. Your edits are still here — please try again.',
        });
      }
    } finally {
      isSavingRef.current = false;
      setSavingAction(null);
    }
  };

  // Warns before publishing a bare profile (no headline & bio, or zero enabled contacts)
  const requestPublish = () => {
    if (permissionBlocked || isSavingRef.current) return;
    const missingDescription =
      !draft.headline.trim() && !(draft.bioKa || '').trim() && !(draft.bioEn || '').trim();
    const missingContacts = completeness.missingFields.includes('contacts');
    if (!savedProfile?.isPublished && (missingDescription || missingContacts)) {
      const validationResult = validatePublicProfileDraft(draft);
      if (!validationResult.valid) {
        setErrors(validationResult.errors);
        setBanner({
          type: 'error',
          message: isKa
            ? 'გამოქვეყნებამდე გაასწორეთ მონიშნული ველები.'
            : 'Please fix the highlighted fields before publishing.',
        });
        return;
      }
      setConfirmDeleteOpen(false);
      setConfirmUnpublishOpen(false);
      setConfirmIncompletePublishOpen(true);
      return;
    }
    persistProfile(true, 'publish');
  };

  // Atomically deletes public_profiles/{uid} and releases usernames/{handle} after explicit confirmation
  const handleDeleteProfile = async () => {
    if (!savedProfile || permissionBlocked || isSavingRef.current) {
      return;
    }

    const deletedHandle = savedProfile.handle;
    setBanner(null);
    setConfirmDeleteOpen(false);
    setConfirmUnpublishOpen(false);
    setConfirmIncompletePublishOpen(false);

    isSavingRef.current = true;
    setSavingAction('delete');

    try {
      await deleteMyPublicProfile(uid);

      // Invalidate any in-flight handle availability lookup before resetting state
      handleCheckNonceRef.current += 1;
      const empty = createEmptyPublicProfileDraft(defaultDisplayNameRef.current);
      setSavedProfile(null);
      setDraft(empty);
      setSavedSnapshot(serializeDraftForDirtyCheck(empty));
      setHandleCheck({ status: 'idle' });
      setErrors({});
      setExpandedPortfolioId(null);
      setEditingSkillIdx(null);
      setEditingSkillValue('');
      setNewSkillText('');
      setSkillFeedback(null);
      setAvatarUploadNotice(null);
      setCopiedLink(false);
      setIsPreviewOpen(false);
      setBanner({
        type: 'success',
        message: isKa
          ? `პროფესიული პროფილი წაიშალა და username @${deletedHandle} გათავისუფლდა.`
          : `Professional profile deleted and username @${deletedHandle} has been released.`,
      });
      editorTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err: any) {
      const code = typeof err?.code === 'string' ? err.code : '';
      if (code === 'permission-denied') {
        setPermissionBlocked(true);
        setBanner({
          type: 'error',
          message: isKa
            ? 'პროფილი არ წაიშალა: სერვერმა წვდომა შეზღუდა. თქვენი მონაცემები შენარჩუნებულია.'
            : 'Profile was NOT deleted: database access is currently restricted. Your data has been preserved.',
        });
      } else {
        console.error('[PublicProfileEditor] Unexpected error deleting profile:', err);
        setBanner({
          type: 'error',
          message: isKa
            ? 'პროფილის წაშლა ვერ მოხერხდა. შეამოწმეთ ინტერნეტ-კავშირი და სცადეთ თავიდან.'
            : 'Could not delete your profile. Check your connection and try again.',
        });
      }
      editorTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } finally {
      isSavingRef.current = false;
      setSavingAction(null);
    }
  };

  const normalizedHandle = normalizePublicHandle(draft.handle);
  const publicUrlPath = normalizedHandle ? `/u/${normalizedHandle}` : '/u/username';
  const fullShareUrl = savedProfile?.handle
    ? `${getClientCanonicalBaseUrl()}/u/${savedProfile.handle}`
    : '';

  const handleCopyPublicUrl = async () => {
    if (!fullShareUrl) return;
    try {
      await navigator.clipboard.writeText(fullShareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setBanner({
        type: 'info',
        message: isKa
          ? `ბმული: ${fullShareUrl}`
          : `Link: ${fullShareUrl}`,
      });
    }
  };

  // Build live in-memory preview profile reusing PublicProfileView without mutating Firestore
  const previewProfile = useMemo<PublicProfile>(() => {
    const bioKa = (draft.bioKa || '').trim();
    const bioEn = (draft.bioEn || '').trim();
    return {
      uid,
      handle: normalizedHandle || 'preview',
      displayName: draft.displayName.trim() || (isKa ? 'თქვენი სახელი' : 'Your Name'),
      headline: draft.headline.trim(),
      professionKey: draft.professionKey,
      bio: bioKa || bioEn || draft.bio.trim(),
      bioKa,
      bioEn,
      location: draft.location.trim(),
      avatarUrl: sanitizePublicExternalUrl(draft.avatarUrl, 2000),
      coverUrl: sanitizePublicExternalUrl(draft.coverUrl, 2000),
      skills: draft.skills.map((s) => s.trim()).filter(Boolean),
      portfolioItems: sanitizePortfolioItems(draft.portfolioItems),
      contacts: sanitizePublicProfileContacts(draft.contacts),
      enabledContacts: draft.enabledContacts,
      availability: draft.availability,
      themePreset: draft.themePreset,
      isPublished: Boolean(savedProfile?.isPublished),
      showListings: draft.showListings,
      showReviews: draft.showReviews,
    };
  }, [draft, normalizedHandle, uid, isKa, savedProfile?.isPublished]);

  const completeness = useMemo(
    () => evaluatePublicProfileCompleteness(previewProfile),
    [previewProfile]
  );

  const safeAvatarPreview = useMemo(
    () => sanitizePublicExternalUrl(draft.avatarUrl, 2000),
    [draft.avatarUrl]
  );
  const safeCoverPreview = useMemo(
    () => sanitizePublicExternalUrl(draft.coverUrl, 2000),
    [draft.coverUrl]
  );

  const isPublished = Boolean(savedProfile?.isPublished);
  const isSaving = savingAction !== null;

  const missingFieldLabels: Record<string, { ka: string; en: string }> = {
    headline: { ka: 'მოკლე სათაური', en: 'headline' },
    bio: { ka: 'ბიოგრაფია', en: 'biography' },
    contacts: { ka: 'მინიმუმ 1 ჩართული კონტაქტი', en: 'at least 1 enabled contact' },
    skills: { ka: 'უნარები', en: 'skills' },
    portfolio: { ka: 'პორტფოლიოს პროექტი', en: 'portfolio item' },
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-proton-border bg-proton-card p-8 flex flex-col items-center justify-center gap-3 min-h-[320px]">
        <Loader2 className="w-6 h-6 animate-spin text-proton-accent" />
        <p className="text-sm text-proton-muted">
          {isKa ? 'პროფესიული პროფილი იტვირთება...' : 'Loading professional profile...'}
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-2xl border border-proton-border bg-proton-card p-8 flex flex-col items-center justify-center text-center gap-4 min-h-[280px]">
        <AlertCircle className="w-8 h-8 text-amber-400" />
        <p className="text-sm text-proton-text max-w-md">{loadError}</p>
        <button
          type="button"
          onClick={() => loadOwnerProfile()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-xs font-semibold transition-colors cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          <span>{isKa ? 'თავიდან ცდა' : 'Try again'}</span>
        </button>
      </div>
    );
  }

  const sectionLinks = [
    { id: 'pp-basic', ka: 'ძირითადი', en: 'Basic' },
    { id: 'pp-about', ka: 'აღწერა', en: 'About' },
    { id: 'pp-skills', ka: 'უნარები', en: 'Skills' },
    { id: 'pp-portfolio', ka: 'პორტფოლიო', en: 'Portfolio' },
    { id: 'pp-contacts', ka: 'კონტაქტები', en: 'Contacts' },
    { id: 'pp-visibility', ka: 'ხილვადობა', en: 'Visibility' },
  ];

  return (
    <div ref={editorTopRef} className="space-y-6 max-w-4xl mx-auto">
      {/* TOP ACTION & STATUS BAR */}
      <section className="rounded-2xl border border-proton-border bg-proton-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <h3 className="text-lg sm:text-xl font-semibold text-proton-text tracking-tight">
              {isKa ? 'ჩემი პროფესიული პროფილი' : 'My Professional Profile'}
            </h3>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-proton-muted">
              {permissionBlocked ? (
                <>
                  <span className="inline-flex items-center gap-1.5 font-medium text-amber-300">
                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                    {isKa ? 'მხოლოდ ლოკალური რეჟიმი' : 'Local preview only'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300/90">
                    {isKa ? 'ბაზაში არ ინახება' : 'Not saved to database'}
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5 font-medium text-proton-text">
                    <span
                      className={cn(
                        'w-2 h-2 rounded-full',
                        isPublished ? 'bg-emerald-500' : 'bg-amber-400'
                      )}
                    />
                    {isPublished
                      ? isKa
                        ? 'გამოქვეყნებულია'
                        : 'Published'
                      : isKa
                        ? 'მონახაზი'
                        : 'Draft'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={cn(isDirty ? 'text-amber-400 font-medium' : 'text-proton-muted')}>
                    {isDirty
                      ? isKa
                        ? 'შეუნახავი ცვლილებები'
                        : 'Unsaved changes'
                      : savedProfile
                        ? isKa
                          ? 'ცვლილებები შენახულია'
                          : 'Changes saved'
                        : isKa
                          ? 'ჯერ არ არის შექმნილი'
                          : 'Not created yet'}
                  </span>
                  {savedProfile?.handle && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-proton-text/80 break-all">
                        /u/{savedProfile.handle}
                      </span>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setPreviewLang(language);
                setIsPreviewOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-proton-border bg-proton-bg hover:border-proton-accent/50 text-proton-text text-xs font-medium transition-colors min-h-[40px] cursor-pointer"
            >
              <Eye className="w-4 h-4" />
              <span>{isKa ? 'წინასწარი ნახვა' : 'Preview Public Profile'}</span>
            </button>

            {!permissionBlocked && savedProfile?.isPublished && savedProfile.handle && (
              <>
                <button
                  type="button"
                  onClick={handleCopyPublicUrl}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-proton-border bg-proton-bg hover:border-proton-accent/50 text-proton-text text-xs font-medium transition-colors min-h-[40px] cursor-pointer"
                >
                  {copiedLink ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedLink
                      ? isKa
                        ? 'დაკოპირდა'
                        : 'Copied'
                      : isKa
                        ? 'ბმული'
                        : 'Copy Link'}
                  </span>
                </button>
                {onOpenPublicRoute && (
                  <button
                    type="button"
                    onClick={() => onOpenPublicRoute(savedProfile.handle)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-proton-border bg-proton-bg hover:border-proton-accent/50 text-proton-text text-xs font-medium transition-colors min-h-[40px] cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{isKa ? 'გახსნა' : 'Open'}</span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              disabled={isSaving || permissionBlocked}
              title={
                permissionBlocked
                  ? isKa
                    ? 'შენახვა დროებით გამორთულია წვდომის შეზღუდვის გამო'
                    : 'Saving is temporarily disabled due to access restrictions'
                  : undefined
              }
              onClick={() => persistProfile(isPublished, 'draft')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-proton-border bg-proton-bg hover:border-proton-accent/60 text-proton-text text-xs font-semibold transition-colors min-h-[40px] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              {savingAction === 'draft' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>
                {isPublished
                  ? isKa
                    ? 'ცვლილებების შენახვა'
                    : 'Save Changes'
                  : isKa
                    ? 'მონახაზად შენახვა'
                    : 'Save as Draft'}
              </span>
            </button>

            {!isPublished && (
              <button
                type="button"
                disabled={isSaving || permissionBlocked}
                title={
                  permissionBlocked
                    ? isKa
                      ? 'გამოქვეყნება დროებით გამორთულია წვდომის შეზღუდვის გამო'
                      : 'Publishing is temporarily disabled due to access restrictions'
                    : undefined
                }
                onClick={requestPublish}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-xs font-semibold transition-colors min-h-[40px] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                {savingAction === 'publish' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Globe className="w-4 h-4" />
                )}
                <span>{isKa ? 'გამოქვეყნება' : 'Publish Profile'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Persistent non-dismissible notice when Firestore rules deny access */}
        {permissionBlocked && (
          <div
            role="alert"
            className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2.5 text-xs text-proton-text"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Shield className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                <div className="space-y-1 min-w-0">
                  <p className="font-semibold text-amber-200">
                    {isKa
                      ? 'ბაზაში შენახვა დროებით გამორთულია (წვდომა შეზღუდულია)'
                      : 'Database persistence is currently unavailable (access restricted)'}
                  </p>
                  <p className="text-proton-text/90 leading-relaxed">
                    {isKa
                      ? 'მიმდინარე რედაქტირება ხდება მხოლოდ ლოკალურად ბრაუზერში — ცვლილებები არ ინახება და არ ქვეყნდება. ფორმის შევსება, ვალიდაცია და „წინასწარი ნახვა“ სრულად მუშაობს.'
                      : 'Edits you make right now stay in local browser memory only — nothing is saved or published. Form editing, local validation, and Live Preview remain available.'}
                  </p>
                  <p className="text-proton-muted leading-relaxed">
                    {isKa
                      ? 'წვდომის უფლებების გააქტიურების შემდეგ შეგიძლიათ შეინახოთ და გამოაქვეყნოთ პროფილი ცვლილებების დაკარგვის გარეშე.'
                      : 'Once database permissions are enabled for this project, you can retry and save your profile without losing edits.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={recheckingAccess}
                onClick={() => loadOwnerProfile({ preserveLocalEdits: true })}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-amber-500/40 bg-proton-bg text-amber-200 hover:border-amber-400 text-xs font-medium shrink-0 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={cn('w-3.5 h-3.5', recheckingAccess && 'animate-spin')} />
                <span>
                  {recheckingAccess
                    ? isKa
                      ? 'მოწმდება...'
                      : 'Checking...'
                    : isKa
                      ? 'წვდომის შემოწმება'
                      : 'Re-check access'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Inline feedback banner */}
        {banner && (
          <div
            role={banner.type === 'error' ? 'alert' : 'status'}
            className={cn(
              'flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-xs sm:text-sm',
              banner.type === 'success' &&
                'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
              banner.type === 'error' &&
                'border-rose-500/35 bg-rose-500/10 text-rose-300',
              banner.type === 'info' &&
                'border-proton-accent/35 bg-proton-accent/10 text-proton-text'
            )}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {banner.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              )}
              <span className="break-words">{banner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label={isKa ? 'შეტყობინების დახურვა' : 'Dismiss message'}
              className="text-current opacity-70 hover:opacity-100 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Section jump navigation */}
        <nav
          aria-label={isKa ? 'რედაქტორის სექციები' : 'Editor sections'}
          className="flex items-center gap-4 overflow-x-auto pt-2 border-t border-proton-border/60 text-xs"
        >
          {sectionLinks.map((sec) => (
            <a
              key={sec.id}
              href={`#${sec.id}`}
              className="text-proton-muted hover:text-proton-accent transition-colors whitespace-nowrap py-1 font-medium"
            >
              {isKa ? sec.ka : sec.en}
            </a>
          ))}
        </nav>
      </section>

      {/* A. BASIC INFORMATION */}
      <section
        id="pp-basic"
        className="rounded-2xl border border-proton-border bg-proton-card p-5 sm:p-7 space-y-6 scroll-mt-24"
      >
        <div className="space-y-1 border-b border-proton-border/60 pb-4">
          <h4 className="text-base font-semibold text-proton-text">
            {isKa ? 'ძირითადი ინფორმაცია' : 'Basic Information'}
          </h4>
          <p className="text-xs text-proton-muted">
            {isKa
              ? 'საჯარო იდენტობა, უნიკალური მისამართი და ვიზუალური სტილი.'
              : 'Your public identity, unique URL handle, and visual presentation.'}
          </p>
        </div>

        {/* Avatar & Cover Preview */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Avatar */}
          <div className="space-y-3">
            <label
              htmlFor="pp-avatar-url"
              className="block text-xs font-medium text-proton-text"
            >
              {isKa ? 'პროფილის ფოტო (URL)' : 'Profile Avatar (URL)'}
            </label>
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl border border-proton-border bg-proton-bg overflow-hidden flex items-center justify-center shrink-0">
                {safeAvatarPreview ? (
                  <img
                    src={safeAvatarPreview}
                    alt={draft.displayName || 'Avatar'}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="text-xl font-semibold text-proton-accent">
                    {(draft.displayName.trim() || 'P').slice(0, 1).toUpperCase()}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  ref={avatarFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => avatarFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-proton-border bg-proton-bg hover:border-proton-accent/50 text-xs text-proton-text transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {uploadingAvatar ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{isKa ? 'ატვირთვა' : 'Upload'}</span>
                </button>
                {safeAccountAvatar && draft.avatarUrl !== safeAccountAvatar && (
                  <button
                    type="button"
                    onClick={() => updateField('avatarUrl', safeAccountAvatar)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-proton-border bg-proton-bg hover:border-proton-accent/50 text-xs text-proton-muted hover:text-proton-text transition-colors cursor-pointer"
                  >
                    <span>{isKa ? 'ანგარიშის ფოტო' : 'Use account photo'}</span>
                  </button>
                )}
                {draft.avatarUrl && (
                  <button
                    type="button"
                    onClick={() => updateField('avatarUrl', '')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-proton-muted hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{isKa ? 'გასუფთავება' : 'Clear'}</span>
                  </button>
                )}
              </div>
            </div>
            <input
              id="pp-avatar-url"
              type="url"
              value={draft.avatarUrl}
              onChange={(e) => updateField('avatarUrl', e.target.value)}
              placeholder="https://example.com/avatar.jpg"
              maxLength={2000}
              className={cn(
                'w-full px-3.5 py-2.5 rounded-xl border bg-proton-bg text-sm text-proton-text placeholder:text-proton-muted/60 focus:outline-none focus:border-proton-accent',
                errors.avatarUrl ? 'border-rose-500/70' : 'border-proton-border'
              )}
            />
            {errors.avatarUrl && (
              <p className="text-xs text-rose-400">
                {isKa
                  ? 'მიუთითეთ ვალიდური http:// ან https:// სურათის ბმული.'
                  : 'Enter a valid http:// or https:// image URL.'}
              </p>
            )}
            {avatarUploadNotice && (
              <p className="text-xs text-proton-muted">{avatarUploadNotice}</p>
            )}
          </div>

          {/* Cover */}
          <div className="space-y-3">
            <label
              htmlFor="pp-cover-url"
              className="block text-xs font-medium text-proton-text"
            >
              {isKa ? 'გარეკანის სურათი (არასავალდებულო URL)' : 'Cover Banner (Optional URL)'}
            </label>
            <div
              className={cn(
                'h-16 rounded-2xl border border-proton-border bg-gradient-to-br overflow-hidden flex items-center justify-center',
                THEME_SWATCH_STYLES[draft.themePreset] || THEME_SWATCH_STYLES.minimal
              )}
            >
              {safeCoverPreview ? (
                <img
                  src={safeCoverPreview}
                  alt=""
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-[11px] text-proton-muted">
                  {isKa ? 'თემის ფონი' : 'Theme gradient background'}
                </span>
              )}
            </div>
            <input
              id="pp-cover-url"
              type="url"
              value={draft.coverUrl}
              onChange={(e) => updateField('coverUrl', e.target.value)}
              placeholder="https://example.com/cover.jpg"
              maxLength={2000}
              className={cn(
                'w-full px-3.5 py-2.5 rounded-xl border bg-proton-bg text-sm text-proton-text placeholder:text-proton-muted/60 focus:outline-none focus:border-proton-accent',
                errors.coverUrl ? 'border-rose-500/70' : 'border-proton-border'
              )}
            />
            {errors.coverUrl && (
              <p className="text-xs text-rose-400">
                {isKa
                  ? 'მიუთითეთ ვალიდური http:// ან https:// ბმული.'
                  : 'Enter a valid http:// or https:// URL.'}
              </p>
            )}
          </div>
        </div>

        {/* Display Name & Username */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="pp-display-name" className="font-medium text-proton-text">
                {isKa ? 'საჯარო სახელი *' : 'Display Name *'}
              </label>
              <span className="text-proton-muted font-mono text-[11px]">
                {draft.displayName.length}/100
              </span>
            </div>
            <input
              id="pp-display-name"
              type="text"
              value={draft.displayName}
              onChange={(e) => updateField('displayName', e.target.value)}
              placeholder={isKa ? 'მაგ: ნინო ბერიძე' : 'e.g. Nino Beridze'}
              maxLength={100}
              className={cn(
                'w-full px-3.5 py-2.5 rounded-xl border bg-proton-bg text-sm text-proton-text placeholder:text-proton-muted/60 focus:outline-none focus:border-proton-accent',
                errors.displayName ? 'border-rose-500/70' : 'border-proton-border'
              )}
            />
            {errors.displayName && (
              <p className="text-xs text-rose-400">
                {errors.displayName === 'required'
                  ? isKa
                    ? 'საჯარო სახელი სავალდებულოა.'
                    : 'Display name is required.'
                  : isKa
                    ? 'მაქსიმუმ 100 სიმბოლო.'
                    : 'Maximum 100 characters.'}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="pp-handle" className="font-medium text-proton-text">
                {isKa ? 'Username (საჯარო მისამართი) *' : 'Username (Public Handle) *'}
              </label>
              <span className="text-proton-muted font-mono text-[11px]">
                {normalizedHandle.length}/30
              </span>
            </div>
            <div
              className={cn(
                'flex items-center rounded-xl border bg-proton-bg overflow-hidden focus-within:border-proton-accent',
                errors.handle || handleCheck.status === 'unavailable'
                  ? 'border-rose-500/70'
                  : handleCheck.status === 'available'
                    ? 'border-emerald-500/50'
                    : 'border-proton-border'
              )}
            >
              <span className="pl-3.5 pr-1 text-sm font-mono text-proton-muted select-none">
                @
              </span>
              <input
                id="pp-handle"
                type="text"
                value={draft.handle}
                onChange={(e) => updateField('handle', e.target.value.toLowerCase())}
                placeholder={isKa ? 'მომხმარებლის_სახელი' : 'your_name'}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={32}
                className="w-full py-2.5 pr-3 bg-transparent text-sm font-mono text-proton-text placeholder:text-proton-muted/60 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono text-[11px] text-proton-muted truncate">
                {publicUrlPath}
              </span>
              {errors.handle ? (
                <span className="text-rose-400">
                  {getHandleValidationMessage(errors.handle, language)}
                </span>
              ) : handleCheck.status === 'checking' ? (
                <span className="inline-flex items-center gap-1 text-proton-muted">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  {isKa ? 'მოწმდება...' : 'Checking...'}
                </span>
              ) : handleCheck.status === 'available' ? (
                <span className="text-emerald-400">
                  {handleCheck.reason === 'owned_by_self'
                    ? isKa
                      ? 'თქვენი მიმდინარე მისამართი'
                      : 'Your current handle'
                    : isKa
                      ? 'ხელმისაწვდომია'
                      : 'Available'}
                </span>
              ) : handleCheck.status === 'unavailable' ? (
                <span className="text-rose-400">
                  {getHandleValidationMessage(handleCheck.reason, language)}
                </span>
              ) : handleCheck.status === 'permission_blocked' ? (
                <span className="text-amber-300">
                  {isKa
                    ? 'ფორმატი ვალიდურია · ბაზაში შემოწმება გამორთულია'
                    : 'Format valid · live check disabled (rules not deployed)'}
                </span>
              ) : handleCheck.status === 'error' ? (
                <span className="text-amber-400">
                  {isKa ? 'შემოწმება ვერ მოხერხდა' : 'Could not verify right now'}
                </span>
              ) : (
                <span className="text-proton-muted text-[11px]">
                  {isKa ? '3–30: a-z, 0-9, _ ან -' : '3–30: a-z, 0-9, _ or -'}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Profession & Location */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-1.5">
            <label htmlFor="pp-profession" className="block text-xs font-medium text-proton-text">
              {isKa ? 'პროფესია / მიმართულება' : 'Profession / Category'}
            </label>
            <div className="relative">
              <Briefcase className="w-4 h-4 text-proton-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                id="pp-profession"
                value={draft.professionKey}
                onChange={(e) => updateField('professionKey', e.target.value as ProfessionKey)}
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-proton-border bg-proton-bg text-sm text-proton-text focus:outline-none focus:border-proton-accent"
              >
                {PROFESSION_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {PROFESSION_LABELS[key][language]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="pp-location" className="font-medium text-proton-text">
                {isKa ? 'მდებარეობა / დისტანციური მუშაობა' : 'Location / Remote'}
              </label>
              <span className="text-proton-muted font-mono text-[11px]">
                {draft.location.length}/100
              </span>
            </div>
            <input
              id="pp-location"
              type="text"
              value={draft.location}
              onChange={(e) => updateField('location', e.target.value)}
              placeholder={
                isKa ? 'მაგ: თბილისი · დისტანციურად' : 'e.g. Tbilisi, Georgia · Remote'
              }
              maxLength={100}
              className="w-full px-3.5 py-2.5 rounded-xl border border-proton-border bg-proton-bg text-sm text-proton-text placeholder:text-proton-muted/60 focus:outline-none focus:border-proton-accent"
            />
          </div>
        </div>

        {/* Availability */}
        <div className="space-y-2">
          <span className="block text-xs font-medium text-proton-text">
            {isKa ? 'ხელმისაწვდომობის სტატუსი' : 'Availability Status'}
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {PUBLIC_PROFILE_AVAILABILITIES.map((status) => {
              const active = draft.availability === status;
              const dotClass =
                status === 'available'
                  ? 'bg-emerald-500'
                  : status === 'busy'
                    ? 'bg-amber-500'
                    : 'bg-proton-muted';
              return (
                <button
                  key={status}
                  type="button"
                  onClick={() => updateField('availability', status)}
                  className={cn(
                    'flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs font-medium transition-colors text-left min-h-[42px] cursor-pointer',
                    active
                      ? 'border-proton-accent bg-proton-accent/10 text-proton-text'
                      : 'border-proton-border bg-proton-bg text-proton-muted hover:text-proton-text'
                  )}
                >
                  <span className={cn('w-2 h-2 rounded-full shrink-0', dotClass)} />
                  <span>{AVAILABILITY_LABELS[status][language]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Theme Preset */}
        <div className="space-y-2">
          <span className="block text-xs font-medium text-proton-text">
            {isKa ? 'თემის სტილი' : 'Theme Preset'}
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {PUBLIC_PROFILE_THEMES.map((preset) => {
              const active = draft.themePreset === preset;
              const label = THEME_PRESET_LABELS[preset];
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => updateField('themePreset', preset)}
                  className={cn(
                    'rounded-xl border p-2.5 text-left transition-colors space-y-2 cursor-pointer',
                    active
                      ? 'border-proton-accent bg-proton-accent/5'
                      : 'border-proton-border bg-proton-bg hover:border-proton-accent/40'
                  )}
                >
                  <div
                    className={cn(
                      'h-8 rounded-lg border border-proton-border/60 bg-gradient-to-br',
                      THEME_SWATCH_STYLES[preset]
                    )}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-proton-text truncate">
                      {isKa ? label.ka : label.en}
                    </p>
                    <p className="text-[11px] text-proton-muted truncate">
                      {isKa ? label.descKa : label.descEn}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* B. PROFESSIONAL DESCRIPTION (BILINGUAL BIO KA/EN) */}
      <section
        id="pp-about"
        className="rounded-2xl border border-proton-border bg-proton-card p-5 sm:p-7 space-y-5 scroll-mt-24"
      >
        <div className="space-y-1 border-b border-proton-border/60 pb-4">
          <h4 className="text-base font-semibold text-proton-text">
            {isKa ? 'პროფესიული აღწერა' : 'Professional Description'}
          </h4>
          <p className="text-xs text-proton-muted">
            {isKa
              ? 'მოკლე სათაური და ორენოვანი ბიოგრაფია (ქართული და ინგლისური ინახება დამოუკიდებლად).'
              : 'Short headline and bilingual biography (Georgian and English are stored independently).'}
          </p>
        </div>

        {/* Short Headline (single allowlisted field) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="pp-headline" className="font-medium text-proton-text">
              {isKa ? 'მოკლე პროფესიული სათაური' : 'Short Professional Headline'}
            </label>
            <span className="text-proton-muted font-mono text-[11px]">
              {draft.headline.length}/140
            </span>
          </div>
          <input
            id="pp-headline"
            type="text"
            value={draft.headline}
            onChange={(e) => updateField('headline', e.target.value)}
            placeholder={
              isKa
                ? 'მაგ: UI/UX დიზაინერი · ბრენდინგი და ვებ-პროდუქტები'
                : 'e.g. UI/UX Designer · Branding & Web Products'
            }
            maxLength={140}
            className={cn(
              'w-full px-3.5 py-2.5 rounded-xl border bg-proton-bg text-sm text-proton-text placeholder:text-proton-muted/60 focus:outline-none focus:border-proton-accent',
              errors.headline ? 'border-rose-500/70' : 'border-proton-border'
            )}
          />
        </div>

        {/* Bilingual Bio Tabs */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-proton-text">
                {isKa ? 'ბიოგრაფია' : 'Biography'}
              </span>
              <span className="text-[11px] text-proton-muted">
                KA {draft.bioKa?.trim() ? '✓' : '—'} · EN {draft.bioEn?.trim() ? '✓' : '—'}
              </span>
            </div>

            <div
              role="tablist"
              aria-label={isKa ? 'ბიოგრაფიის ენა' : 'Biography language'}
              className="inline-flex items-center rounded-lg border border-proton-border bg-proton-bg p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={bioLangTab === 'ka'}
                onClick={() => setBioLangTab('ka')}
                className={cn(
                  'px-3 py-1 text-xs rounded-md transition-colors cursor-pointer',
                  bioLangTab === 'ka'
                    ? 'bg-proton-accent text-proton-on-accent font-semibold'
                    : 'text-proton-muted hover:text-proton-text'
                )}
              >
                ქართული (KA)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={bioLangTab === 'en'}
                onClick={() => setBioLangTab('en')}
                className={cn(
                  'px-3 py-1 text-xs rounded-md transition-colors cursor-pointer',
                  bioLangTab === 'en'
                    ? 'bg-proton-accent text-proton-on-accent font-semibold'
                    : 'text-proton-muted hover:text-proton-text'
                )}
              >
                English (EN)
              </button>
            </div>
          </div>

          {bioLangTab === 'ka' ? (
            <div className="space-y-1">
              <textarea
                id="pp-bio-ka"
                rows={5}
                value={draft.bioKa || ''}
                onChange={(e) => updateField('bioKa', e.target.value)}
                maxLength={1500}
                placeholder="მოკლედ აღწერეთ თქვენი გამოცდილება, სერვისები და ვის ეხმარებით..."
                className={cn(
                  'w-full px-3.5 py-3 rounded-xl border bg-proton-bg text-sm text-proton-text placeholder:text-proton-muted/60 focus:outline-none focus:border-proton-accent resize-y',
                  errors.bioKa ? 'border-rose-500/70' : 'border-proton-border'
                )}
              />
              <div className="flex justify-between text-[11px] text-proton-muted">
                <span>
                  {isKa
                    ? 'ინგლისურ ტაბზე გადართვა ქართულ ტექსტს არ წაშლის.'
                    : 'Switching to English preserves your Georgian text.'}
                </span>
                <span className="font-mono">{(draft.bioKa || '').length}/1500</span>
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <textarea
                id="pp-bio-en"
                rows={5}
                value={draft.bioEn || ''}
                onChange={(e) => updateField('bioEn', e.target.value)}
                maxLength={1500}
                placeholder="Briefly describe your experience, services, and who you help..."
                className={cn(
                  'w-full px-3.5 py-3 rounded-xl border bg-proton-bg text-sm text-proton-text placeholder:text-proton-muted/60 focus:outline-none focus:border-proton-accent resize-y',
                  errors.bioEn ? 'border-rose-500/70' : 'border-proton-border'
                )}
              />
              <div className="flex justify-between text-[11px] text-proton-muted">
                <span>
                  {isKa
                    ? 'ქართულ ტაბზე გადართვა ინგლისურ ტექსტს არ წაშლის.'
                    : 'Switching to Georgian preserves your English text.'}
                </span>
                <span className="font-mono">{(draft.bioEn || '').length}/1500</span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* C. SKILLS */}
      <section
        id="pp-skills"
        className="rounded-2xl border border-proton-border bg-proton-card p-5 sm:p-7 space-y-5 scroll-mt-24"
      >
        <div className="flex items-start justify-between gap-3 border-b border-proton-border/60 pb-4">
          <div className="space-y-1">
            <h4 className="text-base font-semibold text-proton-text">
              {isKa ? 'უნარები და მიმართულებები' : 'Skills & Expertise'}
            </h4>
            <p className="text-xs text-proton-muted">
              {isKa
                ? `დაამატეთ მაქსიმუმ ${MAX_PUBLIC_SKILLS} ძირითადი უნარი.`
                : `Add up to ${MAX_PUBLIC_SKILLS} core skills.`}
            </p>
          </div>
          <span className="text-xs font-mono text-proton-muted shrink-0">
            {draft.skills.length} / {MAX_PUBLIC_SKILLS}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={newSkillText}
            onChange={(e) => {
              setNewSkillText(e.target.value);
              setSkillFeedback(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddSkill();
              }
            }}
            disabled={draft.skills.length >= MAX_PUBLIC_SKILLS}
            maxLength={40}
            placeholder={
              isKa ? 'მაგ: Figma, React, SEO...' : 'e.g. Figma, React, SEO...'
            }
            className="flex-1 px-3.5 py-2.5 rounded-xl border border-proton-border bg-proton-bg text-sm text-proton-text placeholder:text-proton-muted/60 focus:outline-none focus:border-proton-accent disabled:opacity-50"
          />
          <button
            type="button"
            disabled={draft.skills.length >= MAX_PUBLIC_SKILLS || !newSkillText.trim()}
            onClick={handleAddSkill}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-xs font-semibold transition-colors disabled:opacity-40 min-h-[42px] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isKa ? 'დამატება' : 'Add Skill'}</span>
          </button>
        </div>

        {skillFeedback && (
          <p className="text-xs text-amber-400" role="alert">
            {skillFeedback}
          </p>
        )}

        {draft.skills.length === 0 ? (
          <div className="rounded-xl border border-dashed border-proton-border bg-proton-bg/40 p-6 text-center text-xs text-proton-muted">
            {isKa
              ? 'უნარები ჯერ არ არის დამატებული. დაამატეთ თქვენი მთავარი სპეციალიზაციები.'
              : 'No skills added yet. Add your key specialties so clients can understand what you do.'}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {draft.skills.map((skill, idx) =>
              editingSkillIdx === idx ? (
                <div
                  key={`${skill}-${idx}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-proton-accent bg-proton-bg px-2 py-1"
                >
                  <input
                    type="text"
                    value={editingSkillValue}
                    onChange={(e) => setEditingSkillValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveSkillEdit(idx);
                      } else if (e.key === 'Escape') {
                        setEditingSkillIdx(null);
                        setEditingSkillValue('');
                      }
                    }}
                    maxLength={40}
                    autoFocus
                    className="w-28 sm:w-36 bg-transparent text-xs text-proton-text focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleSaveSkillEdit(idx)}
                    aria-label={isKa ? 'შენახვა' : 'Save skill'}
                    className="p-1 text-emerald-400 hover:text-emerald-300 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSkillIdx(null);
                      setEditingSkillValue('');
                    }}
                    aria-label={isKa ? 'გაუქმება' : 'Cancel edit'}
                    className="p-1 text-proton-muted hover:text-proton-text cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div
                  key={`${skill}-${idx}`}
                  className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-lg border border-proton-border bg-proton-bg text-xs text-proton-text"
                >
                  <span className="break-words">{skill}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSkillIdx(idx);
                      setEditingSkillValue(skill);
                      setSkillFeedback(null);
                    }}
                    aria-label={isKa ? `რედაქტირება: ${skill}` : `Edit ${skill}`}
                    className="p-1 text-proton-muted hover:text-proton-accent transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveSkill(idx)}
                    aria-label={isKa ? `წაშლა: ${skill}` : `Remove ${skill}`}
                    className="p-1 text-proton-muted hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )
            )}
          </div>
        )}
      </section>

      {/* D. PORTFOLIO */}
      <section
        id="pp-portfolio"
        className="rounded-2xl border border-proton-border bg-proton-card p-5 sm:p-7 space-y-5 scroll-mt-24"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-proton-border/60 pb-4">
          <div className="space-y-1">
            <h4 className="text-base font-semibold text-proton-text">
              {isKa ? 'პორტფოლიო' : 'Portfolio'}
            </h4>
            <p className="text-xs text-proton-muted">
              {isKa
                ? `აჩვენეთ თქვენი საუკეთესო ნამუშევრები (მაქსიმუმ ${MAX_PORTFOLIO_ITEMS}). სურათები ემატება https:// ბმულით.`
                : `Showcase your best work (up to ${MAX_PORTFOLIO_ITEMS} items). Add images via https:// URL.`}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs font-mono text-proton-muted">
              {draft.portfolioItems.length} / {MAX_PORTFOLIO_ITEMS}
            </span>
            <button
              type="button"
              disabled={draft.portfolioItems.length >= MAX_PORTFOLIO_ITEMS}
              onClick={handleAddPortfolioItem}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-proton-border bg-proton-bg hover:border-proton-accent/50 text-proton-text text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer"
            >
              <FolderPlus className="w-4 h-4 text-proton-accent" />
              <span>{isKa ? 'პროექტის დამატება' : 'Add Project'}</span>
            </button>
          </div>
        </div>

        {draft.portfolioItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-proton-border bg-proton-bg/40 p-8 text-center space-y-3">
            <ImageIcon className="w-7 h-7 text-proton-muted/60 mx-auto" />
            <p className="text-xs text-proton-muted max-w-sm mx-auto">
              {isKa
                ? 'პორტფოლიო ცარიელია. დაამატეთ პირველი პროექტი თქვენი გამოცდილების საჩვენებლად.'
                : 'Your portfolio is empty. Add your first project to highlight past work.'}
            </p>
            <button
              type="button"
              onClick={handleAddPortfolioItem}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-xs font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{isKa ? 'პირველი პროექტის დამატება' : 'Add First Project'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {draft.portfolioItems.map((item, idx) => {
              const itemErr = errors.portfolioItemErrors?.[item.id];
              const isExpanded = expandedPortfolioId === item.id || Boolean(itemErr);
              const thumb = sanitizePublicExternalUrl(item.imageUrl, 2000);

              return (
                <div
                  key={item.id}
                  className={cn(
                    'rounded-xl border bg-proton-bg overflow-hidden transition-colors',
                    itemErr ? 'border-rose-500/60' : 'border-proton-border'
                  )}
                >
                  {/* Item summary row */}
                  <div className="p-3.5 sm:p-4 flex items-center gap-3">
                    <div className="w-12 h-12 rounded-lg border border-proton-border bg-proton-card overflow-hidden flex items-center justify-center shrink-0">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={item.title || 'Project'}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-proton-muted/60" />
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedPortfolioId(isExpanded ? null : item.id)
                      }
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <p className="text-sm font-medium text-proton-text truncate">
                        {item.title.trim() ||
                          (isKa ? `უსათაურო პროექტი #${idx + 1}` : `Untitled Project #${idx + 1}`)}
                      </p>
                      <p className="text-xs text-proton-muted truncate">
                        {item.category?.trim() ||
                          (itemErr
                            ? isKa
                              ? 'საჭიროებს შევსებას'
                              : 'Needs attention'
                            : isKa
                              ? 'დააჭირეთ რედაქტირებისთვის'
                              : 'Click to edit details')}
                      </p>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMovePortfolioItem(idx, -1)}
                        aria-label={isKa ? 'ზემოთ აწევა' : 'Move up'}
                        className="p-1.5 rounded-lg text-proton-muted hover:text-proton-text disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draft.portfolioItems.length - 1}
                        onClick={() => handleMovePortfolioItem(idx, 1)}
                        aria-label={isKa ? 'ქვემოთ ჩაწევა' : 'Move down'}
                        className="p-1.5 rounded-lg text-proton-muted hover:text-proton-text disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPortfolioId(isExpanded ? null : item.id)
                        }
                        aria-label={isKa ? 'რედაქტირება' : 'Edit project'}
                        className="p-1.5 rounded-lg text-proton-muted hover:text-proton-accent cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemovePortfolioItem(item.id)}
                        aria-label={isKa ? 'წაშლა' : 'Remove project'}
                        className="p-1.5 rounded-lg text-proton-muted hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Expanded form */}
                  {isExpanded && (
                    <div className="px-4 pb-4 pt-3 border-t border-proton-border/60 space-y-3.5 bg-proton-card/40">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div className="space-y-1">
                          <label className="block text-xs font-medium text-proton-text">
                            {isKa ? 'სათაური *' : 'Title *'}
                          </label>
                          <input
                            type="text"
                            value={item.title}
                            onChange={(e) =>
                              handleUpdatePortfolioItem(item.id, { title: e.target.value })
                            }
                            maxLength={120}
                            placeholder={
                              isKa ? 'მაგ: ბრენდის რებრენდინგი' : 'e.g. Brand Redesign'
                            }
                            className={cn(
                              'w-full px-3 py-2 rounded-lg border bg-proton-bg text-sm text-proton-text focus:outline-none focus:border-proton-accent',
                              itemErr?.title ? 'border-rose-500/70' : 'border-proton-border'
                            )}
                          />
                          {itemErr?.title && (
                            <p className="text-xs text-rose-400">
                              {isKa ? 'სათაური სავალდებულოა.' : 'Title is required.'}
                            </p>
                          )}
                        </div>

                        <div className="space-y-1">
                          <label className="block text-xs font-medium text-proton-text">
                            {isKa ? 'კატეგორია' : 'Category'}
                          </label>
                          <input
                            type="text"
                            value={item.category || ''}
                            onChange={(e) =>
                              handleUpdatePortfolioItem(item.id, { category: e.target.value })
                            }
                            maxLength={60}
                            placeholder={isKa ? 'მაგ: UI/UX, ვებ-დიზაინი' : 'e.g. UI/UX, Web Design'}
                            className="w-full px-3 py-2 rounded-lg border border-proton-border bg-proton-bg text-sm text-proton-text focus:outline-none focus:border-proton-accent"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-proton-text">
                          {isKa ? 'აღწერა' : 'Description'}
                        </label>
                        <textarea
                          rows={2}
                          value={item.description || ''}
                          onChange={(e) =>
                            handleUpdatePortfolioItem(item.id, { description: e.target.value })
                          }
                          maxLength={500}
                          placeholder={
                            isKa
                              ? 'მოკლედ აღწერეთ პროექტის მიზანი და შედეგი...'
                              : 'Briefly describe the goal and outcome...'
                          }
                          className="w-full px-3 py-2 rounded-lg border border-proton-border bg-proton-bg text-sm text-proton-text focus:outline-none focus:border-proton-accent resize-y"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div className="space-y-1">
                          <label className="block text-xs font-medium text-proton-text">
                            {isKa ? 'სურათის URL' : 'Image URL'}
                          </label>
                          <input
                            type="url"
                            value={item.imageUrl || ''}
                            onChange={(e) =>
                              handleUpdatePortfolioItem(item.id, { imageUrl: e.target.value })
                            }
                            maxLength={2000}
                            placeholder="https://example.com/project.jpg"
                            className={cn(
                              'w-full px-3 py-2 rounded-lg border bg-proton-bg text-sm text-proton-text focus:outline-none focus:border-proton-accent',
                              itemErr?.imageUrl ? 'border-rose-500/70' : 'border-proton-border'
                            )}
                          />
                          {itemErr?.imageUrl && (
                            <p className="text-xs text-rose-400">
                              {isKa
                                ? 'მიუთითეთ ვალიდური https:// ბმული.'
                                : 'Enter a valid https:// URL.'}
                            </p>
                          )}
                        </div>

                        <div className="space-y-1">
                          <label className="block text-xs font-medium text-proton-text">
                            {isKa ? 'პროექტის ბმული' : 'External Project URL'}
                          </label>
                          <input
                            type="url"
                            value={item.externalUrl || ''}
                            onChange={(e) =>
                              handleUpdatePortfolioItem(item.id, { externalUrl: e.target.value })
                            }
                            maxLength={500}
                            placeholder="https://behance.net/..."
                            className={cn(
                              'w-full px-3 py-2 rounded-lg border bg-proton-bg text-sm text-proton-text focus:outline-none focus:border-proton-accent',
                              itemErr?.externalUrl ? 'border-rose-500/70' : 'border-proton-border'
                            )}
                          />
                          {itemErr?.externalUrl && (
                            <p className="text-xs text-rose-400">
                              {isKa
                                ? 'მიუთითეთ ვალიდური https:// ბმული.'
                                : 'Enter a valid https:// URL.'}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* E. CONTACT METHODS */}
      <section
        id="pp-contacts"
        className="rounded-2xl border border-proton-border bg-proton-card p-5 sm:p-7 space-y-5 scroll-mt-24"
      >
        <div className="space-y-1 border-b border-proton-border/60 pb-4">
          <h4 className="text-base font-semibold text-proton-text">
            {isKa ? 'საკონტაქტო არხები' : 'Contact Methods'}
          </h4>
          <p className="text-xs text-proton-muted flex items-start gap-2">
            <Shield className="w-3.5 h-3.5 text-proton-accent mt-0.5 shrink-0" />
            <span>
              {isKa
                ? 'საჯარო გვერდზე გამოჩნდება მხოლოდ ის არხები, რომლებსაც აქ შეიყვანთ და ჩართავთ. ანგარიშის პირადი მონაცემები ავტომატურად არ ქვეყნდება.'
                : 'Only channels you enter and explicitly enable appear publicly. Private account details are never published automatically.'}
            </span>
          </p>
        </div>

        <div className="divide-y divide-proton-border/50">
          {PUBLIC_CONTACT_CHANNEL_META.map((channel) => {
            const Icon = getContactChannelIcon(channel.key);
            const isEnabled = Boolean(draft.enabledContacts?.[channel.key]);
            const value = draft.contacts?.[channel.key] || '';
            const fieldError = errors.contacts?.[channel.key];

            return (
              <div
                key={channel.key}
                className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start gap-3"
              >
                <div className="flex items-center justify-between sm:w-48 shrink-0 pt-1">
                  <label
                    htmlFor={`pp-contact-${channel.key}`}
                    className="inline-flex items-center gap-2 text-xs font-medium text-proton-text"
                  >
                    <Icon className="w-4 h-4 text-proton-muted shrink-0" />
                    <span>{isKa ? channel.labelKa : channel.labelEn}</span>
                  </label>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isEnabled}
                    aria-label={
                      isKa
                        ? `${channel.labelKa} — ${isEnabled ? 'ჩართულია' : 'გამორთულია'}`
                        : `${channel.labelEn} — ${isEnabled ? 'enabled' : 'disabled'}`
                    }
                    onClick={() => handleToggleContact(channel.key)}
                    className={cn(
                      'w-10 h-5 rounded-full transition-colors p-0.5 flex items-center cursor-pointer shrink-0',
                      isEnabled ? 'bg-proton-accent justify-end' : 'bg-proton-border justify-start'
                    )}
                  >
                    <span className="w-4 h-4 rounded-full bg-white shadow-sm block" />
                  </button>
                </div>

                <div className="flex-1 space-y-1 min-w-0">
                  <input
                    id={`pp-contact-${channel.key}`}
                    type={channel.kind === 'email' ? 'email' : channel.kind === 'url' ? 'url' : 'text'}
                    value={value}
                    onChange={(e) => handleContactValueChange(channel.key, e.target.value)}
                    maxLength={channel.maxLength}
                    placeholder={isKa ? channel.placeholderKa : channel.placeholderEn}
                    className={cn(
                      'w-full px-3.5 py-2 rounded-xl border bg-proton-bg text-sm text-proton-text placeholder:text-proton-muted/60 focus:outline-none focus:border-proton-accent',
                      fieldError
                        ? 'border-rose-500/70'
                        : isEnabled
                          ? 'border-proton-border'
                          : 'border-proton-border/60 opacity-75'
                    )}
                  />
                  {fieldError === 'required_when_enabled' && (
                    <p className="text-xs text-rose-400">
                      {isKa
                        ? 'ჩართული არხისთვის შეავსეთ ველი ან გამორთეთ იგი.'
                        : 'Enter a value for this enabled channel or turn it off.'}
                    </p>
                  )}
                  {fieldError === 'invalid_format' && (
                    <p className="text-xs text-rose-400">
                      {channel.kind === 'url'
                        ? isKa
                          ? 'მიუთითეთ სრული https:// ბმული.'
                          : 'Enter a full https:// URL.'
                        : channel.kind === 'email'
                          ? isKa
                            ? 'არასწორი ელფოსტის ფორმატი.'
                            : 'Invalid email format.'
                          : channel.kind === 'phone'
                            ? isKa
                              ? 'მიუთითეთ ვალიდური ტელეფონის ნომერი (7–16 ციფრი).'
                              : 'Enter a valid phone number (7–16 digits).'
                            : channel.kind === 'whatsapp'
                              ? isKa
                                ? 'მიუთითეთ ნომერი ან https://wa.me/... ბმული.'
                                : 'Enter a phone number or https://wa.me/... link.'
                              : isKa
                                ? 'მიუთითეთ @username (5–32 სიმბოლო) ან https://t.me/... ბმული.'
                                : 'Enter @username (5–32 chars) or https://t.me/... link.'}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* F. VISIBILITY & PUBLISHING */}
      <section
        id="pp-visibility"
        className="rounded-2xl border border-proton-border bg-proton-card p-5 sm:p-7 space-y-5 scroll-mt-24"
      >
        <div className="space-y-1 border-b border-proton-border/60 pb-4">
          <h4 className="text-base font-semibold text-proton-text">
            {isKa ? 'ხილვადობა და გამოქვეყნება' : 'Visibility & Publishing'}
          </h4>
          <p className="text-xs text-proton-muted">
            {isKa
              ? 'მართეთ, რომელი სექციები ჩანდეს საჯაროდ და როდის იყოს გვერდი ხელმისაწვდომი სტუმრებისთვის.'
              : 'Control which sections appear publicly and when visitors can access your page.'}
          </p>
        </div>

        {/* Section toggles */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4 rounded-xl border border-proton-border bg-proton-bg p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-proton-text">
                {isKa ? 'Market Hub განცხადებების ჩვენება' : 'Show active Market Hub listings'}
              </p>
              <p className="text-xs text-proton-muted">
                {isKa
                  ? 'თქვენი აქტიური სერვისები და პროდუქტები ავტომატურად გამოჩნდება პროფილზე.'
                  : 'Automatically lists your active services and items on your profile.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.showListings}
              onClick={() => updateField('showListings', !draft.showListings)}
              className={cn(
                'w-10 h-5 rounded-full transition-colors p-0.5 flex items-center shrink-0 cursor-pointer',
                draft.showListings
                  ? 'bg-proton-accent justify-end'
                  : 'bg-proton-border justify-start'
              )}
            >
              <span className="w-4 h-4 rounded-full bg-white shadow-sm block" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-xl border border-proton-border bg-proton-bg p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-proton-text">
                {isKa ? 'შეფასებების ჩვენება' : 'Show verified seller reviews'}
              </p>
              <p className="text-xs text-proton-muted">
                {isKa
                  ? 'მომხმარებლების დატოვებული შეფასებები და საშუალო რეიტინგი.'
                  : 'Display customer feedback and average rating from completed orders.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.showReviews}
              onClick={() => updateField('showReviews', !draft.showReviews)}
              className={cn(
                'w-10 h-5 rounded-full transition-colors p-0.5 flex items-center shrink-0 cursor-pointer',
                draft.showReviews
                  ? 'bg-proton-accent justify-end'
                  : 'bg-proton-border justify-start'
              )}
            >
              <span className="w-4 h-4 rounded-full bg-white shadow-sm block" />
            </button>
          </div>
        </div>

        {/* Optional completeness reminder */}
        {!completeness.isComplete && (
          <p className="text-xs text-proton-muted leading-relaxed">
            {isKa
              ? `სრული პროფილისთვის შეგიძლიათ დაამატოთ: ${completeness.missingFields
                  .map((f) => missingFieldLabels[f].ka)
                  .join(', ')}.`
              : `Optional recommendations before publishing: ${completeness.missingFields
                  .map((f) => missingFieldLabels[f].en)
                  .join(', ')}.`}
          </p>
        )}

        {/* Inline Unpublish Confirmation */}
        {confirmUnpublishOpen && isPublished && (
          <div
            role="alertdialog"
            aria-label={isKa ? 'გამოქვეყნების გაუქმება' : 'Confirm unpublish'}
            className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3"
          >
            <p className="text-xs sm:text-sm text-proton-text">
              {isKa
                ? 'დარწმუნებული ხართ? პროფილი გადავა მონახაზის სტატუსზე და სტუმრები /u/' +
                  (savedProfile?.handle || '') +
                  ' მისამართზე მას ვეღარ ნახავენ. თქვენი username შენარჩუნდება.'
                : 'Unpublish your profile? It will return to Draft and guests will no longer see /u/' +
                  (savedProfile?.handle || '') +
                  '. Your username remains reserved for you.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isSaving || permissionBlocked}
                onClick={() => persistProfile(false, 'unpublish')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 text-black text-xs font-semibold hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                {savingAction === 'unpublish' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5" />
                )}
                <span>{isKa ? 'დიახ, დამალვა' : 'Yes, Unpublish'}</span>
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setConfirmUnpublishOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-proton-border bg-proton-bg text-xs text-proton-text hover:border-proton-accent/50 cursor-pointer"
              >
                {isKa ? 'გაუქმება' : 'Cancel'}
              </button>
            </div>
          </div>
        )}

        {/* Inline Incomplete Profile Publish Confirmation */}
        {confirmIncompletePublishOpen && !isPublished && (
          <div
            role="alertdialog"
            aria-label={isKa ? 'არასრული პროფილის გამოქვეყნება' : 'Publish minimal profile'}
            className="rounded-xl border border-proton-accent/40 bg-proton-accent/10 p-4 space-y-3"
          >
            <p className="text-xs sm:text-sm text-proton-text">
              {isKa
                ? 'პროფილს ჯერ არ აქვს შევსებული აღწერა (სათაური/ბიო) ან ჩართული საკონტაქტო არხი. მაინც გსურთ გამოქვეყნება?'
                : 'Your profile is missing a description (headline/bio) or an enabled contact link. Publish anyway?'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isSaving || permissionBlocked}
                onClick={() => persistProfile(true, 'publish')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-xs font-semibold disabled:opacity-45 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{isKa ? 'დიახ, გამოქვეყნება' : 'Yes, Publish Anyway'}</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmIncompletePublishOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-proton-border bg-proton-bg text-xs text-proton-text hover:border-proton-accent/50 cursor-pointer"
              >
                {isKa ? 'დამატება' : 'Keep Editing'}
              </button>
            </div>
          </div>
        )}

        {/* Inline Delete Profile Confirmation */}
        {confirmDeleteOpen && savedProfile && (
          <div
            role="alertdialog"
            aria-label={isKa ? 'პროფილის წაშლის დადასტურება' : 'Confirm profile deletion'}
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 space-y-3"
          >
            <p className="text-xs sm:text-sm text-proton-text">
              {isKa
                ? `დარწმუნებული ხართ, რომ გსურთ პროფესიული პროფილის წაშლა? /u/${savedProfile.handle} გვერდი სამუდამოდ წაიშლება და username @${savedProfile.handle} გათავისუფლდება სხვა მომხმარებლებისთვის. თქვენი ძირითადი PROTON ანგარიში უცვლელი დარჩება.`
                : `Are you sure you want to delete your professional profile? /u/${savedProfile.handle} will be permanently removed and username @${savedProfile.handle} will be released for others to use. Your main PROTON account will remain untouched.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isSaving || permissionBlocked}
                onClick={handleDeleteProfile}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                {savingAction === 'delete' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {savingAction === 'delete'
                    ? isKa
                      ? 'იშლება...'
                      : 'Deleting...'
                    : isKa
                      ? 'დიახ, წაშლა'
                      : 'Yes, Delete'}
                </span>
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setConfirmDeleteOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-proton-border bg-proton-bg text-xs text-proton-text hover:border-proton-accent/50 cursor-pointer"
              >
                {isKa ? 'გაუქმება' : 'Cancel'}
              </button>
            </div>
          </div>
        )}

        {/* Bottom action row */}
        <div className="space-y-2.5 pt-2 border-t border-proton-border/60">
          {permissionBlocked && (
            <p className="text-xs text-amber-300/90">
              {isKa
                ? 'შენახვა და გამოქვეყნება დროებით გამორთულია. გამოიყენეთ „წინასწარი ნახვა“ ლოკალური შედეგის სანახავად.'
                : 'Save and Publish are temporarily unavailable due to access restrictions. Use Preview Public Profile to review your local draft.'}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {!isPublished ? (
                <>
                  <button
                    type="button"
                    disabled={isSaving || permissionBlocked}
                    onClick={() => persistProfile(false, 'draft')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-proton-border bg-proton-bg hover:border-proton-accent/60 text-proton-text text-xs font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {savingAction === 'draft' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Save className="w-4 h-4" />
                    )}
                    <span>{isKa ? 'მონახაზად შენახვა' : 'Save as Draft'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSaving || permissionBlocked}
                    onClick={requestPublish}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-xs font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {savingAction === 'publish' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Globe className="w-4 h-4" />
                    )}
                    <span>{isKa ? 'პროფილის გამოქვეყნება' : 'Publish Profile'}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={isSaving || permissionBlocked}
                  onClick={() => persistProfile(true, 'draft')}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent text-xs font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  {savingAction === 'draft' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>{isKa ? 'ცვლილებების შენახვა' : 'Save Changes'}</span>
                </button>
              )}
            </div>

            {(isPublished || savedProfile) && (
              <div className="flex flex-wrap items-center gap-2.5">
                {isPublished && !confirmUnpublishOpen && (
                  <button
                    type="button"
                    disabled={isSaving || permissionBlocked}
                    onClick={() => {
                      setConfirmDeleteOpen(false);
                      setConfirmIncompletePublishOpen(false);
                      setConfirmUnpublishOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/15 text-xs font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <EyeOff className="w-4 h-4" />
                    <span>{isKa ? 'გამოქვეყნების გაუქმება' : 'Unpublish Profile'}</span>
                  </button>
                )}

                {savedProfile && !confirmDeleteOpen && (
                  <button
                    type="button"
                    disabled={isSaving || permissionBlocked}
                    onClick={() => {
                      setConfirmUnpublishOpen(false);
                      setConfirmIncompletePublishOpen(false);
                      setConfirmDeleteOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/15 text-xs font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{isKa ? 'პროფილის წაშლა' : 'Delete Profile'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* LIVE PREVIEW MODAL (REUSES PublicProfileView DIRECTLY) */}
      {isPreviewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isKa ? 'პროფილის წინასწარი ნახვა' : 'Public profile preview'}
          className="fixed inset-0 z-50 bg-proton-bg overflow-y-auto"
        >
          <PublicProfileView
            pathname={`/u/${previewProfile.handle}`}
            language={previewLang}
            onLanguageChange={setPreviewLang}
            currentUid={uid}
            previewProfile={previewProfile}
            onClosePreview={() => setIsPreviewOpen(false)}
            onNavigateHome={() => setIsPreviewOpen(false)}
            onOpenListing={() => setIsPreviewOpen(false)}
            onOpenMarket={() => {
              setIsPreviewOpen(false);
              if (!isDirty) {
                onOpenMarket?.();
              }
            }}
          />
        </div>
      )}
    </div>
  );
};

export default PublicProfileEditor;
