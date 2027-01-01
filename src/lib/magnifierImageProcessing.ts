import type { Point2D, ViewportSize } from './magnifierUtils';
import { GEMINI_LIMITS } from './geminiValidation';

export type ReadabilityMode =
  | 'normal'
  | 'high_contrast'
  | 'grayscale'
  | 'invert'
  | 'sharp_text'
  | 'smart_readability';

export interface ReadabilityAdjustments {
  brightness: number; // -40 .. +40
  contrast: number;   // -40 .. +80
  sharpness: number;  // 0 .. 100
  gamma: number;      // 0.6 .. 1.6
}

export interface ResolvedReadabilityParams extends ReadabilityAdjustments {
  mode: ReadabilityMode;
  grayscale: boolean;
  invert: boolean;
}

export interface SourceCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export const ADJUSTMENT_LIMITS = {
  brightness: { min: -40, max: 40, step: 2, default: 0 },
  contrast: { min: -40, max: 80, step: 2, default: 0 },
  sharpness: { min: 0, max: 100, step: 5, default: 0 },
  gamma: { min: 0.6, max: 1.6, step: 0.05, default: 1.0 },
} as const;

export const DEFAULT_READABILITY_ADJUSTMENTS: ReadabilityAdjustments = {
  brightness: 0,
  contrast: 0,
  sharpness: 0,
  gamma: 1.0,
};

interface ModePreset extends ReadabilityAdjustments {
  grayscale: boolean;
  invert: boolean;
}

export const READABILITY_MODE_PRESETS: Record<ReadabilityMode, ModePreset> = {
  normal: {
    grayscale: false,
    invert: false,
    brightness: 0,
    contrast: 0,
    sharpness: 0,
    gamma: 1.0,
  },
  high_contrast: {
    grayscale: true,
    invert: false,
    brightness: 4,
    contrast: 38,
    sharpness: 15,
    gamma: 0.92,
  },
  grayscale: {
    grayscale: true,
    invert: false,
    brightness: 0,
    contrast: 8,
    sharpness: 0,
    gamma: 1.0,
  },
  invert: {
    grayscale: false,
    invert: true,
    brightness: 0,
    contrast: 12,
    sharpness: 0,
    gamma: 1.0,
  },
  sharp_text: {
    grayscale: false,
    invert: false,
    brightness: 0,
    contrast: 12,
    sharpness: 45,
    gamma: 1.0,
  },
  smart_readability: {
    grayscale: true,
    invert: false,
    brightness: 3,
    contrast: 30,
    sharpness: 35,
    gamma: 0.9,
  },
};

export function clampAdjustment<K extends keyof ReadabilityAdjustments>(
  key: K,
  value: number
): number {
  const limits = ADJUSTMENT_LIMITS[key];
  if (!Number.isFinite(value)) return limits.default;
  const clamped = Math.min(limits.max, Math.max(limits.min, value));
  if (key === 'gamma') {
    return Math.round(clamped * 100) / 100;
  }
  return Math.round(clamped);
}

export function resolveReadabilityParams(
  mode: ReadabilityMode,
  overrides: Partial<ReadabilityAdjustments> = {}
): ResolvedReadabilityParams {
  const preset = READABILITY_MODE_PRESETS[mode] || READABILITY_MODE_PRESETS.normal;
  return {
    mode,
    grayscale: preset.grayscale,
    invert: preset.invert,
    brightness: clampAdjustment(
      'brightness',
      overrides.brightness !== undefined ? overrides.brightness : preset.brightness
    ),
    contrast: clampAdjustment(
      'contrast',
      overrides.contrast !== undefined ? overrides.contrast : preset.contrast
    ),
    sharpness: clampAdjustment(
      'sharpness',
      overrides.sharpness !== undefined ? overrides.sharpness : preset.sharpness
    ),
    gamma: clampAdjustment(
      'gamma',
      overrides.gamma !== undefined ? overrides.gamma : preset.gamma
    ),
  };
}

export function hasActiveEnhancements(params: ResolvedReadabilityParams): boolean {
  return (
    params.grayscale ||
    params.invert ||
    params.brightness !== 0 ||
    params.contrast !== 0 ||
    params.sharpness > 0 ||
    Math.abs(params.gamma - 1.0) > 0.001
  );
}

