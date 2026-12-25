import { Jimp } from "jimp";
import type { AspectRatio } from "../types.js";
import type { CloudflareModelSpec } from "./models.js";

export interface ImageSize {
  width: number;
  height: number;
}

/**
 * klein rounds each side down to a multiple of 16: asking for 1200x630 returns
 * 1200x624 (checked live 2026-12-25).
 */
const DIMENSION_STEP = 16;

const CROPPED_JPEG_QUALITY = 95;

/** What flux-1-schnell returns, since it takes no size. */
export const DEFAULT_SQUARE_SIZE: ImageSize = { width: 1024, height: 1024 };

/**
 * Sizes of roughly one megapixel in multiples of 16. klein models bill anything
 * below 1MP as 1MP, so going smaller than this saves nothing.
 */
const ASPECT_RATIO_SIZES: Record<AspectRatio, ImageSize> = {
  "1:1": { width: 1024, height: 1024 },
  "16:9": { width: 1280, height: 720 },
  "9:16": { width: 720, height: 1280 },
  "4:3": { width: 1152, height: 864 },
  "3:4": { width: 864, height: 1152 },
  "3:2": { width: 1248, height: 832 },
  "2:3": { width: 832, height: 1248 },
};

export function mapAspectRatioToCloudflareSize(
  aspectRatio: AspectRatio | undefined
): ImageSize {
  return ASPECT_RATIO_SIZES[aspectRatio ?? "1:1"] ?? ASPECT_RATIO_SIZES["1:1"];
}

export type SizePlan =
  | {
      ok: true;
      /** Size to ask the model for; null when the model takes no size. */
      request: ImageSize | null;
      /** Exact size the caller asked for, to be reached by cropping. */
      exact: ImageSize | null;
    }
  | { ok: false; error: string };

/**
 * Decides which size to request. For an exact size each side is rounded up to
 * the model's step, so the result only ever has to lose a few pixels to a crop
 * and is never upscaled.
 */
export function planCloudflareSize(
  modelName: string,
  spec: CloudflareModelSpec,
  options: { aspectRatio?: AspectRatio; width?: number; height?: number }
): SizePlan {
  const { aspectRatio, width, height } = options;

  if (width === undefined || height === undefined) {
    return {
      ok: true,
      request: spec.dimensionRange ? mapAspectRatioToCloudflareSize(aspectRatio) : null,
      exact: null,
    };
  }

  if (!spec.dimensionRange) {
    return {
      ok: false,
      error: `${modelName} always returns ${DEFAULT_SQUARE_SIZE.width}x${DEFAULT_SQUARE_SIZE.height} and does not accept width/height. Use @cf/black-forest-labs/flux-2-klein-4b for an exact size.`,
    };
  }

  const { min, max } = spec.dimensionRange;
  if ([width, height].some((side) => side < min || side > max)) {
    return {
      ok: false,
      error: `${modelName} accepts ${min} to ${max} pixels per side; got ${width}x${height}.`,
    };
  }

  const roundUp = (side: number) =>
    Math.min(Math.ceil(side / DIMENSION_STEP) * DIMENSION_STEP, max);

  return {
    ok: true,
    request: { width: roundUp(width), height: roundUp(height) },
    exact: { width, height },
  };
}

/**
 * Crops an image to an exact size around its centre. Returns null when the
 * image is smaller than the target, because enlarging it would only blur it.
 */
export async function cropToExactSize(
  data: Buffer,
  mimeType: string,
  target: ImageSize
): Promise<Buffer | null> {
  const image = await Jimp.read(data);

  if (image.width === target.width && image.height === target.height) {
    return data;
  }

  if (image.width < target.width || image.height < target.height) {
    return null;
  }

  image.crop({
    x: Math.floor((image.width - target.width) / 2),
    y: Math.floor((image.height - target.height) / 2),
    w: target.width,
    h: target.height,
  });

  return mimeType === "image/png"
    ? image.getBuffer("image/png")
    : image.getBuffer("image/jpeg", { quality: CROPPED_JPEG_QUALITY });
}
