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
  if (!track || track.readyState !== 'live' || typeof track.getCapabilities !== 'function') {
    return false;
  }
  try {
    const caps = track.getCapabilities() as Record<string, unknown>;
    return Boolean(caps && caps.torch === true);
  } catch {
    return false;
  }
}

export async function setTorchEnabled(track: MediaStreamTrack | null, enabled: boolean): Promise<boolean> {
  if (!track || track.readyState !== 'live' || typeof track.applyConstraints !== 'function') {
    return false;
  }
  if (!getTorchCapability(track)) {
    return false;
  }
  try {
    await track.applyConstraints({
      advanced: [{ torch: Boolean(enabled) } as MediaTrackConstraintSet],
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

export const SUPPORTED_EXPIRY_DATE_FORMATS = [
  'DD.MM.YYYY',
  'YYYY-MM-DD',
  'MM/YYYY',
  'MM.YYYY',
] as const;

export type ExpiryDateFormat = (typeof SUPPORTED_EXPIRY_DATE_FORMATS)[number];

export type ExpiryDateValidationResult =
  | {
      valid: true;
      value: string;
      format: ExpiryDateFormat;
      normalizedKey: string;
    }
  | {
      valid: false;
      reason: 'empty' | 'invalid';
    };

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Validates expiry date strings against strictly supported formats:
 * DD.MM.YYYY, YYYY-MM-DD, MM/YYYY, and MM.YYYY, verifying real calendar dates
 * and never inventing a day for month/year-only formats.
 */
export function validateExpiryDateInput(raw: string): ExpiryDateValidationResult {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    return { valid: false, reason: 'empty' };
  }

  const dotMatch = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(trimmed);
  if (dotMatch) {
    const day = Number(dotMatch[1]);
    const month = Number(dotMatch[2]);
    const year = Number(dotMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return { valid: false, reason: 'invalid' };
    }
    return {
      valid: true,
      value: trimmed,
      format: 'DD.MM.YYYY',
      normalizedKey: `${dotMatch[3]}-${dotMatch[2]}-${dotMatch[1]}`,
    };
  }

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return { valid: false, reason: 'invalid' };
    }
    return {
      valid: true,
      value: trimmed,
      format: 'YYYY-MM-DD',
      normalizedKey: `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`,
    };
  }

  const monthYearSlashMatch = /^(\d{2})\/(\d{4})$/.exec(trimmed);
  if (monthYearSlashMatch) {
    const month = Number(monthYearSlashMatch[1]);
    const year = Number(monthYearSlashMatch[2]);
    if (year < 1900 || year > 2100 || month < 1 || month > 12) {
      return { valid: false, reason: 'invalid' };
    }
    return {
      valid: true,
      value: trimmed,
      format: 'MM/YYYY',
      normalizedKey: `${monthYearSlashMatch[2]}-${monthYearSlashMatch[1]}`,
    };
  }

  const monthYearDotMatch = /^(\d{2})\.(\d{4})$/.exec(trimmed);
  if (monthYearDotMatch) {
    const month = Number(monthYearDotMatch[1]);
    const year = Number(monthYearDotMatch[2]);
    if (year < 1900 || year > 2100 || month < 1 || month > 12) {
      return { valid: false, reason: 'invalid' };
    }
    return {
      valid: true,
      value: trimmed,
      format: 'MM.YYYY',
      normalizedKey: `${monthYearDotMatch[2]}-${monthYearDotMatch[1]}`,
    };
  }

  return { valid: false, reason: 'invalid' };
}

function normalizeExpiryDateKey(expDate: string): string {
  const result = validateExpiryDateInput(expDate);
  return result.valid ? result.normalizedKey : (typeof expDate === 'string' ? expDate.trim().toLowerCase() : '');
}

function normalizeExpiryRawText(rawText: string): string {
  return (typeof rawText === 'string' ? rawText : '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Checks whether a candidate expiry entry duplicates an existing record
 * with the same normalized date and recognized raw text.
 */
export function isDuplicateExpiryCheck(
  existingChecks: ReadonlyArray<{ expDate: string; rawText: string }>,
  candidate: { expDate: string; rawText: string }
): boolean {
  const candidateDateKey = normalizeExpiryDateKey(candidate.expDate);
  const candidateRawKey = normalizeExpiryRawText(candidate.rawText);

  return existingChecks.some(
    (item) =>
      normalizeExpiryDateKey(item.expDate) === candidateDateKey &&
      normalizeExpiryRawText(item.rawText) === candidateRawKey
  );
}

/**
 * Matches the existing confidence color scale already used in SmartMagnifierView:
 * - >= 0.80 (80%): high confidence (green)
 * - 0.50 .. 0.79 (50%..79%): medium confidence (amber)
 * - < 0.50 (<50%) or invalid: low confidence (red)
 */
export const EXPIRY_HIGH_CONFIDENCE_THRESHOLD = 0.8;
export const EXPIRY_MEDIUM_CONFIDENCE_THRESHOLD = 0.5;

const CONFIRMABLE_EXPIRY_DATE_TYPES = new Set(['EXP', 'BB']);

export interface ExpiryConfirmationCandidate {
  detectedDate: string;
  dateType: string;
  confidence: number;
  needsConfirmation: boolean;
}

export type ExpiryConfirmationRejectionReason =
  | 'missing_result'
  | 'ambiguous_date'
  | 'mfg_date'
  | 'unsupported_date_type'
  | 'empty_detected_date'
  | 'invalid_detected_date'
  | 'empty_date'
  | 'invalid_date'
  | 'low_confidence'
  | 'needs_confirmation';

export type ExpiryConfirmationEvaluation =
  | {
      canConfirm: true;
      requiresManualVerification: boolean;
      value: string;
      format: ExpiryDateFormat;
      normalizedKey: string;
    }
  | {
      canConfirm: false;
      requiresManualVerification: boolean;
      reason: ExpiryConfirmationRejectionReason;
    };

/**
 * Single authoritative guard for confirming an AI-recognized expiry date.
 * Must be executed inside the confirmation handler itself (not only in UI button state).
 */
export function evaluateExpiryConfirmation(
  aiResult: ExpiryConfirmationCandidate | null | undefined,
  editableDate: string,
  userVerified: boolean = false
): ExpiryConfirmationEvaluation {
  if (!aiResult) {
    return {
      canConfirm: false,
      requiresManualVerification: false,
      reason: 'missing_result',
    };
  }

  const normalizedType = typeof aiResult.dateType === 'string'
    ? aiResult.dateType.trim().toUpperCase()
    : '';

  if (normalizedType === 'AMBIGUOUS') {
    return {
      canConfirm: false,
      requiresManualVerification: false,
      reason: 'ambiguous_date',
    };
  }

  if (normalizedType === 'MFG') {
    return {
      canConfirm: false,
      requiresManualVerification: false,
      reason: 'mfg_date',
    };
  }

  if (!CONFIRMABLE_EXPIRY_DATE_TYPES.has(normalizedType)) {
    return {
      canConfirm: false,
      requiresManualVerification: false,
      reason: 'unsupported_date_type',
    };
  }

  const detectedValidation = validateExpiryDateInput(aiResult.detectedDate);
  if (!detectedValidation.valid) {
    return {
      canConfirm: false,
      requiresManualVerification: false,
      reason: detectedValidation.reason === 'empty'
        ? 'empty_detected_date'
        : 'invalid_detected_date',
    };
  }

  const editableValidation = validateExpiryDateInput(editableDate);
  if (!editableValidation.valid) {
    return {
      canConfirm: false,
      requiresManualVerification: false,
      reason: editableValidation.reason === 'empty' ? 'empty_date' : 'invalid_date',
    };
  }

  const hasValidConfidence =
    typeof aiResult.confidence === 'number' &&
    Number.isFinite(aiResult.confidence) &&
    aiResult.confidence >= 0 &&
    aiResult.confidence <= 1;
  const isLowConfidence =
    !hasValidConfidence || aiResult.confidence < EXPIRY_HIGH_CONFIDENCE_THRESHOLD;
  const requiresManualVerification =
    aiResult.needsConfirmation === true || isLowConfidence;

  if (requiresManualVerification && !userVerified) {
    return {
      canConfirm: false,
      requiresManualVerification: true,
      reason: isLowConfidence ? 'low_confidence' : 'needs_confirmation',
    };
  }

  return {
    canConfirm: true,
    requiresManualVerification,
    value: editableValidation.value,
    format: editableValidation.format,
    normalizedKey: editableValidation.normalizedKey,
  };
}

/**
 * Client-side timeout for POST /api/gemini/analyze-expiry (strictly above the
 * untouched 45s server-side Gemini timeout so server timeouts can surface cleanly first).
 */
export const EXPIRY_CLIENT_TIMEOUT_MS = 50_000;

export type AiExpiryAbortReason = 'manual' | 'resume' | 'unmount' | 'timeout' | null;

export type ClientExpiryFetchErrorKind = 'cancelled' | 'timeout' | 'error';

export interface ActiveExpiryRequestHandle {
  readonly id: number;
  readonly signal: AbortSignal;
  isCurrent: () => boolean;
  getAbortReason: () => AiExpiryAbortReason;
  finish: () => void;
}

export interface ExpiryRequestLifecycle {
  isActive: () => boolean;
  getActiveId: () => number | null;
  start: (timeoutMs?: number) => ActiveExpiryRequestHandle | null;
  cancel: (reason: Exclude<AiExpiryAbortReason, null | 'timeout'>) => boolean;
}

/**
 * Manages single-flight client-side AI expiry requests with isolated AbortControllers,
 * automatic timeout cleanup, explicit cancellation reasons, and stale-request protection.
 */
export function createExpiryRequestLifecycle(): ExpiryRequestLifecycle {
  let nextId = 0;
  let activeId: number | null = null;
  let activeController: AbortController | null = null;
  let activeTimeoutId: ReturnType<typeof setTimeout> | null = null;
  let activeCancelHandler: ((reason: Exclude<AiExpiryAbortReason, null>) => void) | null = null;

  const clearTimer = () => {
    if (activeTimeoutId !== null) {
      clearTimeout(activeTimeoutId);
      activeTimeoutId = null;
    }
  };

  return {
    isActive: () => activeId !== null,
    getActiveId: () => activeId,
    start: (timeoutMs: number = EXPIRY_CLIENT_TIMEOUT_MS) => {
      if (activeId !== null) {
        return null;
      }

      const id = ++nextId;
      const controller = new AbortController();
      let abortReason: AiExpiryAbortReason = null;

      activeId = id;
      activeController = controller;

      const handleAbortFromLifecycle = (reason: Exclude<AiExpiryAbortReason, null>) => {
        if (abortReason === null) {
          abortReason = reason;
        }
        clearTimer();
        if (!controller.signal.aborted) {
          controller.abort();
        }
      };

      activeCancelHandler = handleAbortFromLifecycle;

      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        activeTimeoutId = setTimeout(() => {
          if (activeId !== id) return;
          handleAbortFromLifecycle('timeout');
        }, timeoutMs);
      }

      return {
        id,
        signal: controller.signal,
        isCurrent: () => activeId === id,
        getAbortReason: () => abortReason,
        finish: () => {
          if (activeId === id) {
            clearTimer();
            activeId = null;
            activeController = null;
            activeCancelHandler = null;
          }
        },
      };
    },
    cancel: (reason) => {
      if (activeId === null) {
        return false;
      }
      const cancelHandler = activeCancelHandler;
      const controller = activeController;
      clearTimer();
      activeId = null;
      activeController = null;
      activeCancelHandler = null;

      if (cancelHandler) {
        cancelHandler(reason);
      } else if (controller && !controller.signal.aborted) {
        controller.abort();
      }
      return true;
    },
  };
}

/**
 * Classifies a caught client fetch error without ever surfacing AbortError or stack traces.
 */
export function classifyClientExpiryFetchError(
  error: unknown,
  abortReason: AiExpiryAbortReason
): ClientExpiryFetchErrorKind {
  if (abortReason === 'manual' || abortReason === 'resume' || abortReason === 'unmount') {
    return 'cancelled';
  }
  if (abortReason === 'timeout') {
    return 'timeout';
  }
  const errName = (error as { name?: string } | null)?.name;
  if (errName === 'TimeoutError') {
    return 'timeout';
  }
  if (errName === 'AbortError') {
    return 'cancelled';
  }
  return 'error';
}

export interface ExpiryHttpErrorTemplates {
  errAuth401: string;
  errRateLimit429: string;
  errUnavailable: string;
  errAnalysisFailed: string;
  errServer: string;
}

const UNSAFE_ERROR_MESSAGE_PATTERNS: RegExp[] = [
  /<\/?[a-z][\s\S]*>/i,
  /<!doctype\s+html/i,
  /\n\s*at\s+[^\n]+/,
  /\bstack\s*trace\b/i,
  /\bAIza[0-9A-Za-z_-]{10,}/,
  /\bGEMINI_API_KEY\b/i,
  /\bapi[_-]?key\s*[:=]/i,
  /\bbearer\s+[A-Za-z0-9._-]{10,}/i,
  /(?:\/srv\/|\/app\/|\/home\/|\/var\/|node_modules\/)/i,
  /\b\w+\.(?:ts|js):\d+(?::\d+)?/,
];

function isSafeClientErrorMessage(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 300) return false;
  return !UNSAFE_ERROR_MESSAGE_PATTERNS.some((pattern) => pattern.test(trimmed));
}

/**
 * Formats HTTP error responses for the Smart Magnifier expiry analysis endpoint
 * without ever exposing raw HTML, malformed JSON, stack traces, API keys, or
 * internal server paths.
 */
export function formatExpiryHttpErrorMessage(
  status: number,
  serverBodyText: string,
  lang: 'en' | 'ka',
  templates: ExpiryHttpErrorTemplates
): string {
  if (status === 401) {
    return templates.errAuth401;
  }
  if (status === 429) {
    return templates.errRateLimit429;
  }
  if (status === 502 || status === 503 || status === 504) {
    return templates.errUnavailable.replace('{status}', String(status));
  }

  let parsedMessage = '';
  if (typeof serverBodyText === 'string' && serverBodyText.trim()) {
    const trimmedBody = serverBodyText.trim();
    if (!trimmedBody.startsWith('<')) {
      try {
        const parsed = JSON.parse(trimmedBody);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const candidate =
            (lang === 'ka' ? (parsed as Record<string, unknown>).messageKa : (parsed as Record<string, unknown>).messageEn) ??
            (parsed as Record<string, unknown>).error ??
            (parsed as Record<string, unknown>).message;
          if (isSafeClientErrorMessage(candidate)) {
            parsedMessage = candidate.trim();
          }
        }
      } catch {
        // Malformed JSON / proxy plain-text or HTML body: never display raw text.
        parsedMessage = '';
      }
    }
  }

  if (parsedMessage) {
    return templates.errAnalysisFailed
      .replace('{status}', String(status))
      .replace('{message}', parsedMessage);
  }

  return templates.errServer.replace('{status}', String(status));
}