/**
 * Generates a lightweight hardware-composited CSS filter string for Live Camera video.
 * Avoids running a continuous per-frame Canvas processing loop during live preview.
 */
export function buildLiveVideoCssFilter(params: ResolvedReadabilityParams): string {
  if (!hasActiveEnhancements(params)) {
    return 'none';
  }

  const parts: string[] = [];

  if (params.grayscale) {
    parts.push('grayscale(1)');
  }

  // Approximate gamma midtone lift cleanly in CSS alongside brightness adjustment
  const gammaLift = (1.0 - params.gamma) * 0.25;
  const cssBrightness = Math.min(2.0, Math.max(0.4, 1 + params.brightness / 100 + gammaLift));
  if (Math.abs(cssBrightness - 1) > 0.005) {
    parts.push(`brightness(${cssBrightness.toFixed(3)})`);
  }

  // Subtle contrast compensation in Live mode when Sharp Text is selected
  const sharpPreviewBoost = params.sharpness > 0 ? Math.min(0.16, params.sharpness * 0.0016) : 0;
  const cssContrast = Math.min(2.2, Math.max(0.5, 1 + params.contrast / 100 + sharpPreviewBoost));
  if (Math.abs(cssContrast - 1) > 0.005) {
    parts.push(`contrast(${cssContrast.toFixed(3)})`);
  }

  if (params.invert) {
    parts.push('invert(1)');
  }

  return parts.length > 0 ? parts.join(' ') : 'none';
}

/**
 * Precomputes a 256-entry 8-bit tone lookup table for Gamma -> Contrast -> Brightness.
 */
export function buildToneLut(
  brightness: number,
  contrast: number,
  gamma: number
): Uint8Array {
  const lut = new Uint8Array(256);
  const safeGamma = clampAdjustment('gamma', gamma);
  const contrastFactor = 1 + clampAdjustment('contrast', contrast) / 100;
  const brightnessOffset = clampAdjustment('brightness', brightness) / 100;

  for (let i = 0; i < 256; i++) {
    let x = i / 255;
    if (Math.abs(safeGamma - 1.0) > 0.001) {
      x = Math.pow(x, safeGamma);
    }
    x = (x - 0.5) * contrastFactor + 0.5 + brightnessOffset;
    if (x <= 0) {
      lut[i] = 0;
    } else if (x >= 1) {
      lut[i] = 255;
    } else {
      lut[i] = Math.round(x * 255);
    }
  }

  return lut;
}

function clampByte(val: number): number {
  if (val <= 0) return 0;
  if (val >= 255) return 255;
  return Math.round(val);
}

/**
 * Processes raw RGBA pixel buffer from the original frozen frame without mutating the source.
 * Applies Tone LUT, perceptual BT.709 grayscale, inversion, and a noise-gated Unsharp Mask.
 */
