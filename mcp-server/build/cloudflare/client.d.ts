import type { GenerateImageInput, GenerateImageResult, ImageProviderClient } from "../types.js";
export interface CloudflareConfig {
    accountId: string;
    apiToken: string;
    requestTimeoutMs: number;
    retryDelaysMs?: number[];
    /** Injectable for tests; defaults to the global fetch. */
    fetchImpl?: typeof fetch;
}
export declare class CloudflareImageClient implements ImageProviderClient {
    private readonly config;
    private readonly fetchImpl;
    private readonly retryDelaysMs;
    constructor(config: CloudflareConfig);
    generateImage(input: GenerateImageInput): Promise<GenerateImageResult>;
    private buildRequest;
    private sendWithRetry;
    private send;
    /** Checks what came back and brings it to the exact size, if one was asked for. */
    private finishImage;
}
