export interface CloudflareModelSpec {
    /** FLUX.2 models only accept multipart form data, even when the request is a bare prompt. */
    requestFormat: "multipart" | "json";
    /**
     * Accepted range for width and height, or null when the model has no size
     * parameter. flux-1-schnell's input schema sets additionalProperties: false,
     * so sending a size there is a 400.
     */
    dimensionRange: {
        min: number;
        max: number;
    } | null;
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
export declare const CLOUDFLARE_IMAGE_MODELS: Readonly<Record<string, CloudflareModelSpec>>;
export declare const CLOUDFLARE_IMAGE_MODEL_IDS: string[];
