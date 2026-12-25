import type { Logger } from "./runtime.js";
import type { AssetBudgetResponse, CreateAssetRequest, CreateAssetResponse, ImageProvider, ImageProviderClient, RuntimeConfig } from "./types.js";
interface ModelContext {
    availableModels: string[];
    defaultModel: string;
    warnings: string[];
}
type ModelFetcher = (apiKey: string, timeoutMs?: number) => Promise<string[]>;
export interface MediaPipelineServiceOverrides {
    clients?: Partial<Record<ImageProvider, ImageProviderClient>>;
    fetchGeminiModels?: ModelFetcher;
    fetchOpenAIModels?: ModelFetcher;
}
export declare class MediaPipelineService {
    private readonly config;
    private readonly logger;
    private readonly modelCacheTtlMs;
    private readonly clients;
    private readonly fetchGeminiModels;
    private readonly fetchOpenAIModels;
    private readonly imageStorage;
    private readonly usageLedger;
    private cachedModelContext;
    constructor(config: RuntimeConfig, logger: Logger, modelCacheTtlMs?: number, overrides?: MediaPipelineServiceOverrides);
    getOutputDirectory(): string;
    getBudget(): AssetBudgetResponse;
    /** Explains why a request would pass the user's own cap, or returns null. */
    private checkDailyCap;
    /**
     * Adds a finished Cloudflare request to today's usage. The image matters more
     * than the bookkeeping, so a file that cannot be written only logs a warning.
     */
    private trackUsage;
    private discoverGeminiModels;
    private getOpenAIFallbackModels;
    private discoverOpenAIModels;
    getModelContext(): Promise<ModelContext>;
    createAsset(request: CreateAssetRequest): Promise<CreateAssetResponse>;
}
export {};
