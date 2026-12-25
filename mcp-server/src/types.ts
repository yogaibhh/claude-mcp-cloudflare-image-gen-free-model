export const ASPECT_RATIOS = [
  "1:1",
  "2:3",
  "3:2",
  "3:4",
  "4:3",
  "16:9",
  "9:16",
] as const;

export type AspectRatio = (typeof ASPECT_RATIOS)[number];

export const IMAGE_BACKGROUNDS = ["auto", "transparent", "opaque"] as const;

export type ImageBackground = (typeof IMAGE_BACKGROUNDS)[number];

export const IMAGE_OUTPUT_FORMATS = ["png", "jpeg", "webp"] as const;

export type ImageOutputFormat = (typeof IMAGE_OUTPUT_FORMATS)[number];

/** Formats that can carry an alpha channel, and therefore a transparent background. */
export const ALPHA_CAPABLE_OUTPUT_FORMATS: readonly ImageOutputFormat[] = [
  "png",
  "webp",
];

export const FALLBACK_IMAGE_MODELS = [
  "gemini-3-pro-image-preview",
  "gemini-2.5-flash-image",
] as const;

export const FALLBACK_OPENAI_IMAGE_MODELS = ["gpt-image-2"] as const;

/** Cheapest FLUX.2 model on Workers AI: roughly 95 1MP images per day on the free allocation. */
export const DEFAULT_CLOUDFLARE_IMAGE_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";

export type ImageProvider = "gemini" | "openai" | "cloudflare";

export const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
export const DEFAULT_LOG_LEVEL = "info";

export type GeminiModel = string;
export type LogLevel = "error" | "warn" | "info" | "debug";

/** "reported" is Cloudflare's own figure for the request, "estimated" is ours. */
export type UsageSource = "reported" | "estimated";

export interface ReferenceImage {
  filePath: string;
  base64Data: string;
  mimeType: string;
}

export interface GenerateImageInput {
  prompt: string;
  referenceImages?: ReferenceImage[];
  /** Alpha mask marking the region to repaint. Only meaningful alongside referenceImages. */
  mask?: ReferenceImage;
  aspectRatio?: AspectRatio;
  /** Exact size in pixels, always set together. Cloudflare models only. */
  width?: number;
  height?: number;
  background?: ImageBackground;
  outputFormat?: ImageOutputFormat;
  model?: GeminiModel;
  timeoutMs?: number;
}

export interface GenerateImageResult {
  success: boolean;
  base64Data?: string;
  mimeType?: string;
  error?: string;
  errorCode?: string;
  internalError?: string;
  warnings?: string[];
  /** Neurons a Cloudflare request spent; other providers leave it unset. */
  usage?: { neurons: number; source: UsageSource };
}

export interface ImageProviderClient {
  generateImage(input: GenerateImageInput): Promise<GenerateImageResult>;
}

export interface SavedImageResult {
  success: boolean;
  filePath?: string;
  error?: string;
  errorCode?: string;
  internalError?: string;
}

export interface GeminiConfig {
  apiKey: string;
  defaultModel: GeminiModel;
  requestTimeoutMs: number;
}

export interface RuntimeConfig {
  geminiApiKey: string;
  openaiApiKey: string;
  cloudflareAccountId: string;
  cloudflareApiToken: string;
  geminiDefaultModel: GeminiModel;
  openaiDefaultModel: string;
  cloudflareDefaultModel: string;
  defaultProvider: ImageProvider;
  outputDirectory: string;
  requestTimeoutMs: number;
  logLevel: LogLevel;
  /** Where the daily Cloudflare usage is remembered between runs. */
  stateDirectory: string;
  /** Requests that would pass this many neurons in a UTC day are refused. */
  cloudflareDailyNeuronCap?: number;
}

export interface CreateAssetRequest {
  prompt: string;
  referenceImages?: string[];
  mask?: string;
  outputPath?: string;
  aspectRatio?: AspectRatio;
  width?: number;
  height?: number;
  background?: ImageBackground;
  outputFormat?: ImageOutputFormat;
  model?: GeminiModel;
}

export interface CreateAssetResponse {
  success: boolean;
  filePath?: string;
  resourceUri?: string;
  mimeType?: string;
  /** Pixel size of the saved file. */
  width?: number;
  height?: number;
  prompt?: string;
  aspectRatio?: AspectRatio;
  model?: GeminiModel;
  outputDirectory?: string;
  error?: string;
  errorCode?: string;
  warnings?: string[];
  usage?: AssetUsage;
}

export interface AssetUsage {
  neurons: number;
  source: UsageSource;
  trackedToday: number;
  estimatedRemaining: number;
  resetsAt: string;
}

export interface ModelBudget {
  model: string;
  neuronsPerImage: number;
  costBasis: "measured" | "pricing-page";
  imagesLeft: number;
}

export interface AssetBudgetResponse {
  success: boolean;
  date?: string;
  trackedNeurons?: number;
  trackedImages?: number;
  freeDailyNeurons?: number;
  dailyCap?: number;
  estimatedRemaining?: number;
  quotaExhausted?: boolean;
  resetsAt?: string;
  resetsInMinutes?: number;
  models?: ModelBudget[];
  note?: string;
  error?: string;
  errorCode?: string;
}
