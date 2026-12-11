import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { cn } from '../lib/utils';
import {
  MAGNIFIER_MAX_ZOOM,
  MAGNIFIER_MIN_ZOOM,
  MAGNIFIER_ZOOM_STEP,
  buildCameraConstraintAttempts,
  clampPanOffset,
  classifyCameraError,
  computePinchZoom,
  computeZoomDistribution,
  getHardwareZoomRange,
  getTouchDistance,
  stepZoom,
  type CameraErrorInfo,
  type HardwareZoomRange,
  type Point2D,
} from '../lib/magnifierUtils';

export interface SmartMagnifierViewProps {
  language?: 'en' | 'ka';
}

export const SmartMagnifierView: React.FC<SmartMagnifierViewProps> = ({
  language = 'ka',
}) => {
  const isKa = language === 'ka';

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const frozenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const hwZoomRafRef = useRef<number | null>(null);
  const pendingHwZoomRef = useRef<number | null>(null);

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

  const [isFrozen, setIsFrozen] = useState<boolean>(false);
  const [frozenBaseHwZoom, setFrozenBaseHwZoom] = useState<number>(1);
  const [frozenDimensions, setFrozenDimensions] = useState<{ width: number; height: number } | null>(null);
  const [panOffset, setPanOffset] = useState<Point2D>({ x: 0, y: 0 });

  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;
  const panOffsetRef = useRef<Point2D>(panOffset);
  panOffsetRef.current = panOffset;

  const stopCameraStream = useCallback(() => {
    if (hwZoomRafRef.current !== null) {
      cancelAnimationFrame(hwZoomRafRef.current);
      hwZoomRafRef.current = null;
    }
    pendingHwZoomRef.current = null;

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
  }, []);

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

    setCameraStatus('initializing');
    setCameraError(null);
    setIsFrozen(false);
    setPanOffset({ x: 0, y: 0 });
    setZoom(MAGNIFIER_MIN_ZOOM);
    setAppliedHwZoom(null);
    setHwZoomRange(null);

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setCameraStatus('error');
      setCameraError(classifyCameraError(null, language, false));
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('error');
      setCameraError(classifyCameraError({ name: 'UnsupportedMediaDevices' }, language, true));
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

    if (!isMountedRef.current) {
      if (acquiredStream) {
        acquiredStream.getTracks().forEach((t) => t.stop());
      }
      return;
    }

    if (!acquiredStream) {
      setCameraStatus('error');
      setCameraError(classifyCameraError(lastError, language, true));
      return;
    }

    streamRef.current = acquiredStream;
    const primaryTrack = acquiredStream.getVideoTracks()[0] || null;
    videoTrackRef.current = primaryTrack;

    if (primaryTrack) {
      primaryTrack.onended = () => {
        if (!isMountedRef.current) return;
        // Only surface an error if user isn't currently inspecting a frozen frame
        setIsFrozen((currentlyFrozen) => {
          if (!currentlyFrozen) {
            setCameraStatus('error');
            setCameraError({
              code: 'in_use',
              title: isKa ? 'კამერის კავშირი შეწყდა' : 'Camera Connection Ended',
              message: isKa
                ? 'კამერა დროებით გაითიშა. გასაგრძელებლად დააჭირეთ ხელახლა ჩართვას.'
                : 'The camera feed was interrupted. Tap Retry to resume.',
            });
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

    if (isMountedRef.current) {
      setCameraStatus('ready');
    }
  }, [isKa, language, stopCameraStream]);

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

  // Keep error messages synchronized if language toggles
  useEffect(() => {
    if (cameraStatus === 'error' && cameraError) {
      setCameraError((prev) =>
        prev
          ? {
              ...prev,
              ...classifyCameraError(
                prev.code === 'permission_denied'
                  ? { name: 'NotAllowedError' }
                  : prev.code === 'not_found'
                    ? { name: 'NotFoundError' }
                    : prev.code === 'in_use'
                      ? { name: 'NotReadableError' }
                      : prev.code === 'overconstrained'
                        ? { name: 'OverconstrainedError' }
                        : prev.code === 'unsupported'
                          ? { name: 'UnsupportedMediaDevices' }
                          : null,
                language,
                prev.code !== 'insecure_context'
              ),
            }
          : null
      );
    }
  }, [language, cameraStatus]);

  const effectiveLiveScale = useMemo(() => {
    if (hwZoomRange && appliedHwZoom && appliedHwZoom > 0) {
      return Math.max(1, Math.round((zoom / appliedHwZoom) * 1000) / 1000);
    }
    return zoomDist.digitalScale;
  }, [appliedHwZoom, hwZoomRange, zoom, zoomDist.digitalScale]);

  const effectiveFrozenScale = useMemo(() => {
    const base = frozenBaseHwZoom > 0 ? frozenBaseHwZoom : 1;
    return Math.max(0.4, Math.round((zoom / base) * 1000) / 1000);
  }, [frozenBaseHwZoom, zoom]);

  const activeScale = isFrozen ? effectiveFrozenScale : effectiveLiveScale;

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

  const handleFreezeToggle = useCallback(async () => {
    if (cameraStatus !== 'ready' && !isFrozen) return;

    if (!isFrozen) {
      const video = videoRef.current;
      const canvas = frozenCanvasRef.current;
      if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
        return;
      }

      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      // Record the magnification already baked into the frozen video frame
      const bakedZoom = hwZoomRange && appliedHwZoom ? appliedHwZoom : 1;
      setFrozenDimensions({ width: canvas.width, height: canvas.height });
      setFrozenBaseHwZoom(bakedZoom);
      setPanOffset({ x: 0, y: 0 });
      setIsFrozen(true);
    } else {
      setIsFrozen(false);
      setPanOffset({ x: 0, y: 0 });

      // Ensure video resumes cleanly (or restart camera if OS ended track while paused)
      const track = videoTrackRef.current;
      if (!track || track.readyState !== 'live') {
        await startCamera();
        return;
      }

      const video = videoRef.current;
      if (video && video.paused) {
        try {
          await video.play();
        } catch {
          await startCamera();
        }
      }
    }
  }, [appliedHwZoom, cameraStatus, hwZoomRange, isFrozen, startCamera]);

  const handleZoomIn = useCallback(() => {
    setZoom((prev) => stepZoom(prev, MAGNIFIER_ZOOM_STEP));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((prev) => stepZoom(prev, -MAGNIFIER_ZOOM_STEP));
  }, []);

  const handleResetZoom = useCallback(() => {
    setZoom(MAGNIFIER_MIN_ZOOM);
    setPanOffset({ x: 0, y: 0 });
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
          dist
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
    [effectiveFrozenScale, isFrozen]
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

  return (
    <section
      aria-label={isKa ? 'სმარტ ლუპა' : 'Smart Magnifier'}
      className="flex flex-col h-full w-full min-h-0 bg-proton-bg text-proton-text overflow-hidden select-none"
    >
      {/* Compact Header Strip */}
      <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-2.5 sm:px-6 bg-proton-card border-b border-proton-border">
        <div className="flex items-center gap-2.5 min-w-0">
          <Camera size={18} className="text-proton-accent shrink-0" />
          <h1 className="text-sm sm:text-base font-bold tracking-tight text-proton-text truncate">
            {isKa ? 'სმარტ ლუპა' : 'Smart Magnifier'}
          </h1>
        </div>

        <div className="flex items-center gap-3 shrink-0 text-xs font-mono">
          {cameraStatus === 'ready' || isFrozen ? (
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'w-2 h-2 rounded-full',
                  isFrozen ? 'bg-amber-400' : 'bg-emerald-400 animate-pulse'
                )}
              />
              <span className={isFrozen ? 'text-amber-300 font-semibold' : 'text-proton-muted'}>
                {isFrozen
                  ? (isKa ? 'გაყინულია' : 'Frozen')
                  : (isKa ? 'პირდაპირი კამერა' : 'Live Camera')}
              </span>
            </div>
          ) : null}

          {(zoom > MAGNIFIER_MIN_ZOOM || panOffset.x !== 0 || panOffset.y !== 0) && (
            <button
              type="button"
              onClick={handleResetZoom}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] rounded-xl bg-proton-bg border border-proton-border text-proton-muted hover:text-proton-text hover:border-proton-accent/40 transition-colors cursor-pointer"
              aria-label={isKa ? '1x-ზე დაბრუნება' : 'Reset zoom to 1x'}
            >
              <RotateCcw size={13} />
              <span>1×</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Camera Preview Stage */}
      <div
        ref={stageRef}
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
          }}
        />

        {/* Frozen High-Resolution Frame Canvas */}
        <canvas
          ref={frozenCanvasRef}
          aria-label={isKa ? 'გაყინული კადრი' : 'Frozen camera frame'}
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

        {/* Subtle Aiming Guide in Live Mode */}
        {cameraStatus === 'ready' && !isFrozen && (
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
        )}

        {/* Frozen Mode Subtle Guidance Banner */}
        {isFrozen && (
          <div className="pointer-events-none absolute top-3 inset-x-4 flex justify-center">
            <div className="px-3.5 py-1.5 rounded-xl bg-black/75 border border-amber-400/40 text-amber-200 text-xs font-medium backdrop-blur-sm text-center">
              {effectiveFrozenScale > 1
                ? (isKa
                    ? 'კადრი გაყინულია · გადაადგილეთ თითით ან გამოიყენეთ ზუმი'
                    : 'Frame frozen · Drag to pan or adjust zoom')
                : (isKa
                    ? 'კადრი გაყინულია · შეგიძლიათ გაადიდოთ (+ / ორი თითით)'
                    : 'Frame frozen · Zoom in with + or pinch')}
              {frozenDimensions ? ` · ${frozenDimensions.width}×${frozenDimensions.height}` : ''}
            </div>
          </div>
        )}

        {/* Initializing Overlay */}
        {cameraStatus === 'initializing' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-proton-bg/90 px-6 text-center">
            <Loader2 size={32} className="animate-spin text-proton-accent" />
            <p className="text-sm font-medium text-proton-text">
              {isKa ? 'კამერა ირთვება...' : 'Starting rear camera...'}
            </p>
            <p className="text-xs text-proton-muted max-w-xs">
              {isKa
                ? 'თუ ბრაუზერი გთხოვთ ნებართვას, დაეთანხმეთ კამერის გამოყენებას.'
                : 'If prompted by your browser, allow camera access.'}
            </p>
          </div>
        )}

        {/* Clear Error State */}
        {cameraStatus === 'error' && !isFrozen && cameraError && (
          <div
            role="alert"
            className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-proton-bg/95 px-6 text-center"
          >
            <div className="w-16 h-16 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400">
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
              <span>{isKa ? 'კამერის ხელახლა ჩართვა' : 'Retry Camera'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Large Ergonomic Mobile Control Bar */}
      <div className="shrink-0 bg-proton-card border-t border-proton-border px-3 py-3 sm:px-6 sm:py-4">
        <div className="max-w-xl mx-auto flex items-center gap-2.5 sm:gap-3">
          {/* Zoom Out */}
          <button
            type="button"
            onClick={handleZoomOut}
            disabled={controlsDisabled || zoom <= MAGNIFIER_MIN_ZOOM}
            aria-label={isKa ? 'ზუმის შემცირება' : 'Zoom out'}
            className="w-14 h-14 min-w-[56px] min-h-[56px] rounded-xl bg-proton-bg border border-proton-border text-proton-text hover:border-proton-accent/50 hover:text-proton-accent disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0"
          >
            <ZoomOut size={22} />
          </button>

          {/* Zoom Level Indicator / Quick 1x Reset */}
          <button
            type="button"
            onClick={handleResetZoom}
            disabled={controlsDisabled || zoom === MAGNIFIER_MIN_ZOOM}
            title={isKa ? '1×-ზე დაბრუნება' : 'Tap to reset to 1×'}
            aria-label={isKa ? `მიმდინარე გადიდება ${zoomDisplay}` : `Current magnification ${zoomDisplay}`}
            className="min-w-[72px] h-14 min-h-[56px] px-3 rounded-xl bg-proton-bg border border-proton-border text-proton-text font-mono tabular-nums text-base font-bold flex items-center justify-center transition-colors disabled:opacity-80 cursor-pointer shrink-0"
          >
            {zoomDisplay}
          </button>

          {/* Zoom In */}
          <button
            type="button"
            onClick={handleZoomIn}
            disabled={controlsDisabled || zoom >= MAGNIFIER_MAX_ZOOM}
            aria-label={isKa ? 'ზუმის გაზრდა' : 'Zoom in'}
            className="w-14 h-14 min-w-[56px] min-h-[56px] rounded-xl bg-proton-bg border border-proton-border text-proton-text hover:border-proton-accent/50 hover:text-proton-accent disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0"
          >
            <ZoomIn size={22} />
          </button>

          {/* Primary Freeze / Resume Button */}
          <button
            type="button"
            onClick={handleFreezeToggle}
            disabled={controlsDisabled}
            aria-pressed={isFrozen}
            className={cn(
              'flex-1 h-14 min-h-[56px] px-4 rounded-xl font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer disabled:opacity-40 disabled:pointer-events-none shadow-md',
              isFrozen
                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                : 'bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent'
            )}
          >
            {isFrozen ? (
              <>
                <Play size={20} className="shrink-0 fill-current" />
                <span className="truncate">{isKa ? 'კამერის განახლება' : 'Resume Camera'}</span>
              </>
            ) : (
              <>
                <Pause size={20} className="shrink-0 fill-current" />
                <span className="truncate">{isKa ? 'გაყინვა' : 'Freeze Frame'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
};

export default SmartMagnifierView;
