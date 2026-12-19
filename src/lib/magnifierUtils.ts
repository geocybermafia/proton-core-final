export const MAGNIFIER_MIN_ZOOM = 1;
export const MAGNIFIER_MAX_ZOOM = 6;
export const MAGNIFIER_ZOOM_STEP = 0.5;

export interface HardwareZoomRange {
  min: number;
  max: number;
  step?: number;
}

export interface ZoomDistribution {
  hardwareZoom: number | null;
  digitalScale: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export type CameraErrorCode =
  | 'unsupported'
  | 'insecure_context'
  | 'permission_denied'
  | 'not_found'
  | 'in_use'
  | 'overconstrained'
  | 'stream_ended'
  | 'unknown';

export interface CameraErrorInfo {
  code: CameraErrorCode;
  title: string;
  message: string;
}

export function clampZoom(
  value: number,
  min: number = MAGNIFIER_MIN_ZOOM,
  max: number = MAGNIFIER_MAX_ZOOM
): number {
  if (!Number.isFinite(value)) return min;
  const clamped = Math.min(max, Math.max(min, value));
  return Math.round(clamped * 20) / 20;
}

export function stepZoom(
  currentZoom: number,
  delta: number,
  min: number = MAGNIFIER_MIN_ZOOM,
  max: number = MAGNIFIER_MAX_ZOOM
): number {
  const next = Math.round((currentZoom + delta) * 10) / 10;
  return clampZoom(next, min, max);
}

/**
 * Extracts normalized optical/sensor zoom capabilities when supported by Android Chrome / mobile browsers.
 * Rejects invalid or non-1x-based ranges where min > max or min <= 0.
 */
export function getHardwareZoomRange(capabilities: unknown): HardwareZoomRange | null {
  if (!capabilities || typeof capabilities !== 'object') return null;
  const rawZoom = (capabilities as Record<string, unknown>).zoom;
  if (!rawZoom || typeof rawZoom !== 'object') return null;

  const { min, max, step } = rawZoom as Record<string, unknown>;
  if (typeof min !== 'number' || typeof max !== 'number') return null;
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min || min <= 0) {
    return null;
  }

  // Only treat driver ranges aligned with standard magnification multipliers (e.g. 0.5x..10x)
  if (min > 2) {
    return null;
  }

  return {
    min,
    max,
    ...(typeof step === 'number' && Number.isFinite(step) && step > 0 ? { step } : {}),
  };
}

/**
 * Splits desired magnification between native camera hardware zoom (when supported)
 * and smooth CSS transform scaling as fallback or beyond hardware max.
 */
export function computeZoomDistribution(
  desiredZoom: number,
  hwRange: HardwareZoomRange | null
): ZoomDistribution {
  const safeDesired = clampZoom(desiredZoom);

  if (!hwRange) {
    return {
      hardwareZoom: null,
      digitalScale: safeDesired,
    };
  }

  const targetHw = Math.min(hwRange.max, Math.max(hwRange.min, safeDesired));
  const alignedHw = hwRange.step
    ? Math.min(
        hwRange.max,
        Math.max(
          hwRange.min,
          Math.round((targetHw - hwRange.min) / hwRange.step) * hwRange.step + hwRange.min
        )
      )
    : targetHw;

  const roundedHw = Math.round(alignedHw * 100) / 100;
  const digitalScale = roundedHw > 0 ? Math.max(1, Math.round((safeDesired / roundedHw) * 1000) / 1000) : safeDesired;

  return {
    hardwareZoom: roundedHw,
    digitalScale,
  };
}

/**
 * Computes digital scale applied to the frozen canvas.
 * Never shrinks below 1.0x (the initial fitted size of the captured frame),
 * even when hardware zoom was baked into the video before freezing.
 */
export function computeFrozenScale(
  desiredZoom: number,
  frozenBaseHwZoom: number
): number {
  const safeDesired = clampZoom(desiredZoom);
  const base = Number.isFinite(frozenBaseHwZoom) && frozenBaseHwZoom > 0 ? frozenBaseHwZoom : 1;
  return Math.max(1, Math.round((safeDesired / base) * 1000) / 1000);
}

