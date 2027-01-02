import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CameraOff,
  Contrast,
  Crop,
  Eye,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
  Sparkles,
  CheckCircle2,
  Trash2,
  AlertCircle,
  Zap,
  ChevronDown,
  ChevronUp,
  History,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase';
import { cn } from '../lib/utils';
import { translations } from '../translations';
import {
  MAGNIFIER_MAX_ZOOM,
  MAGNIFIER_MIN_ZOOM,
  MAGNIFIER_ZOOM_STEP,
  buildCameraConstraintAttempts,
  clampPanOffset,
  classifyCameraError,
  computeFrozenScale,
  computePinchZoom,
  computeZoomDistribution,
  getCameraErrorByCode,
  getHardwareZoomRange,
  getTouchDistance,
  stepZoom,
  getTorchCapability,
  setTorchEnabled,
  applyTapToFocus,
  isDuplicateExpiryCheck,
  evaluateExpiryConfirmation,
  EXPIRY_HIGH_CONFIDENCE_THRESHOLD,
  EXPIRY_MEDIUM_CONFIDENCE_THRESHOLD,
  EXPIRY_CLIENT_TIMEOUT_MS,
  classifyClientExpiryFetchError,
  createExpiryRequestLifecycle,
  formatExpiryHttpErrorMessage,
  type ExpiryConfirmationRejectionReason,
  type CameraErrorInfo,
  type HardwareZoomRange,
  type Point2D,
} from '../lib/magnifierUtils';
import {
  ADJUSTMENT_LIMITS,
  buildLiveVideoCssFilter,
  clampAdjustment,
  computeAiCropSourceRect,
  computeAiTargetDimensions,
  computeReadingAreaSourceRect,
  hasActiveEnhancements,
  optimizeAiImageForUpload,
  processPixelBuffer,
  resolveReadabilityParams,
  validateAiEncodedImageDataUrl,
  type ReadabilityAdjustments,
  type ReadabilityMode,
} from '../lib/magnifierImageProcessing';

export interface SavedExpiryCheck {
  id: string;
  expDate: string;
  confirmedAt: number;
  rawText: string;
}

export interface SmartMagnifierViewProps {
  language?: 'en' | 'ka';
  onConfirm?: (entry: SavedExpiryCheck) => void;
}

function getExpiryChecksStorageKey(uid?: string | null): string {
  return `proton_expiry_checks_${uid || 'guest'}`;
}

function loadSavedExpiryChecks(uid?: string | null): SavedExpiryCheck[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(getExpiryChecksStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedExpiryCheck =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.expDate === 'string' &&
        (typeof item.confirmedAt === 'number' || typeof item.confirmedAt === 'string') &&
        typeof item.rawText === 'string'
    );
  } catch {
    return [];
  }
}

function persistSavedExpiryChecks(uid: string | null | undefined, items: SavedExpiryCheck[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(getExpiryChecksStorageKey(uid), JSON.stringify(items));
  } catch {
    // Ignore storage quota/access errors
  }
}

