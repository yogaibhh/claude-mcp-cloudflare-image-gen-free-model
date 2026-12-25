export interface CloudflareModelSpec {
  /** FLUX.2 models only accept multipart form data, even when the request is a bare prompt. */
  requestFormat: "multipart" | "json";
  /**
   * Accepted range for width and height, or null when the model has no size
   * parameter. flux-1-schnell's input schema sets additionalProperties: false,
   * so sending a size there is a 400.
   */
  dimensionRange: { min: number; max: number } | null;
  maxReferenceImages: number;
  maxPromptLength?: number;
}

/**
 * The Workers AI image models this client knows how to call, taken from each
 * model's published input schema (developers.cloudflare.com/workers-ai/models).
 *
 * This is a fixed list rather than a discovered one because the request shape
 * differs per model (multipart vs JSON, size allowed or not), so a model that
 * appears in the catalog is not necessarily one this client can drive.
 */
export const CLOUDFLARE_IMAGE_MODELS: Readonly<Record<string, CloudflareModelSpec>> = {
  "@cf/black-forest-labs/flux-2-klein-4b": {
    requestFormat: "multipart",
    dimensionRange: { min: 256, max: 1920 },
    maxReferenceImages: 4,
  },
  "@cf/black-forest-labs/flux-2-klein-9b": {
    requestFormat: "multipart",
    dimensionRange: { min: 256, max: 1920 },
    maxReferenceImages: 4,
  },
  "@cf/black-forest-labs/flux-1-schnell": {
    requestFormat: "json",
    dimensionRange: null,
    maxReferenceImages: 0,
    maxPromptLength: 2048,
  },
  "@cf/leonardo/lucid-origin": {
    requestFormat: "json",
    dimensionRange: { min: 256, max: 2500 },
    maxReferenceImages: 0,
  },
  "@cf/leonardo/phoenix-1.0": {
    requestFormat: "json",
    dimensionRange: { min: 256, max: 2048 },
    maxReferenceImages: 0,
  },
};

export const CLOUDFLARE_IMAGE_MODEL_IDS = Object.keys(CLOUDFLARE_IMAGE_MODELS);
