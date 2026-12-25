import { Jimp } from "jimp";
import type { ReferenceImage } from "../types.js";

/**
 * Workers AI documents reference images for FLUX.2 as "smaller than 512x512".
 * Larger ones are scaled down to fit this box before upload.
 */
export const MAX_CLOUDFLARE_REFERENCE_DIMENSION = 500;

/**
 * Scales a reference image down to fit the box Workers AI accepts. Images that
 * already fit are sent untouched, in their original encoding.
 */
export async function prepareCloudflareReferenceImage(
  reference: ReferenceImage
): Promise<{ data: Buffer; mimeType: string }> {
  const original = Buffer.from(reference.base64Data, "base64");
  const image = await Jimp.read(original);

  if (
    image.width <= MAX_CLOUDFLARE_REFERENCE_DIMENSION &&
    image.height <= MAX_CLOUDFLARE_REFERENCE_DIMENSION
  ) {
    return { data: original, mimeType: reference.mimeType };
  }

  image.scaleToFit({
    w: MAX_CLOUDFLARE_REFERENCE_DIMENSION,
    h: MAX_CLOUDFLARE_REFERENCE_DIMENSION,
  });

  return { data: await image.getBuffer("image/png"), mimeType: "image/png" };
}
