import { z } from "zod";
export declare const createAssetArgsSchema: z.ZodObject<{
    prompt: z.ZodString;
    referenceImages: z.ZodOptional<z.ZodArray<z.ZodString>>;
    mask: z.ZodOptional<z.ZodString>;
    outputPath: z.ZodOptional<z.ZodString>;
    aspectRatio: z.ZodOptional<z.ZodEnum<{
        "1:1": "1:1";
        "2:3": "2:3";
        "3:2": "3:2";
        "3:4": "3:4";
        "4:3": "4:3";
        "16:9": "16:9";
        "9:16": "9:16";
    }>>;
    width: z.ZodOptional<z.ZodInt>;
    height: z.ZodOptional<z.ZodInt>;
    background: z.ZodOptional<z.ZodEnum<{
        auto: "auto";
        transparent: "transparent";
        opaque: "opaque";
    }>>;
    outputFormat: z.ZodOptional<z.ZodEnum<{
        png: "png";
        jpeg: "jpeg";
        webp: "webp";
    }>>;
    model: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export declare const createAssetInputSchema: {
    readonly type: "object";
    readonly additionalProperties: false;
    readonly properties: {
        readonly prompt: {
            readonly type: "string";
            readonly description: "Detailed description of the image to generate. Be specific about style, composition, colors, subject matter, and atmosphere for best results.";
            readonly minLength: 1;
            readonly maxLength: 10000;
        };
        readonly referenceImages: {
            readonly type: "array";
            readonly description: "Absolute file paths to reference images to include with the prompt. Useful for character/style consistency — the model sees these images alongside the text prompt. Supported formats: PNG, JPEG, WebP. Maximum 5 images. Cloudflare: only the flux-2-klein models accept them, at most 4, PNG or JPEG only, and larger images are scaled down to fit 500x500 before upload.";
            readonly items: {
                readonly type: "string";
                readonly minLength: 1;
                readonly maxLength: 1024;
            };
            readonly maxItems: 5;
        };
        readonly mask: {
            readonly type: "string";
            readonly description: "Optional absolute path to a PNG mask. Transparent areas of the mask are the areas the model repaints; everything else is preserved from the base image. Requires referenceImages, and OpenAI documents the mask as needing an alpha channel and matching dimensions. Checked locally: the file really is a PNG, it is under the API's 4MB mask limit, and it is not fully opaque (an opaque mask marks nothing and is rejected before the request is sent). Not checked locally and left to the API: the dimension match, and whether a PNG carrying transparency in a tRNS chunk instead of an alpha channel is accepted — that case is sent with a warning. OpenAI models only — Gemini models reject it. Not verified against a live API on any model; if a model refuses it, the API's own reason is returned.";
            readonly minLength: 1;
            readonly maxLength: 1024;
        };
        readonly outputPath: {
            readonly type: "string";
            readonly description: "Optional custom output file path inside the configured output directory. Both relative and absolute paths must stay within that directory.";
            readonly minLength: 1;
            readonly maxLength: 1024;
        };
        readonly aspectRatio: {
            readonly type: "string";
            readonly enum: readonly ["1:1", "2:3", "3:2", "3:4", "4:3", "16:9", "9:16"];
            readonly description: "Aspect ratio for the generated image. Use 16:9 for hero images/headers, 1:1 for thumbnails/social, 9:16 for mobile/stories. Default: 1:1. For an exact pixel size use width and height instead.";
        };
        readonly width: {
            readonly type: "integer";
            readonly description: "Exact width in pixels, for slots with a fixed size such as a 1200x630 social card. Requires height and replaces aspectRatio. The image is generated a few pixels larger and cropped around its centre. Cloudflare models only: flux-2-klein accepts 256-1920 per side, lucid-origin up to 2500, phoenix-1.0 up to 2048, flux-1-schnell none.";
            readonly minimum: 1;
            readonly maximum: 4096;
        };
        readonly height: {
            readonly type: "integer";
            readonly description: "Exact height in pixels. Requires width; see width.";
            readonly minimum: 1;
            readonly maximum: 4096;
        };
        readonly background: {
            readonly type: "string";
            readonly enum: readonly ["auto", "transparent", "opaque"];
            readonly description: "Background handling for the generated image. Use transparent to get a cut-out subject with an alpha channel, which requires a png or webp outputFormat; when outputFormat is omitted, png is selected automatically. OpenAI models only — Gemini models reject it. Verified: gpt-image-2 refuses transparent (400 \"Transparent background is not supported for this model\"), and that combination is rejected before the request is sent. Whether other models accept transparent, and whether any model accepts auto or opaque, has not been verified.";
        };
        readonly outputFormat: {
            readonly type: "string";
            readonly enum: readonly ["png", "jpeg", "webp"];
            readonly description: "Encoding of the returned image. Defaults to the provider default. jpeg cannot carry transparency. OpenAI models only — Gemini models reject it. Not verified against a live API on any model; if a model refuses it, the API's own reason is returned.";
        };
        readonly model: {
            readonly type: "string";
            readonly description: "Optional model name for image generation. @cf/* models route to Cloudflare Workers AI (free daily allocation): @cf/black-forest-labs/flux-2-klein-4b (default, ~95 images/day free, accepts reference images), @cf/black-forest-labs/flux-2-klein-9b (higher quality, ~7/day), @cf/black-forest-labs/flux-1-schnell (~57/day, square only, no references), @cf/leonardo/lucid-origin and @cf/leonardo/phoenix-1.0 (~2-3/day). gpt-image*/dall-e* models route to OpenAI; all other models route to Gemini. If omitted, the configured default provider's default model is used when available.";
            readonly minLength: 1;
            readonly maxLength: 256;
        };
    };
    readonly required: readonly ["prompt"];
};
export declare const createAssetOutputSchema: {
    readonly type: "object";
    readonly additionalProperties: false;
    readonly properties: {
        readonly success: {
            readonly type: "boolean";
            readonly description: "Whether the image generation request completed successfully.";
        };
        readonly filePath: {
            readonly type: "string";
            readonly description: "Absolute path to the saved image file.";
        };
        readonly resourceUri: {
            readonly type: "string";
            readonly description: "Resource URI for the generated file returned in a resource_link content block.";
        };
        readonly mimeType: {
            readonly type: "string";
            readonly description: "MIME type of the generated image.";
        };
        readonly width: {
            readonly type: "integer";
            readonly description: "Width of the saved image in pixels.";
        };
        readonly height: {
            readonly type: "integer";
            readonly description: "Height of the saved image in pixels.";
        };
        readonly prompt: {
            readonly type: "string";
            readonly description: "Prompt used for the generation request.";
        };
        readonly aspectRatio: {
            readonly type: "string";
            readonly enum: readonly ["1:1", "2:3", "3:2", "3:4", "4:3", "16:9", "9:16"];
            readonly description: "Aspect ratio used for the image.";
        };
        readonly model: {
            readonly type: "string";
            readonly description: "Model used for generation (Gemini, OpenAI or Cloudflare).";
        };
        readonly outputDirectory: {
            readonly type: "string";
            readonly description: "Configured base output directory for relative file paths.";
        };
        readonly error: {
            readonly type: "string";
            readonly description: "Human-readable error message when success is false.";
        };
        readonly errorCode: {
            readonly type: "string";
            readonly description: "Stable error code for machine-readable handling.";
        };
        readonly warnings: {
            readonly type: "array";
            readonly description: "Non-fatal warnings associated with the request.";
            readonly items: {
                readonly type: "string";
            };
        };
        readonly usage: {
            readonly type: "object";
            readonly additionalProperties: false;
            readonly description: "What a Cloudflare request spent of the free daily allocation.";
            readonly properties: {
                readonly neurons: {
                    readonly type: "number";
                    readonly description: "Neurons this request cost.";
                };
                readonly source: {
                    readonly type: "string";
                    readonly enum: readonly ["reported", "estimated"];
                    readonly description: "reported: Cloudflare's own figure for this request. estimated: Cloudflare gave none, so it was calculated.";
                };
                readonly trackedToday: {
                    readonly type: "number";
                    readonly description: "Neurons this tool has used today (UTC) on this computer.";
                };
                readonly estimatedRemaining: {
                    readonly type: "number";
                    readonly description: "Neurons left today as far as this tool knows. Other usage on the same account is not included.";
                };
                readonly resetsAt: {
                    readonly type: "string";
                    readonly description: "When the allocation resets (00:00 UTC).";
                };
            };
            readonly required: readonly ["neurons", "source", "trackedToday", "estimatedRemaining", "resetsAt"];
        };
    };
    readonly required: readonly ["success"];
};
export declare const assetBudgetInputSchema: {
    readonly type: "object";
    readonly additionalProperties: false;
    readonly properties: {};
};
export declare const assetBudgetOutputSchema: {
    readonly type: "object";
    readonly additionalProperties: false;
    readonly properties: {
        readonly success: {
            readonly type: "boolean";
            readonly description: "Whether the budget could be read.";
        };
        readonly date: {
            readonly type: "string";
            readonly description: "UTC day the figures are for.";
        };
        readonly trackedNeurons: {
            readonly type: "number";
            readonly description: "Neurons this tool has used today on this computer.";
        };
        readonly trackedImages: {
            readonly type: "integer";
            readonly description: "Images this tool has generated today on this computer.";
        };
        readonly freeDailyNeurons: {
            readonly type: "number";
            readonly description: "Free allocation per account and day.";
        };
        readonly dailyCap: {
            readonly type: "number";
            readonly description: "CLOUDFLARE_DAILY_NEURON_CAP, when set.";
        };
        readonly estimatedRemaining: {
            readonly type: "number";
            readonly description: "Neurons left today as far as this tool knows.";
        };
        readonly quotaExhausted: {
            readonly type: "boolean";
            readonly description: "True when Cloudflare itself has answered that the allocation is used up.";
        };
        readonly resetsAt: {
            readonly type: "string";
            readonly description: "When the allocation resets (00:00 UTC).";
        };
        readonly resetsInMinutes: {
            readonly type: "integer";
            readonly description: "Minutes until the reset.";
        };
        readonly models: {
            readonly type: "array";
            readonly description: "Cost and remaining 1024x1024 images per model.";
            readonly items: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly properties: {
                    readonly model: {
                        readonly type: "string";
                    };
                    readonly neuronsPerImage: {
                        readonly type: "number";
                    };
                    readonly costBasis: {
                        readonly type: "string";
                        readonly enum: readonly ["measured", "pricing-page"];
                        readonly description: "measured: matches what Cloudflare reported for real requests. pricing-page: calculated from published rates only.";
                    };
                    readonly imagesLeft: {
                        readonly type: "integer";
                    };
                };
                readonly required: readonly ["model", "neuronsPerImage", "costBasis", "imagesLeft"];
            };
        };
        readonly note: {
            readonly type: "string";
            readonly description: "What the figures do and do not include.";
        };
        readonly error: {
            readonly type: "string";
            readonly description: "Human-readable error message when success is false.";
        };
        readonly errorCode: {
            readonly type: "string";
            readonly description: "Stable error code for machine-readable handling.";
        };
    };
    readonly required: readonly ["success"];
};