export const SmartMagnifierView: React.FC<SmartMagnifierViewProps> = ({
  language = 'ka',
  onConfirm,
}) => {
  const t = translations[language].magnifier;
  const languageRef = useRef<'en' | 'ka'>(language);
  languageRef.current = language;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const frozenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const readingPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const hwZoomRafRef = useRef<number | null>(null);
  const pendingHwZoomRef = useRef<number | null>(null);
  const processRafRef = useRef<number | null>(null);
  const originalFrozenImageDataRef = useRef<ImageData | null>(null);
  const processedImageDataRef = useRef<ImageData | null>(null);
  const expiryRequestRef = useRef(createExpiryRequestLifecycle());
  const isFrozenRef = useRef<boolean>(false);
  const cameraSessionRef = useRef<number>(0);
  const torchToggleInFlightRef = useRef<boolean>(false);
  const isTorchOnRef = useRef<boolean>(false);

  // Gesture refs for pinch-to-zoom and frozen pan
  const pinchStateRef = useRef<{
    active: boolean;
    startDistance: number;
    startZoom: number;
  }>({ active: false, startDistance: 0, startZoom: 1 });

  const panGestureRef = useRef<{
    active: boolean;
    startPointer: Point2D;
    startOffset: Point2D;
  }>({ active: false, startPointer: { x: 0, y: 0 }, startOffset: { x: 0, y: 0 } });

  const [cameraStatus, setCameraStatus] = useState<'initializing' | 'ready' | 'error'>('initializing');
  const [cameraError, setCameraError] = useState<CameraErrorInfo | null>(null);

  const [zoom, setZoom] = useState<number>(MAGNIFIER_MIN_ZOOM);
  const [hwZoomRange, setHwZoomRange] = useState<HardwareZoomRange | null>(null);
  const [appliedHwZoom, setAppliedHwZoom] = useState<number | null>(null);
  const [isTorchSupported, setIsTorchSupported] = useState<boolean>(false);
  const [isTorchOn, setIsTorchOn] = useState<boolean>(false);
  const [isTorchUpdating, setIsTorchUpdating] = useState<boolean>(false);
  isTorchOnRef.current = isTorchOn;

  const [isFrozen, setIsFrozen] = useState<boolean>(false);
  isFrozenRef.current = isFrozen;
  const [frozenBaseHwZoom, setFrozenBaseHwZoom] = useState<number>(1);
  const [panOffset, setPanOffset] = useState<Point2D>({ x: 0, y: 0 });

  // Phase 1: Readability Modes, Manual Adjustments, Before/After & Reading Area
  const [readabilityMode, setReadabilityMode] = useState<ReadabilityMode>('normal');
  const [manualOverrides, setManualOverrides] = useState<Partial<ReadabilityAdjustments>>({});
  const [showAdjustments, setShowAdjustments] = useState<boolean>(false);
  const [showOriginalFrozen, setShowOriginalFrozen] = useState<boolean>(false);
  const [readingAreaActive, setReadingAreaActive] = useState<boolean>(false);

  // AI Expiry Recognition & Saved Checks State
  const [currentUid, setCurrentUid] = useState<string>(() => auth?.currentUser?.uid || 'guest');
  const [isAnalyzingExpiry, setIsAnalyzingExpiry] = useState(false);
  const [expiryError, setExpiryError] = useState<string | null>(null);
  const [aiExpiryResult, setAiExpiryResult] = useState<{
    detectedDate: string;
    dateType: string;
    confidence: number;
    originalText: string;
    explanation: string;
    needsConfirmation: boolean;
  } | null>(null);
  const [editableDate, setEditableDate] = useState('');
  const [manualVerificationChecked, setManualVerificationChecked] = useState(false);
  const [showExpiryModal, setShowExpiryModal] = useState(false);
  const [showSavedChecks, setShowSavedChecks] = useState(false);
  const [showModesMobile, setShowModesMobile] = useState(false);
  const [savedChecks, setSavedChecks] = useState<SavedExpiryCheck[]>(() =>
    loadSavedExpiryChecks(auth?.currentUser?.uid)
  );

  useEffect(() => {
    if (!auth || typeof onAuthStateChanged !== 'function') return;
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      const nextUid = user?.uid || 'guest';
      setCurrentUid(nextUid);
      setSavedChecks(loadSavedExpiryChecks(nextUid));
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const lifecycle = expiryRequestRef.current;
    return () => {
      lifecycle.cancel('unmount');
    };
  }, []);

  useEffect(() => {
    if (!showExpiryModal || !aiExpiryResult) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowExpiryModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showExpiryModal, aiExpiryResult]);

  const formatExpiryHttpError = useCallback(
    (status: number, serverBodyText: string): string => {
      const lang = languageRef.current;
      return formatExpiryHttpErrorMessage(
        status,
        serverBodyText,
        lang,
        translations[lang].magnifier
      );
    },
    []
  );

  const handleRecognizeExpiry = async () => {
    if (!isFrozen || !isFrozenRef.current) return;
    if (expiryRequestRef.current.isActive()) return;

    setExpiryError(null);

    if (!originalFrozenImageDataRef.current || !stageRef.current) {
      setExpiryError(t.errCropFailed);
      setShowExpiryModal(false);
      return;
    }

    const request = expiryRequestRef.current.start(EXPIRY_CLIENT_TIMEOUT_MS);
    if (!request) return;

    const canApplyUpdate = () =>
      isMountedRef.current &&
      isFrozenRef.current &&
      request.isCurrent() &&
      request.getAbortReason() === null;

    setIsAnalyzingExpiry(true);

    try {
      let token: string | undefined;
      try {
        token = await auth.currentUser?.getIdToken();
      } catch {
        token = undefined;
      }

      if (!canApplyUpdate()) return;

      if (!token) {
        setExpiryError(t.errSignInRequired);
        setShowExpiryModal(false);
        return;
      }

      const originalFrame = originalFrozenImageDataRef.current;
      const stage = stageRef.current;
      if (!originalFrame || !stage) {
        setExpiryError(t.errCropFailed);
        setShowExpiryModal(false);
        return;
      }

      const activeCropScale = computeFrozenScale(zoomRef.current, frozenBaseHwZoom);
      const cropRect = computeAiCropSourceRect(
        { width: stage.clientWidth, height: stage.clientHeight },
        { width: originalFrame.width, height: originalFrame.height },
        panOffsetRef.current,
        activeCropScale,
        readingAreaActive
      );

      if (!cropRect) {
        setExpiryError(t.errCropFailed);
        setShowExpiryModal(false);
        return;
      }

      const targetSize = computeAiTargetDimensions(cropRect);
      if (!targetSize) {
        setExpiryError(t.errCropFailed);
        setShowExpiryModal(false);
        return;
      }

      // Draw from the untouched original frame so visual preview filters (invert, high_contrast, sharp_text)
      // never distort characters or degrade AI recognition accuracy.
      const sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = originalFrame.width;
      sourceCanvas.height = originalFrame.height;
      const sourceCtx = sourceCanvas.getContext('2d');
      if (!sourceCtx) {
        setExpiryError(t.errCropFailed);
        setShowExpiryModal(false);
        return;
      }
      sourceCtx.putImageData(originalFrame, 0, 0);

      const cropCanvas = document.createElement('canvas');
      const cropCtx = cropCanvas.getContext('2d');
      if (!cropCtx) {
        setExpiryError(t.errCropFailed);
        setShowExpiryModal(false);
        return;
      }

      // Encode directly from sourceCanvas using EXP-02 cropRect so any fallback downscale
      // preserves exact coordinates and avoids double-resampling blur on printed digits.
      const optimized = optimizeAiImageForUpload(targetSize, (width, height, quality) => {
        cropCanvas.width = width;
        cropCanvas.height = height;
        cropCtx.imageSmoothingEnabled = true;
        cropCtx.imageSmoothingQuality = 'high';
        cropCtx.drawImage(
          sourceCanvas,
          cropRect.sx,
          cropRect.sy,
          cropRect.sw,
          cropRect.sh,
          0,
          0,
          width,
          height
        );
        return cropCanvas.toDataURL('image/jpeg', quality);
      });

      if (!optimized.ok) {
        setExpiryError(
          optimized.reason === 'payload_too_large'
            ? t.errImageTooLarge
            : t.errCropFailed
        );
        setShowExpiryModal(false);
        return;
      }

      const base64 = optimized.result.dataUrl;
      if (!validateAiEncodedImageDataUrl(base64)) {
        setExpiryError(t.errCropFailed);
        setShowExpiryModal(false);
        return;
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      };

      try {
        const savedAi = localStorage.getItem('proton_ai_settings');
        if (savedAi) {
          const parsedAi = JSON.parse(savedAi);
          if (parsedAi && typeof parsedAi.customApiKey === 'string' && parsedAi.customApiKey.trim()) {
            headers['x-custom-api-key'] = parsedAi.customApiKey.trim();
          }
        }
      } catch {
        // Ignore malformed local AI settings
      }

      const payloadBody = JSON.stringify({
        imageBase64: base64,
        language: language === 'ka' ? 'ka' : 'en',
      });

      let resp = await fetch('/api/gemini/analyze-expiry', {
        method: 'POST',
        headers,
        body: payloadBody,
        signal: request.signal,
      });

      if (!canApplyUpdate()) return;

      if (resp.status === 401 && auth.currentUser) {
        try {
          const refreshedToken = await auth.currentUser.getIdToken(true);
          if (!canApplyUpdate()) return;
          if (refreshedToken) {
            headers['Authorization'] = `Bearer ${refreshedToken}`;
            resp = await fetch('/api/gemini/analyze-expiry', {
              method: 'POST',
              headers,
              body: payloadBody,
              signal: request.signal,
            });
            if (!canApplyUpdate()) return;
          }
        } catch (retryErr) {
          if (request.getAbortReason() === 'timeout') {
            throw retryErr;
          }
          if (!canApplyUpdate()) return;
          // Keep original 401 response for user-facing error handling
        }
      }

      if (!resp.ok) {
        const errBodyText = await resp.text().catch(() => '');
        if (!canApplyUpdate()) return;
        throw new Error(formatExpiryHttpError(resp.status, errBodyText));
      }

      const data = await resp.json();
      if (!canApplyUpdate()) return;

      setExpiryError(null);
      setAiExpiryResult(data);
      setEditableDate(data.detectedDate || '');
      setManualVerificationChecked(false);
      setShowExpiryModal(true);
    } catch (err: any) {
      const errorKind = classifyClientExpiryFetchError(err, request.getAbortReason());
      if (errorKind === 'cancelled') {
        return;
      }
      if (!isMountedRef.current || !isFrozenRef.current || !request.isCurrent()) {
        return;
      }
      if (errorKind === 'timeout') {
        setExpiryError(translations[languageRef.current].magnifier.errAnalysisTimeout);
        setShowExpiryModal(false);
        return;
      }
      const fallbackMsg = t.errAnalysisFallback.replace(
        '{message}',
        err?.message || t.errNetwork
      );
      setExpiryError(err?.message || fallbackMsg);
      setShowExpiryModal(false);
    } finally {
      const wasCurrent = request.isCurrent();
      request.finish();
      if (wasCurrent && isMountedRef.current) {
        setIsAnalyzingExpiry(false);
      }
    }
  };

  const getConfirmationErrorMessage = (reason: ExpiryConfirmationRejectionReason): string => {
    switch (reason) {
      case 'ambiguous_date':
        return t.errConfirmAmbiguous;
      case 'mfg_date':
        return t.errConfirmMfg;
      case 'unsupported_date_type':
        return t.errConfirmUnsupportedType;
      case 'empty_detected_date':
      case 'invalid_detected_date':
      case 'missing_result':
        return t.errConfirmInvalidDetectedDate;
      case 'empty_date':
        return t.errDateRequired;
      case 'invalid_date':
        return t.errDateInvalid;
      case 'low_confidence':
      case 'needs_confirmation':
        return t.errConfirmVerificationRequired;
    }
  };

  const confirmationEvaluation = evaluateExpiryConfirmation(
    aiExpiryResult,
    editableDate,
    manualVerificationChecked
  );

  const handleConfirmExpiry = () => {
    // Re-validate authoritatively on every invocation (never trust UI button state alone)
    const check = evaluateExpiryConfirmation(
      aiExpiryResult,
      editableDate,
      manualVerificationChecked
    );
    if (!check.canConfirm) {
      setExpiryError(getConfirmationErrorMessage(check.reason));
      return;
    }

    const uid = auth.currentUser?.uid || currentUid || 'guest';
    const existingChecks = loadSavedExpiryChecks(uid);
    const rawText = aiExpiryResult?.originalText || '';

    if (isDuplicateExpiryCheck(existingChecks, { expDate: check.value, rawText })) {
      setExpiryError(t.errDuplicateEntry);
      return;
    }

    const entry: SavedExpiryCheck = {
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      expDate: check.value,
      confirmedAt: Date.now(),
      rawText,
    };

    const nextChecks = [entry, ...existingChecks];
    persistSavedExpiryChecks(uid, nextChecks);
    setSavedChecks(nextChecks);
    setExpiryError(null);
    setManualVerificationChecked(false);
    onConfirm?.(entry);
    setShowExpiryModal(false);
  };

  const handleDeleteSavedCheck = (id: string) => {
    const uid = auth.currentUser?.uid || currentUid || 'guest';
    const nextChecks = savedChecks.filter((item) => item.id !== id);
    persistSavedExpiryChecks(uid, nextChecks);
    setSavedChecks(nextChecks);
  };

  const handleClearSavedChecks = () => {
    const uid = auth.currentUser?.uid || currentUid || 'guest';
    persistSavedExpiryChecks(uid, []);
    setSavedChecks([]);
  };

  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;
  const panOffsetRef = useRef<Point2D>(panOffset);
  panOffsetRef.current = panOffset;

  const turnOffTorchBestEffort = useCallback((track: MediaStreamTrack | null) => {
    if (!track || track.readyState !== 'live') return;
    try {
      if (getTorchCapability(track)) {
        void setTorchEnabled(track, false).catch(() => {});
      }
    } catch {
      // Never block camera teardown or state transitions
    }
  }, []);

  const stopCameraStream = useCallback(() => {
    cameraSessionRef.current += 1;
    torchToggleInFlightRef.current = false;

    if (hwZoomRafRef.current !== null) {
      cancelAnimationFrame(hwZoomRafRef.current);
      hwZoomRafRef.current = null;
    }
    if (processRafRef.current !== null) {
      cancelAnimationFrame(processRafRef.current);
      processRafRef.current = null;
    }
    pendingHwZoomRef.current = null;
    originalFrozenImageDataRef.current = null;
    processedImageDataRef.current = null;

    if (videoTrackRef.current && isTorchOnRef.current) {
      turnOffTorchBestEffort(videoTrackRef.current);
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.onended = null;
          track.stop();
        } catch {
          // Ignore track stop failures on teardown
        }
      });
      streamRef.current = null;
    }

    videoTrackRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    isTorchOnRef.current = false;
    if (isMountedRef.current) {
      setIsTorchOn(false);
      setIsTorchSupported(false);
      setIsTorchUpdating(false);
    }
  }, [turnOffTorchBestEffort]);

  const applyHardwareZoom = useCallback((targetHwZoom: number) => {
    const track = videoTrackRef.current;
    if (!track || track.readyState !== 'live' || typeof track.applyConstraints !== 'function') {
      return;
    }

    pendingHwZoomRef.current = targetHwZoom;
    if (hwZoomRafRef.current !== null) return;

    hwZoomRafRef.current = requestAnimationFrame(async () => {
      hwZoomRafRef.current = null;
      const nextHw = pendingHwZoomRef.current;
      pendingHwZoomRef.current = null;
      const activeTrack = videoTrackRef.current;
      if (nextHw === null || !activeTrack || activeTrack.readyState !== 'live') return;

      try {
        await activeTrack.applyConstraints({
          advanced: [{ zoom: nextHw } as MediaTrackConstraintSet],
        });
        if (isMountedRef.current) {
          setAppliedHwZoom(nextHw);
        }
      } catch {
        // Device rejected live zoom constraint; fallback to digital scaling gracefully
        if (isMountedRef.current) {
          setHwZoomRange(null);
          setAppliedHwZoom(null);
        }
      }
    });
  }, []);

  const startCamera = useCallback(async () => {
    stopCameraStream();
    if (!isMountedRef.current) return;
    const sessionId = cameraSessionRef.current;

    setCameraStatus('initializing');
    setCameraError(null);
    setIsFrozen(false);
    setPanOffset({ x: 0, y: 0 });
    setZoom(MAGNIFIER_MIN_ZOOM);
    setAppliedHwZoom(null);
    setHwZoomRange(null);
    isTorchOnRef.current = false;
    setIsTorchOn(false);
    setIsTorchSupported(false);
    setIsTorchUpdating(false);

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setCameraStatus('error');
      setCameraError(classifyCameraError(null, languageRef.current, false));
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('error');
      setCameraError(classifyCameraError({ name: 'UnsupportedMediaDevices' }, languageRef.current, true));
      return;
    }

    const attempts = buildCameraConstraintAttempts();
    let acquiredStream: MediaStream | null = null;
    let lastError: unknown = null;

    for (const constraints of attempts) {
      try {
        acquiredStream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err: any) {
        lastError = err;
        // Stop immediately on permission denial or no-camera errors instead of retrying fallback constraints
        if (
          err?.name === 'NotAllowedError' ||
          err?.name === 'PermissionDeniedError' ||
          err?.name === 'NotFoundError' ||
          err?.name === 'DevicesNotFoundError'
        ) {
          break;
        }
      }
    }

    if (!isMountedRef.current || sessionId !== cameraSessionRef.current) {
      if (acquiredStream) {
        acquiredStream.getTracks().forEach((t) => t.stop());
      }
      return;
    }

    if (!acquiredStream) {
      setCameraStatus('error');
      setCameraError(classifyCameraError(lastError, languageRef.current, true));
      return;
    }

    streamRef.current = acquiredStream;
    const primaryTrack = acquiredStream.getVideoTracks()[0] || null;
    videoTrackRef.current = primaryTrack;

    if (primaryTrack) {
      primaryTrack.onended = () => {
        if (!isMountedRef.current || sessionId !== cameraSessionRef.current) return;
        isTorchOnRef.current = false;
        setIsTorchOn(false);
        setIsTorchSupported(false);
        // Only surface an error if user isn't currently inspecting a frozen frame
        setIsFrozen((currentlyFrozen) => {
          if (!currentlyFrozen) {
            setCameraStatus('error');
            setCameraError(getCameraErrorByCode('stream_ended', languageRef.current));
          }
          return currentlyFrozen;
        });
      };

      try {
        const capabilities = typeof primaryTrack.getCapabilities === 'function'
          ? primaryTrack.getCapabilities()
          : null;
        const detectedHwRange = getHardwareZoomRange(capabilities);
        setHwZoomRange(detectedHwRange);
        if (detectedHwRange) {
          const initialHw = Math.min(detectedHwRange.max, Math.max(detectedHwRange.min, 1));
          setAppliedHwZoom(initialHw);
        }
      } catch {
        setHwZoomRange(null);
      }

      try {
        setIsTorchSupported(getTorchCapability(primaryTrack));
        isTorchOnRef.current = false;
        setIsTorchOn(false);
      } catch {
        setIsTorchSupported(false);
        isTorchOnRef.current = false;
        setIsTorchOn(false);
      }
    }

    const videoEl = videoRef.current;
    if (videoEl) {
      videoEl.srcObject = acquiredStream;
      try {
        await videoEl.play();
      } catch {
        // AutoPlay promise can fail briefly while element mounts; muted+playsInline recovers cleanly
      }
    }

    if (isMountedRef.current && sessionId === cameraSessionRef.current) {
      setCameraStatus('ready');
    }
  }, [stopCameraStream]);

  useEffect(() => {
    isMountedRef.current = true;
    startCamera();

    return () => {
      isMountedRef.current = false;
      stopCameraStream();
    };
  }, [startCamera, stopCameraStream]);

  // Synchronize live zoom changes with camera hardware zoom when live (not frozen)
  const zoomDist = useMemo(
    () => computeZoomDistribution(zoom, hwZoomRange),
    [zoom, hwZoomRange]
  );

  useEffect(() => {
    if (cameraStatus !== 'ready' || isFrozen) return;
    if (zoomDist.hardwareZoom !== null) {
      applyHardwareZoom(zoomDist.hardwareZoom);
    }
  }, [applyHardwareZoom, cameraStatus, isFrozen, zoomDist.hardwareZoom]);

  // Keep error messages synchronized if language toggles without restarting the camera
  useEffect(() => {
    setCameraError((prev) => (prev ? getCameraErrorByCode(prev.code, language) : null));
  }, [language]);

  const effectiveLiveScale = useMemo(() => {
    if (hwZoomRange && appliedHwZoom && appliedHwZoom > 0) {
      return Math.max(1, Math.round((zoom / appliedHwZoom) * 1000) / 1000);
    }
    return zoomDist.digitalScale;
  }, [appliedHwZoom, hwZoomRange, zoom, zoomDist.digitalScale]);

  const effectiveFrozenScale = useMemo(
    () => computeFrozenScale(zoom, frozenBaseHwZoom),
    [frozenBaseHwZoom, zoom]
  );

  const activeScale = isFrozen ? effectiveFrozenScale : effectiveLiveScale;
  const activeMinZoom = isFrozen
    ? Math.max(MAGNIFIER_MIN_ZOOM, frozenBaseHwZoom)
    : MAGNIFIER_MIN_ZOOM;

  const resolvedParams = useMemo(
    () => resolveReadabilityParams(readabilityMode, manualOverrides),
    [manualOverrides, readabilityMode]
  );

  const enhancementsActive = useMemo(
    () => hasActiveEnhancements(resolvedParams),
    [resolvedParams]
  );

  const liveVideoCssFilter = useMemo(
    () => buildLiveVideoCssFilter(resolvedParams),
    [resolvedParams]
  );

  const manualOverrideCount = Object.keys(manualOverrides).length;

  const renderReadingAreaCrop = useCallback(
    (sourceCanvas: HTMLCanvasElement, scaleValue: number, pan: Point2D) => {
      const previewCanvas = readingPreviewCanvasRef.current;
      const stage = stageRef.current;
      if (!previewCanvas || !stage || !readingAreaActive) return;

      const rect = computeReadingAreaSourceRect(
        { width: stage.clientWidth, height: stage.clientHeight },
        { width: sourceCanvas.width, height: sourceCanvas.height },
        pan,
        scaleValue
      );
      if (!rect) return;

      const targetW = 280;
      const targetH = 92;
      if (previewCanvas.width !== targetW) previewCanvas.width = targetW;
      if (previewCanvas.height !== targetH) previewCanvas.height = targetH;

      const previewCtx = previewCanvas.getContext('2d');
      if (!previewCtx) return;

      previewCtx.clearRect(0, 0, targetW, targetH);
      previewCtx.imageSmoothingEnabled = true;

      const fitScale = Math.min(targetW / rect.sw, targetH / rect.sh);
      const drawW = rect.sw * fitScale;
      const drawH = rect.sh * fitScale;
      const drawX = (targetW - drawW) / 2;
      const drawY = (targetH - drawH) / 2;
      previewCtx.drawImage(sourceCanvas, rect.sx, rect.sy, rect.sw, rect.sh, drawX, drawY, drawW, drawH);
    },
    [readingAreaActive]
  );

  const applyFrozenFrameProcessing = useCallback(() => {
    const original = originalFrozenImageDataRef.current;
    const canvas = frozenCanvasRef.current;
    if (!original || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (showOriginalFrozen || !enhancementsActive) {
      ctx.putImageData(original, 0, 0);
    } else {
      const processedBytes = processPixelBuffer(
        original.data,
        original.width,
        original.height,
        resolvedParams
      );
      let outImg = processedImageDataRef.current;
      if (!outImg || outImg.width !== original.width || outImg.height !== original.height) {
        outImg = new ImageData(original.width, original.height);
        processedImageDataRef.current = outImg;
      }
      outImg.data.set(processedBytes);
      ctx.putImageData(outImg, 0, 0);
    }

    if (readingAreaActive) {
      renderReadingAreaCrop(canvas, effectiveFrozenScale, panOffsetRef.current);
    }
  }, [
    effectiveFrozenScale,
    enhancementsActive,
    readingAreaActive,
    renderReadingAreaCrop,
    resolvedParams,
    showOriginalFrozen,
  ]);

  // Re-process frozen canvas cleanly from the preserved original ImageData whenever mode/sliders/compare change
  useEffect(() => {
    if (!isFrozen || !originalFrozenImageDataRef.current) return;

    if (processRafRef.current !== null) {
      cancelAnimationFrame(processRafRef.current);
    }
    processRafRef.current = requestAnimationFrame(() => {
      processRafRef.current = null;
      applyFrozenFrameProcessing();
    });

    return () => {
      if (processRafRef.current !== null) {
        cancelAnimationFrame(processRafRef.current);
        processRafRef.current = null;
      }
    };
  }, [applyFrozenFrameProcessing, isFrozen, panOffset]);

  // Keep Reading Area preview aligned when the stage resizes (e.g. window resize or desktop drawer toggle)
  useEffect(() => {
    if (!isFrozen || !readingAreaActive) return;
    const stage = stageRef.current;
    const canvas = frozenCanvasRef.current;
    if (!stage || !canvas || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      renderReadingAreaCrop(canvas, effectiveFrozenScale, panOffsetRef.current);
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [effectiveFrozenScale, isFrozen, readingAreaActive, renderReadingAreaCrop]);

  // Keep pan offset within bounds whenever zoom or mode changes
  useEffect(() => {
    if (!isFrozen || activeScale <= 1) {
      if (panOffset.x !== 0 || panOffset.y !== 0) {
        setPanOffset({ x: 0, y: 0 });
      }
      return;
    }
    const stage = stageRef.current;
    if (!stage) return;
    setPanOffset((prev) =>
      clampPanOffset(prev, activeScale, {
        width: stage.clientWidth,
        height: stage.clientHeight,
      })
    );
  }, [activeScale, isFrozen]);

  const handleTorchToggle = useCallback(async () => {
    if (cameraStatus !== 'ready' || isFrozen || isFrozenRef.current) return;
    if (torchToggleInFlightRef.current) return;

    const track = videoTrackRef.current;
    if (!track || track.readyState !== 'live' || !isTorchSupported) return;

    const nextEnabled = !isTorchOnRef.current;
    const sessionId = cameraSessionRef.current;
    torchToggleInFlightRef.current = true;
    setIsTorchUpdating(true);

    try {
      const applied = await setTorchEnabled(track, nextEnabled);
      const isStale =
        !isMountedRef.current ||
        sessionId !== cameraSessionRef.current ||
        videoTrackRef.current !== track ||
        isFrozenRef.current;

      if (isStale) {
        if (applied && nextEnabled && track.readyState === 'live') {
          try {
            void setTorchEnabled(track, false).catch(() => {});
          } catch {
            // Ignore teardown failures
          }
        }
        return;
      }

      if (applied) {
        isTorchOnRef.current = nextEnabled;
        setIsTorchOn(nextEnabled);
      }
    } finally {
      if (sessionId === cameraSessionRef.current) {
        torchToggleInFlightRef.current = false;
      }
      if (isMountedRef.current && sessionId === cameraSessionRef.current) {
        setIsTorchUpdating(false);
      }
    }
  }, [cameraStatus, isFrozen, isTorchSupported]);

  const handleFreezeToggle = useCallback(async () => {
    if (cameraStatus !== 'ready' && !isFrozen) return;

    if (!isFrozen) {
      const video = videoRef.current;
      const canvas = frozenCanvasRef.current;
      if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
        return;
      }

      if (isTorchOnRef.current) {
        turnOffTorchBestEffort(videoTrackRef.current);
      }
      isTorchOnRef.current = false;
      setIsTorchOn(false);

      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const rawImageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      originalFrozenImageDataRef.current = rawImageData;
      processedImageDataRef.current = null;

      // Record the magnification already baked into the frozen video frame
      const bakedZoom = hwZoomRange && appliedHwZoom ? appliedHwZoom : 1;
      setFrozenBaseHwZoom(bakedZoom);
      setPanOffset({ x: 0, y: 0 });
      setShowOriginalFrozen(false);
      if (enhancementsActive) {
        const processedBytes = processPixelBuffer(
          rawImageData.data,
          rawImageData.width,
          rawImageData.height,
          resolvedParams
        );
        const outImg = new ImageData(rawImageData.width, rawImageData.height);
        outImg.data.set(processedBytes);
        processedImageDataRef.current = outImg;
        ctx.putImageData(outImg, 0, 0);
      }
      setIsFrozen(true);
    } else {
      if (expiryRequestRef.current.cancel('resume')) {
        setIsAnalyzingExpiry(false);
      }
      if (isTorchOnRef.current) {
        turnOffTorchBestEffort(videoTrackRef.current);
      }
      isTorchOnRef.current = false;
      setIsTorchOn(false);
      originalFrozenImageDataRef.current = null;
      processedImageDataRef.current = null;
      setShowOriginalFrozen(false);
      setIsFrozen(false);
      setPanOffset({ x: 0, y: 0 });

      // Ensure video resumes cleanly (or restart camera if OS ended track while paused)
      const track = videoTrackRef.current;
      if (!track || track.readyState !== 'live') {
        await startCamera();
        return;
      }

      setIsTorchSupported(getTorchCapability(track));

      const video = videoRef.current;
      if (video && video.paused) {
        try {
          await video.play();
        } catch {
          await startCamera();
        }
      }
    }
  }, [appliedHwZoom, cameraStatus, enhancementsActive, hwZoomRange, isFrozen, resolvedParams, startCamera, turnOffTorchBestEffort]);

  const handleZoomIn = useCallback(() => {
    setZoom((prev) => stepZoom(prev, MAGNIFIER_ZOOM_STEP, activeMinZoom));
  }, [activeMinZoom]);

  const handleZoomOut = useCallback(() => {
    setZoom((prev) => stepZoom(prev, -MAGNIFIER_ZOOM_STEP, activeMinZoom));
  }, [activeMinZoom]);

  const handleResetZoom = useCallback(() => {
    setZoom(activeMinZoom);
    setPanOffset({ x: 0, y: 0 });
  }, [activeMinZoom]);

  const handleSelectMode = useCallback((mode: ReadabilityMode) => {
    setShowOriginalFrozen(false);
    setReadabilityMode((prev) => (mode !== 'normal' && prev === mode ? 'normal' : mode));
  }, []);

  const handleAdjustmentChange = useCallback(
    <K extends keyof ReadabilityAdjustments>(key: K, rawValue: number) => {
      setShowOriginalFrozen(false);
      setManualOverrides((prev) => ({
        ...prev,
        [key]: clampAdjustment(key, rawValue),
      }));
    },
    []
  );

  const handleResetSingleAdjustment = useCallback((key: keyof ReadabilityAdjustments) => {
    setShowOriginalFrozen(false);
    setManualOverrides((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const handleResetAllAdjustments = useCallback(() => {
    setShowOriginalFrozen(false);
    setManualOverrides({});
  }, []);

  // Touch handlers: two-finger pinch-to-zoom + 1-finger pan when frozen & zoomed
  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (cameraStatus !== 'ready' && !isFrozen) return;

      if (e.touches.length === 2) {
        panGestureRef.current.active = false;
        pinchStateRef.current = {
          active: true,
          startDistance: getTouchDistance(e.touches[0], e.touches[1]),
          startZoom: zoomRef.current,
        };
      } else if (e.touches.length === 1 && isFrozen && effectiveFrozenScale > 1) {
        pinchStateRef.current.active = false;
        panGestureRef.current = {
          active: true,
          startPointer: { x: e.touches[0].clientX, y: e.touches[0].clientY },
          startOffset: panOffsetRef.current,
        };
      }
    },
    [cameraStatus, effectiveFrozenScale, isFrozen]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (pinchStateRef.current.active && e.touches.length === 2) {
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        const nextZoom = computePinchZoom(
          pinchStateRef.current.startZoom,
          pinchStateRef.current.startDistance,
          dist,
          activeMinZoom
        );
        setZoom(nextZoom);
        return;
      }

      if (panGestureRef.current.active && e.touches.length === 1 && isFrozen && effectiveFrozenScale > 1) {
        const stage = stageRef.current;
        if (!stage) return;
        const dx = e.touches[0].clientX - panGestureRef.current.startPointer.x;
        const dy = e.touches[0].clientY - panGestureRef.current.startPointer.y;
        const clamped = clampPanOffset(
          {
            x: panGestureRef.current.startOffset.x + dx,
            y: panGestureRef.current.startOffset.y + dy,
          },
          effectiveFrozenScale,
          { width: stage.clientWidth, height: stage.clientHeight }
        );
        setPanOffset(clamped);
      }
    },
    [activeMinZoom, effectiveFrozenScale, isFrozen]
  );

  const handleTouchEndOrCancel = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStateRef.current.active = false;
    }
    if (e.touches.length === 0) {
      panGestureRef.current.active = false;
    }
  }, []);

  // Mouse / pointer drag pan support on desktop when frozen and zoomed in
  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'touch') return;
      if (!isFrozen || effectiveFrozenScale <= 1) return;
      panGestureRef.current = {
        active: true,
        startPointer: { x: e.clientX, y: e.clientY },
        startOffset: panOffsetRef.current,
      };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    [effectiveFrozenScale, isFrozen]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'touch' || !panGestureRef.current.active || !isFrozen) return;
      const stage = stageRef.current;
      if (!stage) return;
      const dx = e.clientX - panGestureRef.current.startPointer.x;
      const dy = e.clientY - panGestureRef.current.startPointer.y;
      setPanOffset(
        clampPanOffset(
          {
            x: panGestureRef.current.startOffset.x + dx,
            y: panGestureRef.current.startOffset.y + dy,
          },
          effectiveFrozenScale,
          { width: stage.clientWidth, height: stage.clientHeight }
        )
      );
    },
    [effectiveFrozenScale, isFrozen]
  );

  const handlePointerUpOrCancel = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    panGestureRef.current.active = false;
  }, []);

  const zoomDisplay = `${zoom.toFixed(1)}×`;
  const controlsDisabled = cameraStatus !== 'ready' && !isFrozen;
  const canZoomOut = isFrozen ? effectiveFrozenScale > 1 : zoom > MAGNIFIER_MIN_ZOOM;
  const canResetZoom = isFrozen
    ? effectiveFrozenScale > 1 || panOffset.x !== 0 || panOffset.y !== 0
    : zoom > MAGNIFIER_MIN_ZOOM || panOffset.x !== 0 || panOffset.y !== 0;

  const quickModes: Array<{ id: ReadabilityMode; label: string }> = [
    { id: 'normal', label: t.modeNormal },
    { id: 'high_contrast', label: t.modeHighContrast },
    { id: 'grayscale', label: t.modeGrayscale },
    { id: 'invert', label: t.modeInvert },
    { id: 'sharp_text', label: t.modeSharpText },
  ];

  const activeModeLabel =
    readabilityMode === 'smart_readability'
      ? t.smartReadability
      : quickModes.find((m) => m.id === readabilityMode)?.label ?? t.modeNormal;

  const toggleSavedChecks = () => {
    setShowSavedChecks((prev) => {
      const next = !prev;
      if (next && typeof window !== 'undefined' && window.innerWidth < 1024) {
        setShowAdjustments(false);
      }
      return next;
    });
  };

  const renderAiRecognizeButton = (className: string) => (
    <button
      type="button"
      onClick={handleRecognizeExpiry}
      disabled={isAnalyzingExpiry || controlsDisabled}
      className={cn(
        'h-11 sm:h-12 min-h-[44px] px-3 sm:px-4 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 sm:gap-2 shadow-lg transition-all active:scale-95 cursor-pointer disabled:opacity-50',
        className
      )}
    >
      {isAnalyzingExpiry ? (
        <>
          <Loader2 size={17} className="animate-spin shrink-0" />
          <span className="truncate">{t.aiAnalyzingDate}</span>
        </>
      ) : (
        <>
          <Sparkles size={17} className="shrink-0" />
          <span className="truncate">{t.recognizeExpiry}</span>
        </>
      )}
    </button>
  );

  const formatDateTypeLabel = (rawType: string): string => {
    switch (String(rawType || '').trim().toUpperCase()) {
      case 'EXP':
        return t.dateTypeExp;
      case 'MFG':
        return t.dateTypeMfg;
      case 'BB':
      case 'BBE':
        return t.dateTypeBb;
      case 'AMBIGUOUS':
        return t.dateTypeAmbiguous;
      case 'OTHER':
      default:
        return t.dateTypeOther;
    }
  };

  const renderSavedChecksList = () => (
    <>
      {savedChecks.length === 0 ? (
        <p className="text-[11px] text-proton-muted leading-snug py-2">
          {t.savedChecksEmpty}
        </p>
      ) : (
        <ul className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
          {savedChecks.map((check) => {
            let formattedTime = '';
            try {
              formattedTime = new Date(check.confirmedAt).toLocaleString(
                t.locale,
                { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
              );
            } catch {
              formattedTime = '';
            }
            return (
              <li
                key={check.id}
                className="flex items-center justify-between gap-2 bg-proton-bg border border-proton-border rounded-xl px-3 py-1.5"
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs sm:text-sm font-bold text-proton-text">
                      {check.expDate}
                    </span>
                    {formattedTime && (
                      <span className="text-[11px] text-proton-muted">
                        {formattedTime}
                      </span>
                    )}
                  </div>
                  {check.rawText && (
                    <span className="text-[11px] font-mono text-proton-muted truncate">
                      {check.rawText}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteSavedCheck(check.id)}
                  aria-label={t.deleteEntry}
                  title={t.deleteEntry}
                  className="min-w-[44px] min-h-[44px] rounded-xl border border-proton-border hover:border-rose-500/40 text-proton-muted hover:text-rose-500 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                >
                  <Trash2 size={15} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );

  return (
    <section
      aria-label={t.title}
      className="flex flex-col lg:flex-row h-full w-full min-h-0 bg-proton-bg text-proton-text overflow-hidden select-none"
    >
      <h1 className="sr-only">{t.title}</h1>

      {/* Primary Camera Workspace Column */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {/* Main Camera Preview Stage + Floating Bottom Sheet Wrapper */}
        <div className="relative flex-1 min-h-0 w-full flex flex-col overflow-hidden">
        <div
          ref={stageRef}
          aria-label={t.cameraPreview}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEndOrCancel}
          onTouchCancel={handleTouchEndOrCancel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
          className={cn(
            'relative flex-1 min-h-0 w-full bg-black overflow-hidden touch-none flex items-center justify-center',
            isFrozen && effectiveFrozenScale > 1 ? 'cursor-grab active:cursor-grabbing' : ''
          )}
        >
          {/* Live Camera Video */}
          <video
            ref={videoRef}
            aria-label={t.cameraPreview}
            playsInline
            muted
            autoPlay
            className={cn(
              'w-full h-full object-cover transition-transform duration-100 ease-out origin-center pointer-events-none',
              isFrozen ? 'hidden' : 'block',
              cameraStatus !== 'ready' ? 'opacity-0' : 'opacity-100'
            )}
            style={{
              transform: !isFrozen ? `scale(${effectiveLiveScale})` : undefined,
              filter: !isFrozen ? liveVideoCssFilter : undefined,
            }}
          />

          {/* Frozen High-Resolution Frame Canvas */}
          <canvas
            ref={frozenCanvasRef}
            aria-label={t.freezeFrame}
            className={cn(
              'w-full h-full object-cover origin-center pointer-events-none',
              isFrozen ? 'block' : 'hidden'
            )}
            style={{
              transform: isFrozen
                ? `translate3d(${panOffset.x}px, ${panOffset.y}px, 0) scale(${effectiveFrozenScale})`
                : undefined,
            }}
          />

          {/* Subtle Aiming Guide or Focused Reading Area Mask */}
          {(cameraStatus === 'ready' || isFrozen) && readingAreaActive ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
            >
              <div className="w-[76%] max-w-[300px] h-[22%] min-h-[56px] max-h-[120px] shrink-0 relative rounded-xl border-2 border-proton-accent shadow-[0_0_0_9999px_rgba(0,0,0,0.58)]">
                <span className="absolute -top-0.5 -left-0.5 w-4 h-4 border-t-2 border-l-2 border-white rounded-tl-md" />
                <span className="absolute -top-0.5 -right-0.5 w-4 h-4 border-t-2 border-r-2 border-white rounded-tr-md" />
                <span className="absolute -bottom-0.5 -left-0.5 w-4 h-4 border-b-2 border-l-2 border-white rounded-bl-md" />
                <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 border-b-2 border-r-2 border-white rounded-br-md" />
              </div>
            </div>
          ) : (
            cameraStatus === 'ready' && !isFrozen && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center p-8"
              >
                <div className="w-full max-w-[260px] aspect-[16/10] relative">
                  <span className="absolute top-0 left-0 w-5 h-5 border-t-2 border-l-2 border-white/55 rounded-tl-md" />
                  <span className="absolute top-0 right-0 w-5 h-5 border-t-2 border-r-2 border-white/55 rounded-tr-md" />
                  <span className="absolute bottom-0 left-0 w-5 h-5 border-b-2 border-l-2 border-white/55 rounded-bl-md" />
                  <span className="absolute bottom-0 right-0 w-5 h-5 border-b-2 border-r-2 border-white/55 rounded-br-md" />
                </div>
              </div>
            )
          )}

          {/* Top Stage Overlay: Live/Frozen Status, Compact Original/Enhanced Switch & Contextual Hint */}
          {(cameraStatus === 'ready' || isFrozen) && (
            <div className="pointer-events-none absolute top-2.5 inset-x-3 z-10 flex flex-col items-center gap-1.5">
              <div className="w-full max-w-4xl mx-auto flex items-center justify-between gap-2">
                {/* Stream / Frozen State Pill (dark scrim for reliable contrast across all themes) */}
                <div
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] sm:text-xs font-mono backdrop-blur-md shadow-sm',
                    isFrozen
                      ? 'bg-amber-950/90 border-amber-400/50 text-amber-100 font-semibold'
                      : 'bg-slate-950/80 border-white/15 text-slate-100 font-medium'
                  )}
                >
                  <span
                    className={cn(
                      'w-2 h-2 rounded-full shrink-0',
                      isFrozen ? 'bg-amber-400' : 'bg-emerald-400 animate-pulse'
                    )}
                  />
                  <span>{isFrozen ? t.frozen : t.liveCamera}</span>
                </div>

                {/* Compact Torch / Flash Toggle (Shown Only When Supported & Live) */}
                {isTorchSupported && cameraStatus === 'ready' && !isFrozen && (
                  <button
                    type="button"
                    onClick={handleTorchToggle}
                    disabled={isTorchUpdating}
                    aria-label={isTorchOn ? t.flashOff : t.flashOn}
                    title={isTorchOn ? t.flashOff : t.flashOn}
                    aria-pressed={isTorchOn}
                    className={cn(
                      'pointer-events-auto w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center shrink-0 backdrop-blur-md shadow-md transition-all active:scale-95 cursor-pointer disabled:opacity-60',
                      isTorchOn
                        ? 'bg-amber-400 border-amber-200 text-slate-950'
                        : 'bg-slate-950/80 border-white/20 text-slate-100 hover:border-amber-200/70'
                    )}
                  >
                    <Zap size={18} className={cn('shrink-0', isTorchOn ? 'fill-current' : '')} />
                  </button>
                )}

                {/* Compact Before/After Control in Frozen Enhanced Mode */}
                {isFrozen && enhancementsActive && (
                  <div
                    className="pointer-events-auto inline-flex items-center rounded-xl bg-slate-950/88 border border-white/20 p-1 backdrop-blur-md shadow-lg"
                    role="group"
                    aria-label={t.compareOriginal}
                  >
                    <button
                      type="button"
                      onClick={() => setShowOriginalFrozen(true)}
                      aria-pressed={showOriginalFrozen}
                      className={cn(
                        'px-2.5 sm:px-3 py-1.5 min-h-[36px] sm:min-h-[40px] rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer whitespace-nowrap',
                        showOriginalFrozen
                          ? 'bg-white text-slate-950 shadow-sm'
                          : 'text-slate-200 hover:text-white'
                      )}
                    >
                      {t.compareOriginal}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowOriginalFrozen(false)}
                      aria-pressed={!showOriginalFrozen}
                      className={cn(
                        'px-2.5 sm:px-3 py-1.5 min-h-[36px] sm:min-h-[40px] rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer whitespace-nowrap',
                        !showOriginalFrozen
                          ? 'bg-proton-accent text-proton-on-accent shadow-sm'
                          : 'text-slate-200 hover:text-white'
                      )}
                    >
                      {t.compareEnhanced}
                    </button>
                  </div>
                )}
              </div>

              {/* Single-Line Contextual Guidance (Visible on Touchscreens, No Overlap with Center Frame) */}
              {isFrozen ? (
                <div className="px-3 py-1 rounded-xl bg-slate-950/80 border border-amber-400/35 text-amber-100 text-[11px] sm:text-xs font-medium backdrop-blur-md text-center max-w-full">
                  {showOriginalFrozen
                    ? t.compareViewingOriginal
                    : effectiveFrozenScale > 1
                      ? t.frozenBannerPan
                      : t.frozenBannerZoom}
                </div>
              ) : readabilityMode === 'sharp_text' ? (
                <div className="px-3 py-1 rounded-xl bg-slate-950/80 border border-white/15 text-slate-100 text-[11px] sm:text-xs backdrop-blur-md text-center max-w-full">
                  {t.sharpLiveNotice}
                </div>
              ) : readabilityMode === 'smart_readability' ? (
                <div className="px-3 py-1 rounded-xl bg-slate-950/80 border border-white/15 text-slate-100 text-[11px] sm:text-xs backdrop-blur-md text-center max-w-full">
                  {t.smartReadabilityDesc}
                </div>
              ) : null}
            </div>
          )}

          {/* Focused Reading Area Zoomed Strip — Docked at Bottom of Stage Near Controls */}
          {isFrozen && readingAreaActive && (
            <div className="pointer-events-none absolute bottom-2.5 inset-x-3 z-20 flex justify-center">
              <div className="pointer-events-auto flex flex-col items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-950/90 border border-proton-accent/70 shadow-2xl backdrop-blur-md">
                <span className="text-[11px] font-semibold text-white leading-none">
                  {t.readingAreaPreview}
                </span>
                <canvas
                  ref={readingPreviewCanvasRef}
                  width={280}
                  height={92}
                  aria-label={t.readingAreaPreview}
                  className="w-[228px] sm:w-[280px] h-[66px] sm:h-[88px] rounded-lg border border-white/20 bg-black object-contain"
                />
              </div>
            </div>
          )}

          {/* Initializing Overlay */}
          {cameraStatus === 'initializing' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-proton-bg/90 px-6 text-center z-20">
              <Loader2 size={32} className="animate-spin text-proton-accent" />
              <p className="text-sm font-medium text-proton-text">{t.startingCamera}</p>
              <p className="text-xs text-proton-muted max-w-xs">{t.allowPermission}</p>
            </div>
          )}

          {/* Clear Error State */}
          {cameraStatus === 'error' && !isFrozen && cameraError && (
            <div
              role="alert"
              className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-proton-bg/95 px-6 text-center z-20"
            >
              <div className="w-16 h-16 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-500">
                <CameraOff size={28} />
              </div>
              <div className="space-y-1.5 max-w-sm">
                <h2 className="text-base font-bold text-proton-text">
                  {cameraError.title}
                </h2>
                <p className="text-sm text-proton-muted leading-relaxed">
                  {cameraError.message}
                </p>
              </div>
              <button
                type="button"
                onClick={startCamera}
                className="inline-flex items-center justify-center gap-2 min-h-[52px] px-6 py-3 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent font-bold text-sm transition-all active:scale-95 cursor-pointer shadow-lg"
              >
                <RefreshCw size={18} />
                <span>{t.retryCamera}</span>
              </button>
            </div>
          )}
        </div>

        {/* Floating Bottom Sheet: Manual Adjustments (Overlays bottom of stage without shrinking camera height) */}
        {showAdjustments && (
          <div
            role="dialog"
            aria-label={t.adjustments}
            className="absolute bottom-2 inset-x-2 sm:inset-x-4 lg:left-auto lg:right-4 lg:w-[460px] z-30 bg-proton-card/90 backdrop-blur-md border border-proton-border rounded-2xl shadow-2xl px-3.5 py-2.5 sm:px-5 sm:py-3.5 max-h-[68%] overflow-y-auto"
          >
            <div className="max-w-3xl mx-auto space-y-2.5">
              {/* Visual Sheet Handle */}
              <div aria-hidden="true" className="w-10 h-1 rounded-full bg-proton-border mx-auto" />

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-bold text-proton-text flex items-center gap-1.5">
                  <SlidersHorizontal size={15} className="text-proton-accent shrink-0" />
                  <span>{t.adjustments}</span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleResetAllAdjustments}
                    disabled={manualOverrideCount === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-xl bg-proton-bg border border-proton-border text-xs font-semibold text-proton-text hover:border-proton-accent/50 disabled:opacity-40 disabled:pointer-events-none cursor-pointer transition-colors"
                  >
                    <RotateCcw size={13} className="shrink-0" />
                    <span>{t.resetAdjustments}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAdjustments(false)}
                    aria-label={t.closeAdjustments}
                    title={t.closeAdjustments}
                    className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-proton-bg border border-proton-border text-proton-text hover:border-proton-accent/50 flex items-center justify-center cursor-pointer transition-colors shrink-0"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2">
                {/* Brightness */}
                <div className="space-y-0.5">
                  <div className="flex items-center justify-between text-xs min-h-[28px]">
                    <label htmlFor="mag-brightness" className="font-medium text-proton-text">
                      {t.brightness}
                    </label>
                    <div className="flex items-center gap-1">
                      <span className="font-mono tabular-nums text-proton-text font-semibold">
                        {resolvedParams.brightness > 0 ? `+${resolvedParams.brightness}` : resolvedParams.brightness}
                      </span>
                      {manualOverrides.brightness !== undefined && (
                        <button
                          type="button"
                          onClick={() => handleResetSingleAdjustment('brightness')}
                          aria-label={`${t.resetParameter}: ${t.brightness}`}
                          title={t.resetParameter}
                          className="min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-xl text-proton-muted hover:text-proton-text flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <RotateCcw size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="py-1.5">
                    <input
                      id="mag-brightness"
                      type="range"
                      min={ADJUSTMENT_LIMITS.brightness.min}
                      max={ADJUSTMENT_LIMITS.brightness.max}
                      step={ADJUSTMENT_LIMITS.brightness.step}
                      value={resolvedParams.brightness}
                      onChange={(e) => handleAdjustmentChange('brightness', Number(e.target.value))}
                      className="w-full h-3 rounded-lg accent-proton-accent cursor-pointer [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:h-5 [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:h-5"
                    />
                  </div>
                </div>

                {/* Contrast */}
                <div className="space-y-0.5">
                  <div className="flex items-center justify-between text-xs min-h-[28px]">
                    <label htmlFor="mag-contrast" className="font-medium text-proton-text">
                      {t.contrast}
                    </label>
                    <div className="flex items-center gap-1">
                      <span className="font-mono tabular-nums text-proton-text font-semibold">
                        {resolvedParams.contrast > 0 ? `+${resolvedParams.contrast}` : resolvedParams.contrast}
                      </span>
                      {manualOverrides.contrast !== undefined && (
                        <button
                          type="button"
                          onClick={() => handleResetSingleAdjustment('contrast')}
                          aria-label={`${t.resetParameter}: ${t.contrast}`}
                          title={t.resetParameter}
                          className="min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-xl text-proton-muted hover:text-proton-text flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <RotateCcw size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="py-1.5">
                    <input
                      id="mag-contrast"
                      type="range"
                      min={ADJUSTMENT_LIMITS.contrast.min}
                      max={ADJUSTMENT_LIMITS.contrast.max}
                      step={ADJUSTMENT_LIMITS.contrast.step}
                      value={resolvedParams.contrast}
                      onChange={(e) => handleAdjustmentChange('contrast', Number(e.target.value))}
                      className="w-full h-3 rounded-lg accent-proton-accent cursor-pointer [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:h-5 [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:h-5"
                    />
                  </div>
                </div>

                {/* Sharpness */}
                <div className="space-y-0.5">
                  <div className="flex items-center justify-between text-xs min-h-[28px]">
                    <label htmlFor="mag-sharpness" className="font-medium text-proton-text">
                      {t.sharpness}
                    </label>
                    <div className="flex items-center gap-1">
                      <span className="font-mono tabular-nums text-proton-text font-semibold">
                        {resolvedParams.sharpness}%
                      </span>
                      {manualOverrides.sharpness !== undefined && (
                        <button
                          type="button"
                          onClick={() => handleResetSingleAdjustment('sharpness')}
                          aria-label={`${t.resetParameter}: ${t.sharpness}`}
                          title={t.resetParameter}
                          className="min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-xl text-proton-muted hover:text-proton-text flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <RotateCcw size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="py-1.5">
                    <input
                      id="mag-sharpness"
                      type="range"
                      min={ADJUSTMENT_LIMITS.sharpness.min}
                      max={ADJUSTMENT_LIMITS.sharpness.max}
                      step={ADJUSTMENT_LIMITS.sharpness.step}
                      value={resolvedParams.sharpness}
                      onChange={(e) => handleAdjustmentChange('sharpness', Number(e.target.value))}
                      className="w-full h-3 rounded-lg accent-proton-accent cursor-pointer [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:h-5 [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:h-5"
                    />
                  </div>
                </div>

                {/* Gamma */}
                <div className="space-y-0.5">
                  <div className="flex items-center justify-between text-xs min-h-[28px]">
                    <label htmlFor="mag-gamma" className="font-medium text-proton-text">
                      {t.gamma}
                    </label>
                    <div className="flex items-center gap-1">
                      <span className="font-mono tabular-nums text-proton-text font-semibold">
                        {resolvedParams.gamma.toFixed(2)}
                      </span>
                      {manualOverrides.gamma !== undefined && (
                        <button
                          type="button"
                          onClick={() => handleResetSingleAdjustment('gamma')}
                          aria-label={`${t.resetParameter}: ${t.gamma}`}
                          title={t.resetParameter}
                          className="min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-xl text-proton-muted hover:text-proton-text flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <RotateCcw size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="py-1.5">
                    <input
                      id="mag-gamma"
                      type="range"
                      min={ADJUSTMENT_LIMITS.gamma.min}
                      max={ADJUSTMENT_LIMITS.gamma.max}
                      step={ADJUSTMENT_LIMITS.gamma.step}
                      value={resolvedParams.gamma}
                      onChange={(e) => handleAdjustmentChange('gamma', Number(e.target.value))}
                      className="w-full h-3 rounded-lg accent-proton-accent cursor-pointer [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:h-5 [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:h-5"
                    />
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-proton-muted leading-snug">
                {t.blurCaution}
              </p>
            </div>
          </div>
        )}

        {/* Mobile Floating Drawer: Saved Expiry Checks (Collapsed by default, overlays bottom of stage) */}
        {showSavedChecks && (
          <div
            aria-label={t.savedChecksTitle}
            className="lg:hidden absolute bottom-2 inset-x-2 sm:inset-x-4 z-30 bg-proton-card/95 backdrop-blur-md border border-proton-border rounded-2xl shadow-2xl px-3 py-2.5 max-h-[68%] flex flex-col gap-2 overflow-hidden"
          >
            <div aria-hidden="true" className="w-10 h-1 rounded-full bg-proton-border mx-auto shrink-0" />
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <History size={15} className="text-proton-accent shrink-0" />
                <span className="text-xs sm:text-sm font-bold text-proton-text truncate">
                  {t.savedChecksTitle}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-proton-bg border border-proton-border text-[11px] font-mono font-bold text-proton-muted shrink-0">
                  {savedChecks.length}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {savedChecks.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearSavedChecks}
                    className="min-h-[44px] px-2.5 py-1.5 rounded-xl bg-proton-bg border border-proton-border hover:border-rose-500/40 text-xs font-semibold text-rose-500 inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0"
                  >
                    <Trash2 size={14} className="shrink-0" />
                    <span>{t.clearSavedChecks}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSavedChecks(false)}
                  aria-label={t.closeSavedChecks}
                  title={t.close}
                  className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-proton-bg border border-proton-border text-proton-text hover:border-proton-accent/50 flex items-center justify-center cursor-pointer transition-colors shrink-0"
                >
                  <X size={18} />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {renderSavedChecksList()}
            </div>
          </div>
        )}
      </div>

      {/* Compact Unified Tools, Saved Checks & Readability Modes Dock */}
      <div className="shrink-0 bg-proton-card border-t border-proton-border px-2 py-1 sm:px-4 lg:px-6">
        <div className="max-w-4xl mx-auto space-y-1">
          {/* Quick Preset, Inspection Tools & Compact Saved Checks Toggle */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Smart Readability Quick Preset (High-contrast inverted ink style — distinct from Resume CTA) */}
            <button
              type="button"
              onClick={() => handleSelectMode('smart_readability')}
              disabled={controlsDisabled}
              aria-pressed={readabilityMode === 'smart_readability'}
              aria-label={t.smartReadability}
              title={t.smartReadabilityDesc}
              className={cn(
                'flex-1 sm:flex-none min-w-0 inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] px-1.5 sm:px-3 py-1 rounded-xl text-[11px] sm:text-xs font-bold leading-tight text-center border transition-all cursor-pointer disabled:opacity-40 disabled:pointer-events-none',
                readabilityMode === 'smart_readability'
                  ? 'bg-proton-text text-proton-bg border-proton-text shadow-sm'
                  : 'bg-proton-bg text-proton-text border-proton-accent/55 hover:border-proton-accent'
              )}
            >
              <Eye size={14} className={cn('shrink-0', readabilityMode === 'smart_readability' ? '' : 'text-proton-accent')} />
              <span className="sm:hidden whitespace-nowrap leading-none">{t.smartReadabilityShort}</span>
              <span className="hidden sm:inline whitespace-nowrap">{t.smartReadability}</span>
            </button>

            {/* Reading Area Toggle */}
            <button
              type="button"
              onClick={() => setReadingAreaActive((prev) => !prev)}
              disabled={controlsDisabled}
              aria-pressed={readingAreaActive}
              aria-label={t.readingArea}
              title={t.readingArea}
              className={cn(
                'flex-1 sm:flex-none min-w-0 inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] px-1.5 sm:px-3 py-1 rounded-xl text-[11px] sm:text-xs font-semibold leading-tight text-center border transition-all cursor-pointer disabled:opacity-40 disabled:pointer-events-none',
                readingAreaActive
                  ? 'bg-proton-accent/15 text-proton-text border-proton-accent ring-1 ring-proton-accent/35 font-bold'
                  : 'bg-proton-bg text-proton-muted border-proton-border hover:text-proton-text hover:border-proton-accent/40'
              )}
            >
              <Crop size={14} className={cn('shrink-0', readingAreaActive ? 'text-proton-accent' : '')} />
              <span className="sm:hidden whitespace-nowrap leading-none">{t.readingAreaShort}</span>
              <span className="hidden sm:inline whitespace-nowrap">{t.readingArea}</span>
            </button>

            {/* Floating Bottom-Sheet Adjustments Toggle */}
            <button
              type="button"
              onClick={() => {
                setShowAdjustments((prev) => {
                  const next = !prev;
                  if (next && typeof window !== 'undefined' && window.innerWidth < 1024) {
                    setShowSavedChecks(false);
                  }
                  return next;
                });
              }}
              disabled={controlsDisabled}
              aria-expanded={showAdjustments}
              aria-label={t.adjustments}
              title={t.adjustments}
              className={cn(
                'flex-1 sm:flex-none min-w-0 inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] px-1.5 sm:px-3 py-1 rounded-xl text-[11px] sm:text-xs font-semibold leading-tight text-center border transition-all cursor-pointer disabled:opacity-40 disabled:pointer-events-none relative',
                showAdjustments || manualOverrideCount > 0
                  ? 'bg-proton-accent/15 text-proton-text border-proton-accent ring-1 ring-proton-accent/35 font-bold'
                  : 'bg-proton-bg text-proton-muted border-proton-border hover:text-proton-text hover:border-proton-accent/40'
              )}
            >
              <span className="inline-flex items-center gap-1">
                <SlidersHorizontal size={14} className={cn('shrink-0', showAdjustments || manualOverrideCount > 0 ? 'text-proton-accent' : '')} />
                {manualOverrideCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md bg-proton-accent text-proton-on-accent text-[10px] font-bold leading-none">
                    {manualOverrideCount}
                  </span>
                )}
              </span>
              <span className="sm:hidden whitespace-nowrap leading-none">{t.adjustmentsShort}</span>
              <span className="hidden sm:inline whitespace-nowrap">{t.adjustments}</span>
            </button>

            {/* Compact Integrated Saved Checks Toggle (Replaces Dedicated Bottom Bar) */}
            <button
              type="button"
              onClick={toggleSavedChecks}
              aria-expanded={showSavedChecks}
              aria-label={t.savedChecksTitle}
              title={t.savedChecksTitle}
              className={cn(
                'shrink-0 sm:ml-auto min-w-[52px] min-h-[44px] px-2 sm:px-3 py-1 rounded-xl border inline-flex items-center justify-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-semibold cursor-pointer transition-colors',
                showSavedChecks
                  ? 'bg-proton-accent/15 text-proton-text border-proton-accent ring-1 ring-proton-accent/35 font-bold'
                  : 'bg-proton-bg text-proton-text border-proton-border hover:border-proton-accent/50'
              )}
            >
              <History size={15} className="text-proton-accent shrink-0" />
              <span className="hidden lg:inline truncate max-w-[140px]">
                {t.savedChecksTitle}
              </span>
              <span className="px-1.5 py-0.5 rounded-md bg-proton-card border border-proton-border text-[10px] sm:text-[11px] font-mono font-bold text-proton-muted leading-none shrink-0">
                {savedChecks.length}
              </span>
              {showSavedChecks ? (
                <ChevronDown size={14} className="hidden sm:inline text-proton-muted shrink-0" />
              ) : (
                <ChevronUp size={14} className="hidden sm:inline text-proton-muted shrink-0" />
              )}
            </button>
          </div>

          {/* Mobile Single-Row Toggle for Readability Modes (Always Expanded Inline on sm+) */}
          <div className="flex sm:hidden items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowModesMobile((prev) => !prev)}
              disabled={controlsDisabled}
              aria-expanded={showModesMobile}
              aria-controls="magnifier-readability-modes"
              className={cn(
                'w-full min-h-[38px] px-2.5 py-1 rounded-xl border flex items-center justify-between gap-2 text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-40 disabled:pointer-events-none',
                showModesMobile || readabilityMode !== 'normal'
                  ? 'bg-proton-bg text-proton-text border-proton-accent/45'
                  : 'bg-proton-bg text-proton-muted border-proton-border hover:text-proton-text'
              )}
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <Contrast size={13} className="text-proton-accent shrink-0" />
                <span className="truncate text-proton-text">{activeModeLabel}</span>
                <span className="px-1.5 py-0.5 rounded-md bg-proton-card border border-proton-border text-[10px] font-mono font-bold text-proton-muted leading-none shrink-0">
                  {quickModes.length}
                </span>
              </span>
              {showModesMobile ? (
                <ChevronUp size={15} className="text-proton-muted shrink-0" />
              ) : (
                <ChevronDown size={15} className="text-proton-muted shrink-0" />
              )}
            </button>
          </div>

          {/* Core 5 Readability Modes — Collapsible on Mobile (< sm), Always Inline on sm+ */}
          <div
            id="magnifier-readability-modes"
            className={cn(
              'flex-wrap items-center gap-1.5 sm:gap-2',
              showModesMobile ? 'flex pt-0.5' : 'hidden sm:flex'
            )}
            role="group"
            aria-label={t.smartReadability}
          >
            {quickModes.map((m) => {
              const active = readabilityMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSelectMode(m.id)}
                  disabled={controlsDisabled}
                  aria-pressed={active}
                  className={cn(
                    'inline-flex items-center justify-center gap-1 min-h-[38px] sm:min-h-[36px] px-2.5 sm:px-3 py-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap border transition-all cursor-pointer disabled:opacity-40 disabled:pointer-events-none',
                    active
                      ? 'bg-proton-accent text-proton-on-accent border-proton-accent font-bold shadow-sm'
                      : 'bg-proton-bg text-proton-muted border-proton-border hover:text-proton-text hover:border-proton-accent/40'
                  )}
                >
                  {m.id === 'high_contrast' && <Contrast size={13} className="shrink-0" />}
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bilingual AI Expiry Error Banner */}
      {expiryError && !showExpiryModal && (
        <div
          role="alert"
          className="shrink-0 bg-rose-500/10 border-t border-rose-500/30 px-2.5 py-1 sm:px-4 lg:px-6"
        >
          <div className="max-w-4xl mx-auto flex items-center justify-between gap-2 text-xs text-rose-500 font-medium">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle size={15} className="shrink-0" />
              <span className="leading-snug break-words">{expiryError}</span>
            </div>
            <button
              type="button"
              onClick={() => setExpiryError(null)}
              aria-label={t.dismissError}
              className="min-w-[40px] min-h-[40px] rounded-xl border border-rose-500/30 hover:bg-rose-500/15 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {/* AI Expiry Recognition Button when Frozen (Mobile Row; Inline on sm+ Primary Bar) */}
      {isFrozen && (
        <div className="sm:hidden shrink-0 bg-proton-card border-t border-proton-border px-2 py-1 flex items-center justify-center">
          {renderAiRecognizeButton('w-full max-w-md')}
        </div>
      )}

      {/* AI Expiry Confirmation Modal */}
      {showExpiryModal && aiExpiryResult && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-proton-card border border-proton-border rounded-2xl max-w-md w-full max-h-[90dvh] overflow-hidden p-6 shadow-2xl text-proton-text flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <Sparkles className="text-proton-accent" size={22} />
                <h3 className="text-lg font-bold">
                  {t.aiResultTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowExpiryModal(false)}
                aria-label={t.close}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0 p-1.5 rounded-lg bg-proton-bg border border-proton-border text-proton-muted hover:text-proton-text hover:border-proton-accent/50 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 text-sm">
              <div className="flex items-center justify-between bg-proton-bg p-3 rounded-xl border border-proton-border">
                <span className="text-proton-muted text-xs font-medium">
                  {t.aiDateType}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-proton-accent/15 border border-proton-accent/40 text-proton-text font-mono text-xs font-bold">
                  {formatDateTypeLabel(aiExpiryResult.dateType)}
                </span>
              </div>

              <div className="flex items-center justify-between bg-proton-bg p-3 rounded-xl border border-proton-border">
                <span className="text-proton-muted text-xs font-medium">
                  {t.aiConfidence}
                </span>
                {(() => {
                  const rawConfidence = aiExpiryResult.confidence;
                  const isValidConfidence =
                    typeof rawConfidence === 'number' &&
                    Number.isFinite(rawConfidence) &&
                    rawConfidence >= 0 &&
                    rawConfidence <= 1;
                  const confidencePercent = isValidConfidence
                    ? Math.round(rawConfidence * 100)
                    : null;
                  const confidenceColorClass =
                    confidencePercent === null
                      ? 'text-rose-500'
                      : confidencePercent >= EXPIRY_HIGH_CONFIDENCE_THRESHOLD * 100
                        ? 'text-emerald-400'
                        : confidencePercent >= EXPIRY_MEDIUM_CONFIDENCE_THRESHOLD * 100
                          ? 'text-amber-400'
                          : 'text-rose-500';
                  return (
                    <span className={`font-mono text-xs font-bold ${confidenceColorClass}`}>
                      {confidencePercent !== null ? `${confidencePercent}%` : '—'}
                    </span>
                  );
                })()}
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-proton-text">
                  {t.aiEditableDate}
                </label>
                <input
                  type="text"
                  value={editableDate}
                  onChange={(e) => {
                    setEditableDate(e.target.value);
                    if (expiryError) setExpiryError(null);
                  }}
                  placeholder="DD.MM.YYYY, YYYY-MM-DD, MM/YYYY, MM.YYYY"
                  className="w-full px-3.5 py-2.5 bg-proton-bg border border-proton-border rounded-xl text-proton-text placeholder:text-proton-muted font-mono text-sm focus:outline-none focus:border-proton-accent"
                />
              </div>

              {aiExpiryResult.originalText && (
                <div className="flex flex-col gap-1 bg-proton-bg p-3 rounded-xl border border-proton-border text-xs font-mono">
                  <span className="text-proton-muted">{t.aiOriginalText}</span>
                  <span className="text-proton-text">{aiExpiryResult.originalText}</span>
                </div>
              )}

              <div className="text-xs text-proton-text bg-proton-bg p-3 rounded-xl border border-proton-border">
                <span className="font-semibold text-proton-accent block mb-1">
                  {t.aiExplanation}
                </span>
                {aiExpiryResult.explanation}
              </div>

              {confirmationEvaluation.requiresManualVerification && (
                <label className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2.5 flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={manualVerificationChecked}
                    onChange={(e) => {
                      setManualVerificationChecked(e.target.checked);
                      if (expiryError) setExpiryError(null);
                    }}
                    className="mt-0.5 h-4 w-4 accent-proton-accent shrink-0 cursor-pointer"
                  />
                  <span className="leading-snug">
                    <span className="font-semibold block mb-0.5">
                      {!confirmationEvaluation.canConfirm && confirmationEvaluation.reason === 'low_confidence'
                        ? t.manualVerifyTitleLowConfidence
                        : typeof aiExpiryResult.confidence !== 'number' ||
                            !Number.isFinite(aiExpiryResult.confidence) ||
                            aiExpiryResult.confidence < 0 ||
                            aiExpiryResult.confidence > 1 ||
                            aiExpiryResult.confidence < EXPIRY_HIGH_CONFIDENCE_THRESHOLD
                          ? t.manualVerifyTitleLowConfidence
                          : t.manualVerifyTitleNeedsConfirmation}
                    </span>
                    <span className="text-proton-text">{t.manualVerifyCheckbox}</span>
                  </span>
                </label>
              )}

              {!confirmationEvaluation.canConfirm &&
                !confirmationEvaluation.requiresManualVerification &&
                confirmationEvaluation.reason !== 'empty_date' &&
                confirmationEvaluation.reason !== 'invalid_date' && (
                  <div
                    role="alert"
                    className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2 flex items-start gap-2"
                  >
                    <AlertCircle size={15} className="shrink-0 mt-0.5" />
                    <span>{getConfirmationErrorMessage(confirmationEvaluation.reason)}</span>
                  </div>
                )}

              {expiryError && (
                <div
                  role="alert"
                  className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2 flex items-center gap-2"
                >
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{expiryError}</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 pt-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  handleRecognizeExpiry();
                }}
                className="flex-1 h-11 min-h-[44px] px-4 rounded-xl bg-proton-bg hover:border-proton-accent/50 border border-proton-border text-proton-text font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <RefreshCw size={15} />
                <span>{t.retry}</span>
              </button>

              <button
                type="button"
                onClick={handleConfirmExpiry}
                disabled={!confirmationEvaluation.canConfirm}
                className="flex-1 h-11 min-h-[44px] px-4 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-lg disabled:opacity-40 disabled:pointer-events-none"
              >
                <CheckCircle2 size={16} />
                <span>{t.confirm}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Large Ergonomic Mobile Control Bar (Primary Zoom, Freeze/Resume & Desktop AI Action) */}
      <div className="shrink-0 bg-proton-card border-t border-proton-border px-2 py-1.5 sm:px-4 lg:px-6 sm:py-2">
        <div className="max-w-4xl mx-auto flex items-center gap-1.5 sm:gap-2.5">
          {/* Zoom Out */}
          <button
            type="button"
            onClick={handleZoomOut}
            disabled={controlsDisabled || !canZoomOut}
            aria-label={t.zoomOut}
            title={t.zoomOut}
            className="w-12 h-12 min-w-[48px] min-h-[48px] sm:w-[52px] sm:h-12 rounded-xl bg-proton-bg border border-proton-border text-proton-text hover:border-proton-accent/50 hover:text-proton-accent disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0"
          >
            <ZoomOut size={20} />
          </button>

          {/* Zoom Level Indicator & Single Reset Zoom Control */}
          <button
            type="button"
            onClick={handleResetZoom}
            disabled={controlsDisabled || !canResetZoom}
            aria-label={t.resetZoom}
            title={t.resetZoom}
            className={cn(
              'min-w-[68px] sm:min-w-[88px] h-12 min-h-[48px] px-2 rounded-xl bg-proton-bg border text-proton-text flex flex-col items-center justify-center gap-0.5 transition-colors disabled:opacity-75 disabled:cursor-default cursor-pointer shrink-0',
              canResetZoom
                ? 'border-proton-accent hover:bg-proton-accent/10'
                : 'border-proton-border'
            )}
          >
            <span className="font-mono tabular-nums text-xs sm:text-sm font-bold leading-none">
              {zoomDisplay}
            </span>
            <span
              className={cn(
                'inline-flex items-center gap-1 text-[10px] font-semibold leading-none',
                canResetZoom ? 'text-proton-text' : 'text-proton-muted'
              )}
            >
              {canResetZoom && <RotateCcw size={10} className="shrink-0 text-proton-accent" />}
              <span>{canResetZoom ? t.resetShort : t.zoomLabel}</span>
            </span>
          </button>

          {/* Zoom In */}
          <button
            type="button"
            onClick={handleZoomIn}
            disabled={controlsDisabled || zoom >= MAGNIFIER_MAX_ZOOM}
            aria-label={t.zoomIn}
            title={t.zoomIn}
            className="w-12 h-12 min-w-[48px] min-h-[48px] sm:w-[52px] sm:h-12 rounded-xl bg-proton-bg border border-proton-border text-proton-text hover:border-proton-accent/50 hover:text-proton-accent disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0"
          >
            <ZoomIn size={20} />
          </button>

          {/* Inline AI Expiry Recognition Button on Tablet/Desktop when Frozen */}
          {isFrozen && renderAiRecognizeButton('hidden sm:flex flex-1 min-w-0')}

          {/* Primary Freeze / Resume Button */}
          <button
            type="button"
            onClick={handleFreezeToggle}
            disabled={controlsDisabled}
            aria-pressed={isFrozen}
            className={cn(
              'flex-1 min-w-0 h-12 min-h-[48px] px-3 sm:px-4 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 sm:gap-2 transition-all active:scale-95 cursor-pointer disabled:opacity-40 disabled:pointer-events-none shadow-md',
              isFrozen
                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 border border-emerald-300/60'
                : 'bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent'
            )}
          >
            {isFrozen ? (
              <>
                <Play size={18} className="shrink-0 fill-current" />
                <span className="truncate">{t.resumeCamera}</span>
              </>
            ) : (
              <>
                <Pause size={18} className="shrink-0 fill-current" />
                <span className="truncate">{t.freezeFrame}</span>
              </>
            )}
          </button>
        </div>
      </div>
      </div>

      {/* Desktop Side Drawer: Saved Expiry Checks (Collapsed by default, keeps camera unobstructed) */}
      {showSavedChecks && (
        <aside
          aria-label={t.savedChecksTitle}
          className="hidden lg:flex lg:w-80 xl:w-96 lg:shrink-0 flex-col min-h-0 bg-proton-card border-l border-proton-border p-4 gap-3 overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <History size={16} className="text-proton-accent shrink-0" />
              <span className="text-sm font-bold text-proton-text truncate">
                {t.savedChecksTitle}
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-proton-bg border border-proton-border text-[11px] font-mono font-bold text-proton-muted shrink-0">
                {savedChecks.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowSavedChecks(false)}
              aria-label={t.closeSavedChecks}
              title={t.close}
              className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-proton-bg border border-proton-border text-proton-text hover:border-proton-accent/50 flex items-center justify-center cursor-pointer transition-colors shrink-0"
            >
              <X size={18} />
            </button>
          </div>

          {savedChecks.length > 0 && (
            <button
              type="button"
              onClick={handleClearSavedChecks}
              className="w-full min-h-[44px] px-3 py-1.5 rounded-xl bg-proton-bg border border-proton-border hover:border-rose-500/40 text-xs font-semibold text-rose-500 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors shrink-0"
            >
              <Trash2 size={14} className="shrink-0" />
              <span>{t.clearSavedChecks}</span>
            </button>
          )}

          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {renderSavedChecksList()}
          </div>
        </aside>
      )}
    </section>
  );
};

export default SmartMagnifierView;