export function getTouchDistance(
  t1: { clientX: number; clientY: number },
  t2: { clientX: number; clientY: number }
): number {
  const dx = t2.clientX - t1.clientX;
  const dy = t2.clientY - t1.clientY;
  return Math.hypot(dx, dy);
}

export function computePinchZoom(
  initialZoom: number,
  startDistance: number,
  currentDistance: number,
  min: number = MAGNIFIER_MIN_ZOOM,
  max: number = MAGNIFIER_MAX_ZOOM
): number {
  if (!Number.isFinite(startDistance) || startDistance <= 0 || !Number.isFinite(currentDistance) || currentDistance <= 0) {
    return clampZoom(initialZoom, min, max);
  }
  const ratio = currentDistance / startDistance;
  return clampZoom(initialZoom * ratio, min, max);
}

export function clampPanOffset(
  offset: Point2D,
  scale: number,
  viewport: ViewportSize
): Point2D {
  if (!Number.isFinite(scale) || scale <= 1 || viewport.width <= 0 || viewport.height <= 0) {
    return { x: 0, y: 0 };
  }
  const maxX = ((scale - 1) * viewport.width) / 2;
  const maxY = ((scale - 1) * viewport.height) / 2;

  return {
    x: Math.min(maxX, Math.max(-maxX, Number.isFinite(offset.x) ? offset.x : 0)),
    y: Math.min(maxY, Math.max(-maxY, Number.isFinite(offset.y) ? offset.y : 0)),
  };
}

/**
 * Progressive getUserMedia constraints preferring rear camera on mobile devices (e.g. Android Chrome)
 * with graceful fallback if exact resolution or facingMode constraints fail on desktop/older phones.
 */
export function buildCameraConstraintAttempts(): MediaStreamConstraints[] {
  return [
    {
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        // @ts-ignore
        focusMode: { ideal: 'continuous' },
      },
      audio: false,
    },
    {
      video: {
        facingMode: 'environment',
        width: { ideal: 1280 },
        height: { ideal: 720 },
        // @ts-ignore
        focusMode: { ideal: 'continuous' },
      },
      audio: false,
    },
    {
      video: {
        facingMode: 'environment',
      },
      audio: false,
    },
    {
      video: true,
      audio: false,
    },
  ];
}

export function getTorchCapability(track: MediaStreamTrack | null): boolean {
  if (!track || typeof track.getCapabilities !== 'function') return false;
  try {
    const caps = track.getCapabilities() as Record<string, unknown>;
    return Boolean(caps && caps.torch);
  } catch {
    return false;
  }
}

export async function setTorchEnabled(track: MediaStreamTrack | null, enabled: boolean): Promise<boolean> {
  if (!track || typeof track.applyConstraints !== 'function') return false;
  try {
    await track.applyConstraints({
      advanced: [{ torch: enabled } as MediaTrackConstraintSet],
    });
    return true;
  } catch {
    return false;
  }
}

export async function applyTapToFocus(
  track: MediaStreamTrack | null,
  normalizedX: number,
  normalizedY: number
): Promise<boolean> {
  if (!track || typeof track.applyConstraints !== 'function') return false;
  try {
    const caps = typeof track.getCapabilities === 'function' ? (track.getCapabilities() as Record<string, unknown>) : null;
    const constraints: MediaTrackConstraintSet = {
      // @ts-ignore
      focusMode: 'manual',
    };
    if (caps && 'pointsOfInterest' in caps) {
      // @ts-ignore
      constraints.pointsOfInterest = { x: normalizedX, y: normalizedY };
    }
    await track.applyConstraints({ advanced: [constraints] });
    setTimeout(async () => {
      try {
        await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] });
      } catch {}
    }, 1500);
    return true;
  } catch {
    return false;
  }
}

