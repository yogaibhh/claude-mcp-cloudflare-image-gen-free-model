import { z } from "zod";
import { ASPECT_RATIOS, IMAGE_BACKGROUNDS, IMAGE_OUTPUT_FORMATS, } from "./types.js";
const MAX_DIMENSION = 4096;
const dimensionSchema = (side) => z
    .int(`${side} must be a whole number of pixels`)
    .min(1, `${side} must be at least 1`)
    .max(MAX_DIMENSION, `${side} must be at most ${MAX_DIMENSION}`)
    .optional()
    .describe(`Exact ${side} in pixels, used together with ${side === "width" ? "height" : "width"} instead of aspectRatio. Cloudflare models only`);
export const createAssetArgsSchema = z
    .strictObject({
    prompt: z
        .string({
        error: (issue) => (issue.input === undefined ? "Required" : undefined),
    })
        .trim()
        .min(1, "Prompt is required")
        .max(10000, "Prompt must be at most 10000 characters long")
        .describe("Detailed description of the image to generate"),
    referenceImages: z
        .array(z
        .string()
        .trim()
        .min(1, "Reference image path cannot be empty")
        .max(1024, "Reference image path must be at most 1024 characters long"))
        .max(5, "Maximum 5 reference images")
        .optional()
        .describe("Absolute file paths to PNG, JPEG, or WebP reference images to include with the prompt for style/character consistency"),
    mask: z
        .string()
        .trim()
        .min(1, "Mask path cannot be empty")
        .max(1024, "Mask path must be at most 1024 characters long")
        .optional()
        .describe("Absolute path to a PNG mask with an alpha channel marking the region to repaint. OpenAI models only, and only alongside referenceImages"),
    outputPath: z
        .string()
        .trim()
        .min(1, "outputPath cannot be empty")
        .max(1024, "outputPath must be at most 1024 characters long")
        .optional()
        .describe("Custom output file path inside the configured output directory"),
    aspectRatio: z
        .enum(ASPECT_RATIOS)
        .optional()
        .describe("Image aspect ratio (default: 1:1)"),
    width: dimensionSchema("width"),
    height: dimensionSchema("height"),
    background: z
        .enum(IMAGE_BACKGROUNDS)
        .optional()
        .describe("Background handling; transparent requires an alpha-capable format. OpenAI models only"),
    outputFormat: z
        .enum(IMAGE_OUTPUT_FORMATS)
        .optional()
        .describe("Encoding of the returned image. OpenAI models only"),
    model: z
        .string()
        .trim()
        .min(1, "model cannot be empty")
        .max(256, "model must be at most 256 characters long")
        .optional()
        .describe("Model to use for generation (@cf/* route to Cloudflare Workers AI, gpt-image*/dall-e* to OpenAI, others to Gemini)"),
})
    .superRefine((args, context) => {
    const hasWidth = args.width !== undefined;
    const hasHeight = args.height !== undefined;
    if (hasWidth !== hasHeight) {
        context.addIssue({
            code: "custom",
            path: [hasWidth ? "height" : "width"],
            message: "is required when the other side is set",
        });
    }
    else if (hasWidth && args.aspectRatio) {
        context.addIssue({
            code: "custom",
            path: ["aspectRatio"],
            message: "cannot be combined with width/height",
        });
    }
});
export const createAssetInputSchema = {
    type: "object",
    additionalProperties: false,
    properties: {
        prompt: {
            type: "string",
            description: "Detailed description of the image to generate. Be specific about style, composition, colors, subject matter, and atmosphere for best results.",
            minLength: 1,
            maxLength: 10000,
        },
        referenceImages: {
            type: "array",
            description: "Absolute file paths to reference images to include with the prompt. Useful for character/style consistency — the model sees these images alongside the text prompt. Supported formats: PNG, JPEG, WebP. Maximum 5 images. Cloudflare: only the flux-2-klein models accept them, at most 4, PNG or JPEG only, and larger images are scaled down to fit 500x500 before upload.",
            items: {
                type: "string",
                minLength: 1,
                maxLength: 1024,
            },
            maxItems: 5,
        },
        mask: {
            type: "string",
            description: "Optional absolute path to a PNG mask. Transparent areas of the mask are the areas the model repaints; everything else is preserved from the base image. Requires referenceImages, and OpenAI documents the mask as needing an alpha channel and matching dimensions. Checked locally: the file really is a PNG, it is under the API's 4MB mask limit, and it is not fully opaque (an opaque mask marks nothing and is rejected before the request is sent). Not checked locally and left to the API: the dimension match, and whether a PNG carrying transparency in a tRNS chunk instead of an alpha channel is accepted — that case is sent with a warning. OpenAI models only — Gemini models reject it. Not verified against a live API on any model; if a model refuses it, the API's own reason is returned.",
            minLength: 1,
            maxLength: 1024,
        },
        outputPath: {
            type: "string",
            description: "Optional custom output file path inside the configured output directory. Both relative and absolute paths must stay within that directory.",
            minLength: 1,
            maxLength: 1024,
        },
        aspectRatio: {
            type: "string",
            enum: [...ASPECT_RATIOS],
            description: "Aspect ratio for the generated image. Use 16:9 for hero images/headers, 1:1 for thumbnails/social, 9:16 for mobile/stories. Default: 1:1. For an exact pixel size use width and height instead.",
        },
        width: {
            type: "integer",
            description: "Exact width in pixels, for slots with a fixed size such as a 1200x630 social card. Requires height and replaces aspectRatio. The image is generated a few pixels larger and cropped around its centre. Cloudflare models only: flux-2-klein accepts 256-1920 per side, lucid-origin up to 2500, phoenix-1.0 up to 2048, flux-1-schnell none.",
            minimum: 1,
            maximum: MAX_DIMENSION,
        },
        height: {
            type: "integer",
            description: "Exact height in pixels. Requires width; see width.",
            minimum: 1,
            maximum: MAX_DIMENSION,
        },
        background: {
            type: "string",
            enum: [...IMAGE_BACKGROUNDS],
            description: "Background handling for the generated image. Use transparent to get a cut-out subject with an alpha channel, which requires a png or webp outputFormat; when outputFormat is omitted, png is selected automatically. OpenAI models only — Gemini models reject it. Verified: gpt-image-2 refuses transparent (400 \"Transparent background is not supported for this model\"), and that combination is rejected before the request is sent. Whether other models accept transparent, and whether any model accepts auto or opaque, has not been verified.",
        },
        outputFormat: {
            type: "string",
            enum: [...IMAGE_OUTPUT_FORMATS],
            description: "Encoding of the returned image. Defaults to the provider default. jpeg cannot carry transparency. OpenAI models only — Gemini models reject it. Not verified against a live API on any model; if a model refuses it, the API's own reason is returned.",
        },
        model: {
            type: "string",
            description: "Optional model name for image generation. @cf/* models route to Cloudflare Workers AI (free daily allocation): @cf/black-forest-labs/flux-2-klein-4b (default, ~95 images/day free, accepts reference images), @cf/black-forest-labs/flux-2-klein-9b (higher quality, ~7/day), @cf/black-forest-labs/flux-1-schnell (~57/day, square only, no references), @cf/leonardo/lucid-origin and @cf/leonardo/phoenix-1.0 (~2-3/day). gpt-image*/dall-e* models route to OpenAI; all other models route to Gemini. If omitted, the configured default provider's default model is used when available.",
            minLength: 1,
            maxLength: 256,
        },
    },
    required: ["prompt"],
};
export const createAssetOutputSchema = {
    type: "object",
    additionalProperties: false,
    properties: {
        success: {
            type: "boolean",
            description: "Whether the image generation request completed successfully.",
        },
        filePath: {
            type: "string",
            description: "Absolute path to the saved image file.",
        },
        resourceUri: {
            type: "string",
            description: "Resource URI for the generated file returned in a resource_link content block.",
        },
        mimeType: {
            type: "string",
            description: "MIME type of the generated image.",
        },
        width: {
            type: "integer",
            description: "Width of the saved image in pixels.",
        },
        height: {
            type: "integer",
            description: "Height of the saved image in pixels.",
        },
        prompt: {
            type: "string",
            description: "Prompt used for the generation request.",
        },
        aspectRatio: {
            type: "string",
            enum: [...ASPECT_RATIOS],
            description: "Aspect ratio used for the image.",
        },
        model: {
            type: "string",
            description: "Model used for generation (Gemini, OpenAI or Cloudflare).",
        },
        outputDirectory: {
            type: "string",
            description: "Configured base output directory for relative file paths.",
        },
        error: {
            type: "string",
            description: "Human-readable error message when success is false.",
        },
        errorCode: {
            type: "string",
            description: "Stable error code for machine-readable handling.",
        },
        warnings: {
            type: "array",
            description: "Non-fatal warnings associated with the request.",
            items: {
                type: "string",
            },
        },
        usage: {
            type: "object",
            additionalProperties: false,
            description: "What a Cloudflare request spent of the free daily allocation.",
            properties: {
                neurons: { type: "number", description: "Neurons this request cost." },
                source: {
                    type: "string",
                    enum: ["reported", "estimated"],
                    description: "reported: Cloudflare's own figure for this request. estimated: Cloudflare gave none, so it was calculated.",
                },
                trackedToday: {
                    type: "number",
                    description: "Neurons this tool has used today (UTC) on this computer.",
                },
                estimatedRemaining: {
                    type: "number",
                    description: "Neurons left today as far as this tool knows. Other usage on the same account is not included.",
                },
                resetsAt: { type: "string", description: "When the allocation resets (00:00 UTC)." },
            },
            required: ["neurons", "source", "trackedToday", "estimatedRemaining", "resetsAt"],
        },
    },
    required: ["success"],
};
export const assetBudgetInputSchema = {
    type: "object",
    additionalProperties: false,
    properties: {},
};
export const assetBudgetOutputSchema = {
    type: "object",
    additionalProperties: false,
    properties: {
        success: { type: "boolean", description: "Whether the budget could be read." },
        date: { type: "string", description: "UTC day the figures are for." },
        trackedNeurons: {
            type: "number",
            description: "Neurons this tool has used today on this computer.",
        },
        trackedImages: {
            type: "integer",
            description: "Images this tool has generated today on this computer.",
        },
        freeDailyNeurons: { type: "number", description: "Free allocation per account and day." },
        dailyCap: { type: "number", description: "CLOUDFLARE_DAILY_NEURON_CAP, when set." },
        estimatedRemaining: {
            type: "number",
            description: "Neurons left today as far as this tool knows.",
        },
        quotaExhausted: {
            type: "boolean",
            description: "True when Cloudflare itself has answered that the allocation is used up.",
        },
        resetsAt: { type: "string", description: "When the allocation resets (00:00 UTC)." },
        resetsInMinutes: { type: "integer", description: "Minutes until the reset." },
        models: {
            type: "array",
            description: "Cost and remaining 1024x1024 images per model.",
            items: {
                type: "object",
                additionalProperties: false,
                properties: {
                    model: { type: "string" },
                    neuronsPerImage: { type: "number" },
                    costBasis: {
                        type: "string",
                        enum: ["measured", "pricing-page"],
                        description: "measured: matches what Cloudflare reported for real requests. pricing-page: calculated from published rates only.",
                    },
                    imagesLeft: { type: "integer" },
                },
                required: ["model", "neuronsPerImage", "costBasis", "imagesLeft"],
            },
        },
        note: { type: "string", description: "What the figures do and do not include." },
        error: { type: "string", description: "Human-readable error message when success is false." },
        errorCode: { type: "string", description: "Stable error code for machine-readable handling." },
    },
    required: ["success"],
};