export function processPixelBuffer(
  sourceData: Uint8ClampedArray,
  width: number,
  height: number,
  params: ResolvedReadabilityParams
): Uint8ClampedArray {
  const length = width * height * 4;
  if (!hasActiveEnhancements(params) || width <= 0 || height <= 0 || sourceData.length < length) {
    return new Uint8ClampedArray(sourceData.subarray(0, length));
  }

  const toned = new Uint8ClampedArray(length);
  const lut = buildToneLut(params.brightness, params.contrast, params.gamma);
  const useGrayscale = params.grayscale;
  const useInvert = params.invert;

  for (let i = 0; i < length; i += 4) {
    if (useGrayscale) {
      const lum = Math.round(
        0.2126 * sourceData[i] + 0.7152 * sourceData[i + 1] + 0.0722 * sourceData[i + 2]
      );
      let v = lut[lum];
      if (useInvert) v = 255 - v;
      toned[i] = v;
      toned[i + 1] = v;
      toned[i + 2] = v;
    } else {
      let r = lut[sourceData[i]];
      let g = lut[sourceData[i + 1]];
      let b = lut[sourceData[i + 2]];
      if (useInvert) {
        r = 255 - r;
        g = 255 - g;
        b = 255 - b;
      }
      toned[i] = r;
      toned[i + 1] = g;
      toned[i + 2] = b;
    }
    toned[i + 3] = sourceData[i + 3];
  }

  if (params.sharpness <= 0 || width < 3 || height < 3) {
    return toned;
  }

  // Controlled Unsharp Mask: 3x3 Gaussian blur subtraction with noise floor & halo clamping
  // Prevents amplifying single-pixel sensor noise or inventing false character strokes.
  const output = new Uint8ClampedArray(toned);
  const amount = (clampAdjustment('sharpness', params.sharpness) / 100) * 1.45;
  const noiseFloor = 3;
  const maxEdgeDelta = 42;
  const rowStride = width * 4;

  for (let y = 1; y < height - 1; y++) {
    const rowOffset = y * rowStride;
    for (let x = 1; x < width - 1; x++) {
      const idx = rowOffset + x * 4;

      if (useGrayscale) {
        const blur =
          (toned[idx - rowStride - 4] +
            2 * toned[idx - rowStride] +
            toned[idx - rowStride + 4] +
            2 * toned[idx - 4] +
            4 * toned[idx] +
            2 * toned[idx + 4] +
            toned[idx + rowStride - 4] +
            2 * toned[idx + rowStride] +
            toned[idx + rowStride + 4]) >>
          4;

        const diff = toned[idx] - blur;
        if (Math.abs(diff) > noiseFloor) {
          const boost = Math.max(-maxEdgeDelta, Math.min(maxEdgeDelta, diff * amount));
          const sharpened = clampByte(toned[idx] + boost);
          output[idx] = sharpened;
          output[idx + 1] = sharpened;
          output[idx + 2] = sharpened;
        }
      } else {
        for (let c = 0; c < 3; c++) {
          const ci = idx + c;
          const blur =
            (toned[ci - rowStride - 4] +
              2 * toned[ci - rowStride] +
              toned[ci - rowStride + 4] +
              2 * toned[ci - 4] +
              4 * toned[ci] +
              2 * toned[ci + 4] +
              toned[ci + rowStride - 4] +
              2 * toned[ci + rowStride] +
              toned[ci + rowStride + 4]) >>
            4;

          const diff = toned[ci] - blur;
          if (Math.abs(diff) > noiseFloor) {
            const boost = Math.max(-maxEdgeDelta, Math.min(maxEdgeDelta, diff * amount));
            output[ci] = clampByte(toned[ci] + boost);
          }
        }
      }
    }
  }

  return output;
}

export const AI_CROP_MIN_DIMENSION = 16;
export const AI_CROP_MAX_DIMENSION = 1600;
export const AI_READING_AREA_PADDING_RATIO = 0.12;
export const AI_MIN_DATA_URL_LENGTH = 100;

function clipSourceRect(
  rawSx: number,
  rawSy: number,
  rawSw: number,
  rawSh: number,
  source: ViewportSize,
  minDimension: number = 1
): SourceCropRect | null {
  if (
    !Number.isFinite(rawSx) ||
    !Number.isFinite(rawSy) ||
    !Number.isFinite(rawSw) ||
    !Number.isFinite(rawSh) ||
    rawSw <= 0 ||
    rawSh <= 0
  ) {
    return null;
  }

  const left = Math.max(0, Math.floor(rawSx));
  const top = Math.max(0, Math.floor(rawSy));
  const right = Math.min(source.width, Math.ceil(rawSx + rawSw));
  const bottom = Math.min(source.height, Math.ceil(rawSy + rawSh));

  const sw = right - left;
  const sh = bottom - top;

  if (sw < minDimension || sh < minDimension) {
    return null;
  }

  return { sx: left, sy: top, sw, sh };
}

/**
 * Maps a centered Reading Area overlay on the stage back to exact source pixel coordinates
 * accounting for `object-cover`, `panOffset`, and `scale`.
 */
