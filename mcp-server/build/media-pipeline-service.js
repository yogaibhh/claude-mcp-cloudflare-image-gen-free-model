import { GeminiImageClient, fetchImageModels } from "./gemini-client.js";
import { OpenAIImageClient, fetchOpenAIImageModels } from "./openai-client.js";
import { buildBudgetReport, describeAssetUsage, estimateRequestNeurons, } from "./cloudflare/budget.js";
import { CloudflareImageClient } from "./cloudflare/client.js";
import { CLOUDFLARE_IMAGE_MODEL_IDS } from "./cloudflare/models.js";
import { CloudflareUsageLedger } from "./cloudflare/usage-ledger.js";
import { readImageDimensions } from "./image-dimensions.js";
import { ImageStorage } from "./image-storage.js";
import { detectPngTransparency, loadReferenceImages, MAX_MASK_BYTES, } from "./reference-images.js";
import { pathToFileURL } from "node:url";
import { getApiKeyEnvVarForProvider, getDefaultModelForProvider, resolveProviderForModel, } from "./provider.js";
import { formatErrorMessage, getFallbackImageModels, hasCloudflareCredentials, resolveDefaultModel, } from "./runtime.js";
import { FALLBACK_OPENAI_IMAGE_MODELS } from "./types.js";
export class MediaPipelineService {
    config;
    logger;
    modelCacheTtlMs;
    clients;
    fetchGeminiModels;
    fetchOpenAIModels;
    imageStorage;
    usageLedger;
    cachedModelContext = null;
    constructor(config, logger, modelCacheTtlMs = 15 * 60 * 1000, overrides) {
        this.config = config;
        this.logger = logger;
        this.modelCacheTtlMs = modelCacheTtlMs;
        const clients = {};
        if (config.geminiApiKey) {
            clients.gemini = new GeminiImageClient({
                apiKey: config.geminiApiKey,
                defaultModel: config.geminiDefaultModel,
                requestTimeoutMs: config.requestTimeoutMs,
            });
        }
        if (config.openaiApiKey) {
            clients.openai = new OpenAIImageClient({
                apiKey: config.openaiApiKey,
                requestTimeoutMs: config.requestTimeoutMs,
            });
        }
        if (hasCloudflareCredentials(config)) {
            clients.cloudflare = new CloudflareImageClient({
                accountId: config.cloudflareAccountId,
                apiToken: config.cloudflareApiToken,
                requestTimeoutMs: config.requestTimeoutMs,
            });
        }
        this.clients = { ...clients, ...overrides?.clients };
        this.fetchGeminiModels = overrides?.fetchGeminiModels ?? fetchImageModels;
        this.fetchOpenAIModels =
            overrides?.fetchOpenAIModels ?? fetchOpenAIImageModels;
        this.imageStorage = new ImageStorage(config.outputDirectory);
        this.usageLedger = new CloudflareUsageLedger({
            directory: config.stateDirectory,
            accountId: config.cloudflareAccountId,
        });
    }
    getOutputDirectory() {
        return this.imageStorage.getOutputDirectory();
    }
    getBudget() {
        if (!hasCloudflareCredentials(this.config)) {
            return {
                success: false,
                errorCode: "PROVIDER_NOT_CONFIGURED",
                error: `The daily budget only applies to Cloudflare, and ${getApiKeyEnvVarForProvider("cloudflare")} are not set.`,
            };
        }
        return buildBudgetReport(this.usageLedger.today(), new Date(), this.config.cloudflareDailyNeuronCap);
    }
    /** Explains why a request would pass the user's own cap, or returns null. */
    checkDailyCap(request, model) {
        const cap = this.config.cloudflareDailyNeuronCap;
        if (cap === undefined) {
            return null;
        }
        const cost = estimateRequestNeurons(model, request);
        const used = this.usageLedger.today().neurons;
        return used + cost > cap
            ? `This image needs about ${cost} neurons, but ${used} of your own daily cap of ${cap} are already used. Nothing was sent. Raise CLOUDFLARE_DAILY_NEURON_CAP or wait for the reset at 00:00 UTC.`
            : null;
    }
    /**
     * Adds a finished Cloudflare request to today's usage. The image matters more
     * than the bookkeeping, so a file that cannot be written only logs a warning.
     */
    trackUsage(model, generated) {
        try {
            if (generated.errorCode === "CLOUDFLARE_QUOTA_EXCEEDED") {
                this.usageLedger.record("quota_exhausted", model, generated.usage?.neurons ?? 0);
                return undefined;
            }
            if (!generated.usage) {
                return undefined;
            }
            const { neurons, source } = generated.usage;
            this.usageLedger.record(generated.success ? "image" : "failed", model, neurons);
            return describeAssetUsage(neurons, source, this.usageLedger.today(), this.config.cloudflareDailyNeuronCap);
        }
        catch (error) {
            this.logger.warn("Could not update the daily usage file", {
                error: formatErrorMessage(error),
            });
            return undefined;
        }
    }
    async discoverGeminiModels() {
        const warnings = [];
        try {
            this.logger.debug("Refreshing image model list from Gemini API");
            const discoveredModels = await this.fetchGeminiModels(this.config.geminiApiKey, this.config.requestTimeoutMs);
            if (discoveredModels.length === 0) {
                warnings.push("Gemini model discovery returned no image-capable models; using fallback defaults.");
                return {
                    models: getFallbackImageModels(this.config.geminiDefaultModel),
                    warnings,
                };
            }
            return { models: discoveredModels, warnings };
        }
        catch (error) {
            const errorMessage = formatErrorMessage(error);
            this.logger.warn("Failed to refresh image model list; using fallback defaults", {
                provider: "gemini",
                error: errorMessage,
            });
            warnings.push("Gemini model discovery failed; using fallback defaults.");
            return {
                models: getFallbackImageModels(this.config.geminiDefaultModel),
                warnings,
            };
        }
    }
    getOpenAIFallbackModels() {
        return [
            ...new Set([
                this.config.openaiDefaultModel,
                ...FALLBACK_OPENAI_IMAGE_MODELS,
            ]),
        ];
    }
    async discoverOpenAIModels() {
        const warnings = [];
        try {
            this.logger.debug("Refreshing image model list from OpenAI API");
            const discoveredModels = await this.fetchOpenAIModels(this.config.openaiApiKey, this.config.requestTimeoutMs);
            if (discoveredModels.length === 0) {
                warnings.push("OpenAI model discovery returned no image-capable models; using fallback defaults.");
                return { models: this.getOpenAIFallbackModels(), warnings };
            }
            return { models: discoveredModels, warnings };
        }
        catch (error) {
            const errorMessage = formatErrorMessage(error);
            this.logger.warn("Failed to refresh image model list; using fallback defaults", {
                provider: "openai",
                error: errorMessage,
            });
            warnings.push("OpenAI model discovery failed; using fallback defaults.");
            return { models: this.getOpenAIFallbackModels(), warnings };
        }
    }
    async getModelContext() {
        const now = Date.now();
        if (this.cachedModelContext && this.cachedModelContext.expiresAt > now) {
            return this.cachedModelContext.value;
        }
        const warnings = [];
        const modelsByProvider = {};
        if (this.config.geminiApiKey) {
            const discovery = await this.discoverGeminiModels();
            modelsByProvider.gemini = discovery.models;
            warnings.push(...discovery.warnings);
        }
        if (this.config.openaiApiKey) {
            const discovery = await this.discoverOpenAIModels();
            modelsByProvider.openai = discovery.models;
            warnings.push(...discovery.warnings);
        }
        // Cloudflare models come from the client's own list rather than discovery,
        // since each one needs a request shape the client has to know in advance.
        if (hasCloudflareCredentials(this.config)) {
            modelsByProvider.cloudflare = [...CLOUDFLARE_IMAGE_MODEL_IDS];
        }
        const availableModels = [
            ...new Set([
                ...(modelsByProvider.gemini ?? []),
                ...(modelsByProvider.openai ?? []),
                ...(modelsByProvider.cloudflare ?? []),
            ]),
        ];
        const defaultProvider = this.config.defaultProvider;
        const configuredDefaultModel = getDefaultModelForProvider(this.config, defaultProvider);
        const defaultProviderModels = modelsByProvider[defaultProvider] ?? [];
        const defaultModel = resolveDefaultModel(defaultProviderModels, configuredDefaultModel);
        if (defaultModel !== configuredDefaultModel) {
            warnings.push(`Configured default model \"${configuredDefaultModel}\" is unavailable; using \"${defaultModel}\" instead.`);
        }
        const context = {
            availableModels,
            defaultModel,
            warnings,
        };
        this.cachedModelContext = {
            value: context,
            expiresAt: now + this.modelCacheTtlMs,
        };
        return context;
    }
    async createAsset(request) {
        const startedAt = Date.now();
        const modelContext = await this.getModelContext();
        const warnings = [...modelContext.warnings];
        if (request.model && !modelContext.availableModels.includes(request.model)) {
            return {
                success: false,
                errorCode: "INVALID_MODEL",
                error: `Invalid model: ${request.model}. Available image models: ${modelContext.availableModels.join(", ")}`,
                outputDirectory: this.imageStorage.getOutputDirectory(),
                warnings,
            };
        }
        const selectedModel = request.model || modelContext.defaultModel;
        const provider = resolveProviderForModel(selectedModel);
        const client = this.clients[provider];
        if (!client) {
            return {
                success: false,
                errorCode: "PROVIDER_NOT_CONFIGURED",
                error: `Model ${selectedModel} requires ${provider} but ${getApiKeyEnvVarForProvider(provider)} is not set.`,
                prompt: request.prompt,
                aspectRatio: request.aspectRatio || "1:1",
                model: selectedModel,
                outputDirectory: this.imageStorage.getOutputDirectory(),
                warnings,
            };
        }
        const hasExactSize = request.width !== undefined && request.height !== undefined;
        // An exact size replaces the aspect ratio, so reporting 1:1 would be wrong.
        const reportedShape = hasExactSize
            ? {}
            : { aspectRatio: request.aspectRatio || "1:1" };
        if (hasExactSize && provider !== "cloudflare") {
            return {
                success: false,
                errorCode: "OPTION_UNSUPPORTED_BY_MODEL",
                error: `width/height only work with Cloudflare models; use aspectRatio with ${selectedModel}.`,
                prompt: request.prompt,
                model: selectedModel,
                outputDirectory: this.imageStorage.getOutputDirectory(),
                warnings,
            };
        }
        if (provider === "cloudflare") {
            const capError = this.checkDailyCap(request, selectedModel);
            if (capError) {
                return {
                    success: false,
                    errorCode: "DAILY_CAP_REACHED",
                    error: capError,
                    prompt: request.prompt,
                    ...reportedShape,
                    model: selectedModel,
                    outputDirectory: this.imageStorage.getOutputDirectory(),
                    warnings,
                };
            }
        }
        this.logger.info("Generating image", {
            provider,
            model: selectedModel,
            ...(hasExactSize ? { width: request.width, height: request.height } : reportedShape),
            hasCustomOutputPath: Boolean(request.outputPath),
        });
        // Load reference images from disk if provided
        let referenceImages;
        if (request.referenceImages && request.referenceImages.length > 0) {
            const loaded = loadReferenceImages(request.referenceImages, this.logger);
            if (!loaded.success) {
                return {
                    success: false,
                    errorCode: loaded.errorCode,
                    error: loaded.error,
                    outputDirectory: this.imageStorage.getOutputDirectory(),
                    warnings,
                };
            }
            referenceImages = loaded.images;
        }
        // The mask goes through the same loader as the reference images so that the
        // existence, size and magic-byte checks apply to it too, but under the mask's
        // own 4MB API limit rather than the reference image allowance.
        let mask;
        if (request.mask) {
            const loaded = loadReferenceImages([request.mask], this.logger, {
                kind: "mask",
                maxBytes: MAX_MASK_BYTES,
            });
            if (!loaded.success) {
                return {
                    success: false,
                    errorCode: loaded.errorCode,
                    error: loaded.error,
                    outputDirectory: this.imageStorage.getOutputDirectory(),
                    warnings,
                };
            }
            mask = loaded.images[0];
            if (mask.mimeType !== "image/png") {
                return {
                    success: false,
                    errorCode: "MASK_UNSUPPORTED_TYPE",
                    error: `Mask "${request.mask}" must be a PNG file with an alpha channel.`,
                    outputDirectory: this.imageStorage.getOutputDirectory(),
                    warnings,
                };
            }
            // OpenAI repaints the fully transparent areas of the mask, so an opaque
            // PNG has nothing for it to act on. Catching that here avoids a paid round
            // trip that either fails or silently leaves the base image untouched.
            const transparency = detectPngTransparency(Buffer.from(mask.base64Data, "base64"));
            if (transparency === "none") {
                this.logger.warn("Rejected fully opaque mask", {
                    filePath: mask.filePath,
                });
                return {
                    success: false,
                    errorCode: "MASK_WITHOUT_ALPHA_CHANNEL",
                    error: `Mask "${request.mask}" is fully opaque. The transparent areas of the mask are the areas the model repaints, so an opaque PNG marks nothing — re-export it as RGBA with the region to repaint erased.`,
                    outputDirectory: this.imageStorage.getOutputDirectory(),
                    warnings,
                };
            }
            // A tRNS chunk is valid PNG transparency, but OpenAI documents the mask as
            // needing an alpha channel. Not verified as rejected, so the request still
            // goes out and the API gets to give its own answer.
            if (transparency === "transparency-chunk") {
                warnings.push(`Mask "${request.mask}" carries transparency in a tRNS chunk rather than an alpha channel. OpenAI documents masks as needing an alpha channel, so the API may reject it or ignore the marked region; re-exporting the mask as RGBA avoids the ambiguity.`);
            }
            if (transparency === null) {
                this.logger.warn("Could not read the PNG header of the mask", {
                    filePath: mask.filePath,
                });
            }
        }
        const generated = await client.generateImage({
            prompt: request.prompt,
            referenceImages,
            mask,
            aspectRatio: request.aspectRatio,
            ...(hasExactSize ? { width: request.width, height: request.height } : {}),
            background: request.background,
            outputFormat: request.outputFormat,
            model: selectedModel,
            timeoutMs: this.config.requestTimeoutMs,
        });
        if (generated.warnings && generated.warnings.length > 0) {
            warnings.push(...generated.warnings);
        }
        const usage = provider === "cloudflare" ? this.trackUsage(selectedModel, generated) : undefined;
        const reportedUsage = usage ? { usage } : {};
        if (!generated.success || !generated.base64Data || !generated.mimeType) {
            if (generated.internalError) {
                this.logger.warn("Image generation failed", {
                    provider,
                    error: generated.internalError,
                    errorCode: generated.errorCode,
                });
            }
            return {
                success: false,
                errorCode: generated.errorCode || "IMAGE_GENERATION_FAILED",
                error: generated.error || "Image generation failed",
                prompt: request.prompt,
                ...reportedShape,
                model: selectedModel,
                outputDirectory: this.imageStorage.getOutputDirectory(),
                warnings,
                ...reportedUsage,
            };
        }
        const saved = this.imageStorage.saveImage(generated.base64Data, request.outputPath, generated.mimeType);
        if (!saved.success || !saved.filePath) {
            if (saved.internalError) {
                this.logger.warn("Saving generated image failed", {
                    error: saved.internalError,
                    errorCode: saved.errorCode,
                });
            }
            return {
                success: false,
                errorCode: saved.errorCode || "FILE_SAVE_FAILED",
                error: saved.error || "Failed to save generated image",
                prompt: request.prompt,
                ...reportedShape,
                model: selectedModel,
                mimeType: generated.mimeType,
                outputDirectory: this.imageStorage.getOutputDirectory(),
                warnings,
                ...reportedUsage,
            };
        }
        const durationMs = Date.now() - startedAt;
        this.logger.info("Image generated successfully", {
            filePath: saved.filePath,
            provider,
            model: selectedModel,
            durationMs,
        });
        return {
            success: true,
            filePath: saved.filePath,
            resourceUri: pathToFileURL(saved.filePath).href,
            mimeType: generated.mimeType,
            ...readImageDimensions(Buffer.from(generated.base64Data, "base64")),
            prompt: request.prompt,
            ...reportedShape,
            model: selectedModel,
            outputDirectory: this.imageStorage.getOutputDirectory(),
            warnings: warnings.length > 0 ? warnings : undefined,
            ...reportedUsage,
        };
    }
}