export function getCameraErrorByCode(
  code: CameraErrorCode,
  language: 'en' | 'ka' = 'ka'
): CameraErrorInfo {
  const isKa = language === 'ka';

  switch (code) {
    case 'insecure_context':
      return {
        code: 'insecure_context',
        title: isKa ? 'უსაფრთხო კავშირი (HTTPS) საჭიროა' : 'Secure Connection (HTTPS) Required',
        message: isKa
          ? 'მობილური ბრაუზერი კამერას მხოლოდ დაცულ გვერდზე (HTTPS) რთავს.'
          : 'Mobile browsers only allow camera access over a secure HTTPS connection.',
      };
    case 'permission_denied':
      return {
        code: 'permission_denied',
        title: isKa ? 'კამერაზე წვდომა აკრძალულია' : 'Camera Permission Denied',
        message: isKa
          ? 'გახსენით ბრაუზერის პარამეტრები (მისამართის ველში ბოქლომის აიკონი), დართეთ კამერის ნება და დააჭირეთ კამერის ხელახლა ჩართვას.'
          : 'Allow camera permission in your browser settings (lock icon in the address bar) and tap Retry Camera.',
      };
    case 'not_found':
      return {
        code: 'not_found',
        title: isKa ? 'კამერა ვერ მოიძებნა' : 'No Camera Found',
        message: isKa
          ? 'ამ მოწყობილობაზე გამოსაყენებელი კამერა ვერ აღმოჩნდა.'
          : 'No usable camera device was detected on this device.',
      };
    case 'in_use':
      return {
        code: 'in_use',
        title: isKa ? 'კამერა დაკავებულია' : 'Camera Is Busy',
        message: isKa
          ? 'კამერას სხვა აპლიკაცია იყენებს. დახურეთ სხვა აპები და სცადეთ ხელახლა.'
          : 'Another application is currently using the camera. Close it and try again.',
      };
    case 'overconstrained':
      return {
        code: 'overconstrained',
        title: isKa ? 'კამერის პარამეტრი მიუწვდომელია' : 'Unsupported Camera Mode',
        message: isKa
          ? 'მოწყობილობის კამერამ ვერ მიიღო მოთხოვნილი რეჟიმი. სცადეთ ხელახლა ჩართვა.'
          : 'Your device camera could not satisfy the requested settings. Please retry.',
      };
    case 'unsupported':
      return {
        code: 'unsupported',
        title: isKa ? 'ბრაუზერს კამერის მხარდაჭერა არ აქვს' : 'Camera API Unsupported',
        message: isKa
          ? 'გამოიყენეთ თანამედროვე Android Chrome ან Safari ბრაუზერი.'
          : 'Please open this page in a modern Android Chrome or Safari browser.',
      };
    case 'stream_ended':
      return {
        code: 'stream_ended',
        title: isKa ? 'კამერის კავშირი შეწყდა' : 'Camera Connection Ended',
        message: isKa
          ? 'კამერა დროებით გაითიშა. გასაგრძელებლად დააჭირეთ კამერის ხელახლა ჩართვას.'
          : 'The camera feed was interrupted. Tap Retry Camera to continue.',
      };
    default:
      return {
        code: 'unknown',
        title: isKa ? 'კამერის ჩართვა ვერ მოხერხდა' : 'Unable to Start Camera',
        message: isKa
          ? 'შეამოწმეთ კამერის ნებართვები და სცადეთ ხელახლა.'
          : 'Please check your camera permissions and try again.',
      };
  }
}

export function classifyCameraError(
  err: unknown,
  language: 'en' | 'ka' = 'ka',
  isSecureContext: boolean = true
): CameraErrorInfo {
  if (!isSecureContext) {
    return getCameraErrorByCode('insecure_context', language);
  }

  const errObj = err as { name?: string; message?: string } | null;
  const name = (errObj?.name || '').trim();
  const msg = (errObj?.message || '').toLowerCase();

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || msg.includes('permission') || msg.includes('denied')) {
    return getCameraErrorByCode('permission_denied', language);
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || msg.includes('not found') || msg.includes('no camera')) {
    return getCameraErrorByCode('not_found', language);
  }

  if (name === 'NotReadableError' || name === 'TrackStartError' || msg.includes('in use') || msg.includes('could not start')) {
    return getCameraErrorByCode('in_use', language);
  }

  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return getCameraErrorByCode('overconstrained', language);
  }

  if (name === 'UnsupportedMediaDevices' || msg.includes('mediadevices') || msg.includes('getusermedia')) {
    return getCameraErrorByCode('unsupported', language);
  }

  if (name === 'StreamEndedError') {
    return getCameraErrorByCode('stream_ended', language);
  }

  return getCameraErrorByCode('unknown', language);
}