export function computeReadingAreaSourceRect(
  stage: ViewportSize,
  source: ViewportSize,
  panOffset: Point2D,
  scale: number,
  areaFraction: { widthRatio: number; heightRatio: number } = { widthRatio: 0.76, heightRatio: 0.22 }
): SourceCropRect | null {
  if (
    stage.width <= 0 ||
    stage.height <= 0 ||
    source.width <= 0 ||
    source.height <= 0 ||
    !Number.isFinite(scale) ||
    scale <= 0 ||
    !Number.isFinite(panOffset.x) ||
    !Number.isFinite(panOffset.y)
  ) {
    return null;
  }

  const coverScale = Math.max(stage.width / source.width, stage.height / source.height);
  const effectiveDenominator = coverScale * scale;
  if (effectiveDenominator <= 0) return null;

  const boxWidth = Math.min(300, stage.width * areaFraction.widthRatio);
  const boxHeight = Math.min(120, Math.max(56, stage.height * areaFraction.heightRatio));

  const stageCenterX = stage.width / 2;
  const stageCenterY = stage.height / 2;
  const boxLeft = stageCenterX - boxWidth / 2;
  const boxTop = stageCenterY - boxHeight / 2;

  const rawSx = source.width / 2 + (boxLeft - stageCenterX - panOffset.x) / effectiveDenominator;
  const rawSy = source.height / 2 + (boxTop - stageCenterY - panOffset.y) / effectiveDenominator;
  const rawSw = boxWidth / effectiveDenominator;
  const rawSh = boxHeight / effectiveDenominator;

  return clipSourceRect(rawSx, rawSy, rawSw, rawSh, source, 1);
}

/**
 * Computes the source pixel rectangle to send to AI expiry analysis.
 * - When Reading Area is active: crops the Reading Area (with small context margin so edge digits aren't sliced)
 *   accounting for `object-cover`, `panOffset`, and `scale`.
 * - When Reading Area is inactive: crops the exact visible stage viewport accounting for `object-cover`,
 *   `panOffset`, and `scale`.
 * Returns `null` if coordinates are invalid, out of bounds, or smaller than `minDimension`.
 */
export function computeAiCropSourceRect(
  stage: ViewportSize,
  source: ViewportSize,
  panOffset: Point2D,
  scale: number,
  readingAreaActive: boolean,
  options?: {
    areaFraction?: { widthRatio: number; heightRatio: number };
    paddingRatio?: number;
    minDimension?: number;
  }
): SourceCropRect | null {
  if (
    stage.width <= 0 ||
    stage.height <= 0 ||
    source.width <= 0 ||
    source.height <= 0 ||
    !Number.isFinite(scale) ||
    scale <= 0 ||
    !Number.isFinite(panOffset.x) ||
    !Number.isFinite(panOffset.y)
  ) {
    return null;
  }

  const minDimension = options?.minDimension ?? AI_CROP_MIN_DIMENSION;

  if (readingAreaActive) {
    const coverScale = Math.max(stage.width / source.width, stage.height / source.height);
    const effectiveDenominator = coverScale * scale;
    if (effectiveDenominator <= 0) return null;

    const areaFraction = options?.areaFraction ?? { widthRatio: 0.76, heightRatio: 0.22 };
    const boxWidth = Math.min(300, stage.width * areaFraction.widthRatio);
    const boxHeight = Math.min(120, Math.max(56, stage.height * areaFraction.heightRatio));

    const stageCenterX = stage.width / 2;
    const stageCenterY = stage.height / 2;
    const boxLeft = stageCenterX - boxWidth / 2;
    const boxTop = stageCenterY - boxHeight / 2;

    const baseSx = source.width / 2 + (boxLeft - stageCenterX - panOffset.x) / effectiveDenominator;
    const baseSy = source.height / 2 + (boxTop - stageCenterY - panOffset.y) / effectiveDenominator;
    const baseSw = boxWidth / effectiveDenominator;
    const baseSh = boxHeight / effectiveDenominator;

    // Verify the Reading Area itself actually intersects the frame before adding padding
    const baseClipped = clipSourceRect(baseSx, baseSy, baseSw, baseSh, source, minDimension);
    if (!baseClipped) {
      return null;
    }

    const paddingRatio = Math.max(0, options?.paddingRatio ?? AI_READING_AREA_PADDING_RATIO);
    const padX = baseSw * paddingRatio;
    const padY = baseSh * paddingRatio;

    return clipSourceRect(
      baseSx - padX,
      baseSy - padY,
      baseSw + padX * 2,
      baseSh + padY * 2,
      source,
      minDimension
    );
  }

  // Full visible stage viewport (accounts for object-cover, zoom, and pan)
  const coverScale = Math.max(stage.width / source.width, stage.height / source.height);
  const effectiveDenominator = coverScale * scale;
  if (effectiveDenominator <= 0) return null;

  const rawSx = source.width / 2 + (-stage.width / 2 - panOffset.x) / effectiveDenominator;
  const rawSy = source.height / 2 + (-stage.height / 2 - panOffset.y) / effectiveDenominator;
  const rawSw = stage.width / effectiveDenominator;
  const rawSh = stage.height / effectiveDenominator;

  return clipSourceRect(rawSx, rawSy, rawSw, rawSh, source, minDimension);
}

