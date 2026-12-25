import type { ReferenceImage } from "../types.js";
/**
 * Workers AI documents reference images for FLUX.2 as "smaller than 512x512".
 * Larger ones are scaled down to fit this box before upload.
 */
export declare const MAX_CLOUDFLARE_REFERENCE_DIMENSION = 500;
/**
 * Scales a reference image down to fit the box Workers AI accepts. Images that
 * already fit are sent untouched, in their original encoding.
 */
export declare function prepareCloudflareReferenceImage(reference: ReferenceImage): Promise<{
    data: Buffer;
    mimeType: string;
}>;
