#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { MediaPipelineService } from "./media-pipeline-service.js";
import { createLogger, createRuntimeConfig, formatErrorMessage, hasAnyApiKey, } from "./runtime.js";
import { registerAssetBudgetTool, registerCreateAssetTool } from "./server-handlers.js";
import { SERVER_VERSION } from "./version.js";
function loadRuntimeConfig() {
    try {
        return createRuntimeConfig();
    }
    catch (error) {
        createLogger("server").error("Invalid configuration", { error: formatErrorMessage(error) });
        process.exit(1);
    }
}
const runtimeConfig = loadRuntimeConfig();
const logger = createLogger("server", runtimeConfig.logLevel);
if (!hasAnyApiKey(runtimeConfig)) {
    logger.error("At least one provider is required: set CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN, GEMINI_API_KEY and/or OPENAI_API_KEY");
    process.exit(1);
}
const mediaPipelineService = new MediaPipelineService(runtimeConfig, logger);
/**
 * Builds one MCP server instance. `serveStdio` calls this once per
 * connection, after the opening exchange has selected the protocol era, so
 * the same registrations serve both modern (2026-07-28) and legacy
 * (2025-era) clients such as Claude Code / Claude Desktop.
 */
function createServer() {
    const server = new McpServer({
        name: "media-pipeline",
        version: SERVER_VERSION,
    }, {
        capabilities: {
            tools: {},
        },
        cacheHints: {
            "tools/list": {
                ttlMs: 300000,
                cacheScope: "public",
            },
        },
    });
    registerCreateAssetTool(server, { mediaPipelineService, logger });
    registerAssetBudgetTool(server, { mediaPipelineService, logger });
    return server;
}
// Start server
function main() {
    process.on("uncaughtException", (error) => {
        logger.error("Uncaught exception", { error: formatErrorMessage(error) });
        process.exit(1);
    });
    process.on("unhandledRejection", (reason) => {
        logger.error("Unhandled promise rejection", { error: formatErrorMessage(reason) });
    });
    const handle = serveStdio(createServer, {
        onerror: (error) => {
            logger.error("Transport error", { error: formatErrorMessage(error) });
        },
    });
    process.on("SIGINT", () => {
        void handle
            .close()
            .catch((error) => {
            logger.error("Server shutdown failed", { error: formatErrorMessage(error) });
        })
            .finally(() => {
            process.exit(0);
        });
    });
    logger.info("Media Pipeline MCP Server started", {
        defaultProvider: runtimeConfig.defaultProvider,
        geminiDefaultModel: runtimeConfig.geminiDefaultModel,
        openaiDefaultModel: runtimeConfig.openaiDefaultModel,
        cloudflareDefaultModel: runtimeConfig.cloudflareDefaultModel,
        outputDirectory: mediaPipelineService.getOutputDirectory(),
        requestTimeoutMs: runtimeConfig.requestTimeoutMs,
    });
}
try {
    main();
}
catch (error) {
    logger.error("Server startup failed", { error: formatErrorMessage(error) });
    process.exit(1);
}