/**
 * Computes aspect-preserving target dimensions for the AI crop canvas,
 * capping the largest dimension to `maxDimension` without upscaling blurry pixels.
 */
export function computeAiTargetDimensions(
  crop: SourceCropRect,
  maxDimension: number = AI_CROP_MAX_DIMENSION
): ViewportSize | null {
  if (
    !Number.isFinite(crop.sw) ||
    !Number.isFinite(crop.sh) ||
    crop.sw <= 0 ||
    crop.sh <= 0 ||
    !Number.isFinite(maxDimension) ||
    maxDimension < 1
  ) {
    return null;
  }

  const maxSide = Math.max(crop.sw, crop.sh);
  if (maxSide <= maxDimension) {
    return {
      width: Math.max(1, Math.round(crop.sw)),
      height: Math.max(1, Math.round(crop.sh)),
    };
  }

  const ratio = maxDimension / maxSide;
  return {
    width: Math.max(1, Math.round(crop.sw * ratio)),
    height: Math.max(1, Math.round(crop.sh * ratio)),
  };
}

/**
 * Validates that an encoded canvas output is a non-empty JPEG base64 data URI before sending to AI.
 */
export function validateAiEncodedImageDataUrl(dataUrl: unknown): boolean {
  if (typeof dataUrl !== 'string') return false;
  if (!dataUrl.startsWith('data:image/jpeg;base64,')) return false;
  const base64Part = dataUrl.slice('data:image/jpeg;base64,'.length).trim();
  return base64Part.length >= AI_MIN_DATA_URL_LENGTH;
}

// Derived directly from server API limits (GEMINI_LIMITS.MAX_IMAGE_BASE64_CHARS = 1,500,000)
// Target enforces a 20% safety margin (~1.2M chars / ~900 KB binary) rather than riding the hard ceiling.
export const AI_HARD_MAX_DATA_URL_CHARS = GEMINI_LIMITS.MAX_IMAGE_BASE64_CHARS;
export const AI_TARGET_MAX_DATA_URL_CHARS = Math.floor(AI_HARD_MAX_DATA_URL_CHARS * 0.8);
export const AI_INITIAL_JPEG_QUALITY = 0.92;
export const AI_HARD_MAX_DECODED_BYTES = Math.floor((AI_HARD_MAX_DATA_URL_CHARS * 3) / 4);

const AI_SAME_SIZE_QUALITY_STEPS = [0.92, 0.85, 0.78, 0.72] as const;
const AI_DOWNSCALE_MAX_SIDES = [1280, 1024, 800, 640] as const;
const AI_DOWNSCALE_QUALITY_STEPS = [0.82, 0.74, 0.66] as const;

export interface OptimizedAiImageResult {
  dataUrl: string;
  width: number;
  height: number;
  quality: number;
  dataUrlLength: number;
  estimatedBytes: number;
  attempts: number;
  compressed: boolean;
  resized: boolean;
}

export type OptimizedAiImageOutcome =
  | { ok: true; result: OptimizedAiImageResult }
  | { ok: false; reason: 'invalid_dimensions' | 'invalid_encoded_image' | 'payload_too_large' };

export function estimateJpegDataUrlBytes(dataUrl: string): number {
  const prefix = 'data:image/jpeg;base64,';
  if (!dataUrl.startsWith(prefix)) return 0;
  const base64Part = dataUrl.slice(prefix.length).trim();
  if (!base64Part) return 0;
  const padding = base64Part.endsWith('==') ? 2 : base64Part.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64Part.length * 3) / 4) - padding);
}

