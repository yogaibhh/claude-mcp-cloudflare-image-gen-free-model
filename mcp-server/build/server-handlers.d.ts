import type { McpServer } from "@modelcontextprotocol/server";
import type { Logger } from "./runtime.js";
import type { AssetBudgetResponse, CreateAssetRequest, CreateAssetResponse } from "./types.js";
type ToolContent = {
    type: "text";
    text: string;
} | {
    type: "resource_link";
    uri: string;
    name: string;
    title: string;
    description: string;
    mimeType?: string;
};
export interface MediaPipelineServiceLike {
    createAsset(request: CreateAssetRequest): Promise<CreateAssetResponse>;
    getBudget(): AssetBudgetResponse;
    getOutputDirectory(): string;
}
export interface CreateAssetToolDependencies {
    mediaPipelineService: MediaPipelineServiceLike;
    logger: Logger;
}
export declare const CREATE_ASSET_TOOL_NAME = "create_asset";
export declare const CREATE_ASSET_TOOL_CONFIG: {
    readonly title: "Create Asset";
    readonly description: "Generate an image with Cloudflare Workers AI (free FLUX.2 models), Google Gemini or OpenAI (gpt-image-2), save it within the configured output directory, and return the saved file path plus structured metadata. The model name selects the provider: @cf/* models route to Cloudflare, gpt-image*/dall-e* models to OpenAI, all others to Gemini.";
    readonly inputSchema: import("@modelcontextprotocol/server").StandardSchemaWithJSON<unknown, unknown>;
    readonly outputSchema: import("@modelcontextprotocol/server").StandardSchemaWithJSON<CreateAssetResponse, CreateAssetResponse>;
    readonly annotations: {
        readonly readOnlyHint: false;
        readonly destructiveHint: false;
        readonly idempotentHint: false;
        readonly openWorldHint: true;
    };
};
export declare const ASSET_BUDGET_TOOL_NAME = "asset_budget";
export declare const ASSET_BUDGET_TOOL_CONFIG: {
    readonly title: "Asset Budget";
    readonly description: "Show how much of Cloudflare's free daily allocation create_asset has used today, how many more images fit per model, and when it resets. Reads a local file: it sends no request and costs nothing. Call it before planning a set of several assets.";
    readonly inputSchema: import("@modelcontextprotocol/server").StandardSchemaWithJSON<unknown, unknown>;
    readonly outputSchema: import("@modelcontextprotocol/server").StandardSchemaWithJSON<AssetBudgetResponse, AssetBudgetResponse>;
    readonly annotations: {
        readonly readOnlyHint: true;
        readonly destructiveHint: false;
        readonly idempotentHint: true;
        readonly openWorldHint: false;
    };
};
export declare function createToolCallResult(result: CreateAssetResponse): {
    isError: boolean;
    structuredContent: CreateAssetResponse;
    content: ToolContent[];
};
export declare function registerCreateAssetTool(server: McpServer, dependencies: CreateAssetToolDependencies): import("@modelcontextprotocol/server").RegisteredTool;
export declare function registerAssetBudgetTool(server: McpServer, dependencies: CreateAssetToolDependencies): import("@modelcontextprotocol/server").RegisteredTool;
export declare function handleAssetBudgetToolCall(dependencies: CreateAssetToolDependencies): {
    isError: boolean;
    structuredContent: AssetBudgetResponse;
    content: {
        type: "text";
        text: string;
    }[];
};
export declare function handleCreateAssetToolCall(args: unknown, dependencies: CreateAssetToolDependencies): Promise<{
    isError: boolean;
    structuredContent: CreateAssetResponse;
    content: ToolContent[];
}>;
export {};
