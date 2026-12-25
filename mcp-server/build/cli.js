#!/usr/bin/env node
/**
 * Standalone CLI for generating images using Cloudflare Workers AI, Google Gemini or OpenAI.
 * This path does not require the MCP server or stdio transport.
 *
 * Usage:
 *   node build/cli.bundle.js --prompt "..." --output "./image.png" --aspect-ratio "16:9"
 */
import { parseArgs } from "node:util";
import { MediaPipelineService } from "./media-pipeline-service.js";
import { createAssetArgsSchema } from "./schemas.js";
import { createLogger, createRuntimeConfig, hasAnyApiKey } from "./runtime.js";
import { ASPECT_RATIOS } from "./types.js";
function printHelp() {
    console.log(`
Usage: node build/cli.bundle.js [options]

Options:
  -p, --prompt <text>        Image description (required)
  -o, --output <path>        Output file path (optional, auto-generated if not provided)
  -a, --aspect-ratio <ratio> Aspect ratio: ${ASPECT_RATIOS.join(", ")} (default: 1:1)
  -s, --size <WxH>           Exact size in pixels instead of a ratio, e.g. 1200x630 (Cloudflare only)
  -m, --model <model>        Model to use (@cf/* → Cloudflare, gpt-image*/dall-e* → OpenAI, others → Gemini; validated dynamically)
  -r, --reference-images <paths>  Reference image paths (PNG/JPEG/WebP, repeatable or comma-separated, max 5; Cloudflare klein: max 4, PNG/JPEG)
      --mask <path>          PNG mask marking the region to repaint (OpenAI only, requires --reference-images)
  -b, --background <mode>    auto, transparent or opaque (OpenAI only)
  -f, --output-format <fmt>  png, jpeg or webp (OpenAI only)
  -d, --output-dir <dir>     Output directory (default: current directory)
  -t, --timeout-ms <ms>      Request timeout in milliseconds (all providers)
  -l, --log-level <level>    Logging level: error, warn, info, debug
      --budget               Show today's Cloudflare usage and what is left, without generating
  -h, --help                 Show this help message

Environment (at least one provider required):
  CLOUDFLARE_ACCOUNT_ID      Your Cloudflare account ID (free Workers AI allocation)
  CLOUDFLARE_API_TOKEN       Cloudflare API token with the Workers AI permission
  CLOUDFLARE_DEFAULT_MODEL   Preferred default Cloudflare model (optional, default @cf/black-forest-labs/flux-2-klein-4b)
  CLOUDFLARE_DAILY_NEURON_CAP  Refuse images past this many neurons a day (optional)
  GEMINI_API_KEY             Your Gemini API key
  OPENAI_API_KEY             Your OpenAI API key
  GEMINI_DEFAULT_MODEL       Preferred default model (optional)
  OPENAI_DEFAULT_MODEL       Preferred default OpenAI model (optional, default gpt-image-2)
  IMAGE_PROVIDER             cloudflare, gemini or openai — provider used when --model is omitted (optional)
  GEMINI_REQUEST_TIMEOUT_MS  Request timeout in milliseconds (optional)
  IMAGE_OUTPUT_DIR           Default output directory (overridden by --output-dir)
  MEDIA_PIPELINE_LOG_LEVEL   Logging level for stderr diagnostics (optional)
  MEDIA_PIPELINE_STATE_DIR   Where daily usage is remembered (optional, default ~/.media-pipeline)

Examples:
  node build/cli.bundle.js -p "A sunset over mountains" -o "./sunset.png"
  node build/cli.bundle.js --prompt "Hero image for tech startup" --aspect-ratio "16:9"
  node build/cli.bundle.js -p "Clay mug on linen" --size 1200x630 -o "./og.jpg"
  node build/cli.bundle.js --budget
  node build/cli.bundle.js -p "Product photo" --model gpt-image-2 -o "./product.png"
  node build/cli.bundle.js -p "Empty state illustration" -m @cf/black-forest-labs/flux-2-klein-9b -r "./approved-hero.png"
  node build/cli.bundle.js -p "Logo variant" -r "./ref1.png,./ref2.png" -r "./ref3.png"
`);
}
function parseSize(value) {
    const match = /^(\d+)x(\d+)$/i.exec(value.trim());
    if (!match) {
        throw new Error(`--size must look like 1200x630; got "${value}"`);
    }
    return { width: Number(match[1]), height: Number(match[2]) };
}
async function main() {
    try {
        const { values } = parseArgs({
            options: {
                prompt: { type: "string", short: "p" },
                output: { type: "string", short: "o" },
                "aspect-ratio": { type: "string", short: "a" },
                size: { type: "string", short: "s" },
                model: { type: "string", short: "m" },
                "reference-images": { type: "string", short: "r", multiple: true },
                mask: { type: "string" },
                background: { type: "string", short: "b" },
                "output-format": { type: "string", short: "f" },
                "output-dir": { type: "string", short: "d" },
                "timeout-ms": { type: "string", short: "t" },
                "log-level": { type: "string", short: "l" },
                budget: { type: "boolean", default: false },
                help: { type: "boolean", short: "h", default: false },
            },
            strict: true,
        });
        // Show help if requested
        if (values.help) {
            printHelp();
            process.exit(0);
        }
        if (values.budget) {
            // The service creates its output directory, which a read-only command must not do.
            const config = createRuntimeConfig({ ...process.env, IMAGE_OUTPUT_DIR: process.cwd() });
            const service = new MediaPipelineService(config, createLogger("cli", config.logLevel));
            const budget = service.getBudget();
            console.log(JSON.stringify(budget, null, 2));
            process.exit(budget.success ? 0 : 1);
        }
        const size = values.size === undefined ? undefined : parseSize(values.size);
        const referenceImagesRaw = values["reference-images"];
        const referenceImages = referenceImagesRaw
            ?.flatMap((entry) => entry.split(","))
            .map((entry) => entry.trim())
            .filter((entry) => entry.length > 0);
        const parsedArgs = createAssetArgsSchema.safeParse({
            prompt: values.prompt,
            outputPath: values.output,
            aspectRatio: values["aspect-ratio"] ?? (size ? undefined : "1:1"),
            ...size,
            model: values.model,
            referenceImages: referenceImages && referenceImages.length > 0 ? referenceImages : undefined,
            mask: values.mask,
            background: values.background,
            outputFormat: values["output-format"],
        });
        if (!parsedArgs.success) {
            const issue = parsedArgs.error.issues[0];
            console.log(JSON.stringify({
                success: false,
                errorCode: "VALIDATION_ERROR",
                error: issue
                    ? issue.code === "custom" ? `${issue.path.join(".")} ${issue.message}` : issue.message
                    : "Invalid CLI arguments",
            }));
            process.exit(1);
        }
        const runtimeConfig = createRuntimeConfig({
            ...process.env,
            IMAGE_OUTPUT_DIR: values["output-dir"] ??
                process.env.IMAGE_OUTPUT_DIR ??
                process.cwd(),
            GEMINI_REQUEST_TIMEOUT_MS: values["timeout-ms"] ||
                process.env.GEMINI_REQUEST_TIMEOUT_MS,
            MEDIA_PIPELINE_LOG_LEVEL: values["log-level"] ||
                process.env.MEDIA_PIPELINE_LOG_LEVEL,
        });
        const logger = createLogger("cli", runtimeConfig.logLevel);
        if (!hasAnyApiKey(runtimeConfig)) {
            console.log(JSON.stringify({
                success: false,
                errorCode: "CONFIG_ERROR",
                error: "No provider configured: set CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN, GEMINI_API_KEY and/or OPENAI_API_KEY",
            }));
            process.exit(1);
        }
        const service = new MediaPipelineService(runtimeConfig, logger);
        const result = await service.createAsset(parsedArgs.data);
        console.log(JSON.stringify(result));
        if (!result.success) {
            process.exit(1);
        }
    }
    catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.log(JSON.stringify({
            success: false,
            errorCode: "CLI_ERROR",
            error: `CLI error: ${errorMessage}`
        }));
        process.exit(1);
    }
}
main();