/**
 * Optimizes an already-cropped AI image so it reliably fits inside the Gemini API limit
 * with safety headroom:
 * 1. Tries native target dimensions at quality 0.92 first (no unnecessary loss on small images).
 * 2. Steps JPEG quality gently before shrinking pixels to keep expiry digits sharp.
 * 3. Progressively downscales preserving exact aspect ratio (never upscaling small crops).
 * 4. Fails cleanly if output is corrupt, empty, or still exceeds the hard API limit.
 */
export function optimizeAiImageForUpload(
  initialSize: ViewportSize,
  encodeCandidate: (width: number, height: number, quality: number) => string,
  options?: {
    targetMaxChars?: number;
    hardMaxChars?: number;
    hardMaxDecodedBytes?: number;
  }
): OptimizedAiImageOutcome {
  if (
    !Number.isFinite(initialSize.width) ||
    !Number.isFinite(initialSize.height) ||
    initialSize.width <= 0 ||
    initialSize.height <= 0
  ) {
    return { ok: false, reason: 'invalid_dimensions' };
  }

  const baseWidth = Math.max(1, Math.round(initialSize.width));
  const baseHeight = Math.max(1, Math.round(initialSize.height));
  const baseMaxSide = Math.max(baseWidth, baseHeight);

  const hardMaxChars = options?.hardMaxChars ?? AI_HARD_MAX_DATA_URL_CHARS;
  const targetMaxChars = Math.min(options?.targetMaxChars ?? AI_TARGET_MAX_DATA_URL_CHARS, hardMaxChars);
  const hardMaxDecodedBytes = options?.hardMaxDecodedBytes ?? AI_HARD_MAX_DECODED_BYTES;

  // Build ordered (width, height, quality) attempts: native size first, then smaller aspect-preserving sizes
  const candidates: Array<{ width: number; height: number; quality: number; resized: boolean }> = [];

  for (const quality of AI_SAME_SIZE_QUALITY_STEPS) {
    candidates.push({ width: baseWidth, height: baseHeight, quality, resized: false });
  }

  for (const maxSide of AI_DOWNSCALE_MAX_SIDES) {
    // Never upscale a smaller crop
    if (maxSide >= baseMaxSide) continue;
    const ratio = maxSide / baseMaxSide;
    const width = Math.max(1, Math.round(baseWidth * ratio));
    const height = Math.max(1, Math.round(baseHeight * ratio));
    for (const quality of AI_DOWNSCALE_QUALITY_STEPS) {
      candidates.push({ width, height, quality, resized: true });
    }
  }

  let attempts = 0;
  let lastValidWithinHardLimit: OptimizedAiImageResult | null = null;
  let sawValidImage = false;

  for (const candidate of candidates) {
    let dataUrl: string;
    try {
      dataUrl = encodeCandidate(candidate.width, candidate.height, candidate.quality);
    } catch {
      return { ok: false, reason: 'invalid_encoded_image' };
    }

    attempts += 1;

    if (!validateAiEncodedImageDataUrl(dataUrl)) {
      continue;
    }

    sawValidImage = true;
    const dataUrlLength = dataUrl.length;
    const estimatedBytes = estimateJpegDataUrlBytes(dataUrl);

    const fitsHardLimit =
      dataUrlLength <= hardMaxChars && estimatedBytes <= hardMaxDecodedBytes;

    const result: OptimizedAiImageResult = {
      dataUrl,
      width: candidate.width,
      height: candidate.height,
      quality: candidate.quality,
      dataUrlLength,
      estimatedBytes,
      attempts,
      compressed: attempts > 1,
      resized: candidate.resized,
    };

    if (fitsHardLimit && dataUrlLength <= targetMaxChars) {
      return { ok: true, result };
    }

    if (fitsHardLimit) {
      if (!lastValidWithinHardLimit || result.dataUrlLength < lastValidWithinHardLimit.dataUrlLength) {
        lastValidWithinHardLimit = result;
      }
    }
  }

  if (lastValidWithinHardLimit) {
    return {
      ok: true,
      result: {
        ...lastValidWithinHardLimit,
        attempts,
      },
    };
  }

  return {
    ok: false,
    reason: sawValidImage ? 'payload_too_large' : 'invalid_encoded_image',
  };
}

