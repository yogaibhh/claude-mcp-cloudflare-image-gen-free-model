import type { AspectRatio } from "../types.js";
import type { CloudflareModelSpec } from "./models.js";
export interface ImageSize {
    width: number;
    height: number;
}
/** What flux-1-schnell returns, since it takes no size. */
export declare const DEFAULT_SQUARE_SIZE: ImageSize;
export declare function mapAspectRatioToCloudflareSize(aspectRatio: AspectRatio | undefined): ImageSize;
export type SizePlan = {
    ok: true;
    /** Size to ask the model for; null when the model takes no size. */
    request: ImageSize | null;
    /** Exact size the caller asked for, to be reached by cropping. */
    exact: ImageSize | null;
} | {
    ok: false;
    error: string;
};
/**
 * Decides which size to request. For an exact size each side is rounded up to
 * the model's step, so the result only ever has to lose a few pixels to a crop
 * and is never upscaled.
 */
export declare function planCloudflareSize(modelName: string, spec: CloudflareModelSpec, options: {
    aspectRatio?: AspectRatio;
    width?: number;
    height?: number;
}): SizePlan;
/**
 * Crops an image to an exact size around its centre. Returns null when the
 * image is smaller than the target, because enlarging it would only blur it.
 */
export declare function cropToExactSize(data: Buffer, mimeType: string, target: ImageSize): Promise<Buffer | null>;
