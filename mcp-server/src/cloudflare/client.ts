import { sniffImageMimeType } from "../reference-images.js";
import { DEFAULT_REQUEST_TIMEOUT_MS } from "../types.js";
import type {
  GenerateImageInput,
  GenerateImageResult,
  ImageProviderClient,
} from "../types.js";
import { describeCloudflareFailure, describeNetworkFailure } from "./errors.js";
import type { CloudflareEnvelope, CloudflareFailure } from "./errors.js";
import {
  CLOUDFLARE_IMAGE_MODEL_IDS,
  CLOUDFLARE_IMAGE_MODELS,
} from "./models.js";
import type { CloudflareModelSpec } from "./models.js";
import { estimateNeurons, readReportedNeurons } from "./neurons.js";
import { prepareCloudflareReferenceImage } from "./references.js";
import { cropToExactSize, DEFAULT_SQUARE_SIZE, planCloudflareSize } from "./sizing.js";
import type { ImageSize } from "./sizing.js";

const CLOUDFLARE_API_BASE_URL = "https://api.cloudflare.com/client/v4/accounts";

/** Waits between attempts, so a request is sent at most three times. */
const DEFAULT_RETRY_DELAYS_MS = [1_000, 3_000];

export interface CloudflareConfig {
  accountId: string;
  apiToken: string;
  requestTimeoutMs: number;
  retryDelaysMs?: number[];
  /** Injectable for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
}

interface CloudflareRequest {
  url: string;
  headers: Record<string, string>;
  body: FormData | string;
}

type AttemptOutcome =
  | { ok: true; imageData: Buffer | undefined; neurons: number | undefined }
  | { ok: false; failure: CloudflareFailure; neurons: number | undefined };

function parseJson(text: string): CloudflareEnvelope | undefined {
  try {
    return JSON.parse(text) as CloudflareEnvelope;
  } catch {
    return undefined;
  }
}

function reject(errorCode: string, error: string): GenerateImageResult {
  return { success: false, errorCode, error };
}

/**
 * Finds anything the model cannot honour. Runs before the request goes out, so
 * such a request never spends any of the daily allocation.
 */
function findUnsupportedInput(
  input: GenerateImageInput,
  modelName: string,
  spec: CloudflareModelSpec
): GenerateImageResult | null {
  if (input.mask) {
    return reject(
      "OPTION_UNSUPPORTED_BY_MODEL",
      "mask is not supported by Cloudflare models; it is an OpenAI-only option."
    );
  }

  if (input.background === "transparent") {
    return reject(
      "OPTION_UNSUPPORTED_BY_MODEL",
      'background: "transparent" is not supported by Cloudflare models; they always return an opaque image.'
    );
  }

  if (spec.maxPromptLength && input.prompt.length > spec.maxPromptLength) {
    return reject(
      "PROMPT_TOO_LONG",
      `${modelName} accepts prompts up to ${spec.maxPromptLength} characters; got ${input.prompt.length}.`
    );
  }

  const referenceImages = input.referenceImages ?? [];
  if (referenceImages.length > spec.maxReferenceImages) {
    return reject(
      "TOO_MANY_REFERENCE_IMAGES",
      spec.maxReferenceImages === 0
        ? `${modelName} does not accept reference images. Use @cf/black-forest-labs/flux-2-klein-4b or flux-2-klein-9b for reference-guided generation.`
        : `${modelName} accepts at most ${spec.maxReferenceImages} reference images; got ${referenceImages.length}.`
    );
  }

  const webpReference = referenceImages.find((ref) => ref.mimeType === "image/webp");
  if (webpReference) {
    return reject(
      "REFERENCE_IMAGE_UNSUPPORTED_TYPE",
      `Reference image "${webpReference.filePath}" is WebP, which cannot be resized for Cloudflare models; convert it to PNG or JPEG.`
    );
  }

  return null;
}

export class CloudflareImageClient implements ImageProviderClient {
  private readonly config: CloudflareConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly retryDelaysMs: number[];

  constructor(config: CloudflareConfig) {
    this.config = config;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.retryDelaysMs = config.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  }

  async generateImage(input: GenerateImageInput): Promise<GenerateImageResult> {
    const modelName = input.model ?? "";
    const spec = CLOUDFLARE_IMAGE_MODELS[modelName];

    if (!spec) {
      return reject(
        "INVALID_MODEL",
        `Unsupported Cloudflare model: ${modelName}. Supported models: ${CLOUDFLARE_IMAGE_MODEL_IDS.join(", ")}`
      );
    }

    const unsupported = findUnsupportedInput(input, modelName, spec);
    if (unsupported) {
      return unsupported;
    }

    const sizePlan = planCloudflareSize(modelName, spec, input);
    if (!sizePlan.ok) {
      return reject("INVALID_SIZE", sizePlan.error);
    }

    const warnings: string[] = [];
    if (!sizePlan.request && input.aspectRatio && input.aspectRatio !== "1:1") {
      warnings.push(
        `${modelName} does not accept a size; generated at its default square size instead of ${input.aspectRatio}.`
      );
    }

    const timeoutMs = input.timeoutMs || this.config.requestTimeoutMs || DEFAULT_REQUEST_TIMEOUT_MS;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const request = await this.buildRequest(input, modelName, spec, sizePlan.request);
      const { outcome, attempts } = await this.sendWithRetry(
        request,
        controller.signal,
        Date.now() + timeoutMs
      );

      if (!outcome.ok) {
        const { errorCode, error, internalError } = outcome.failure;
        return {
          success: false,
          errorCode,
          error: attempts > 1 ? `${error} Tried ${attempts} times.` : error,
          internalError,
          warnings,
          ...(outcome.neurons === undefined
            ? {}
            : { usage: { neurons: outcome.neurons, source: "reported" as const } }),
        };
      }

      if (attempts > 1) {
        warnings.push(`Cloudflare was briefly unavailable; the image came through on attempt ${attempts}.`);
      }

      const usage: GenerateImageResult["usage"] =
        outcome.neurons === undefined
          ? {
              neurons: estimateNeurons(
                modelName,
                sizePlan.request ?? DEFAULT_SQUARE_SIZE,
                input.referenceImages?.length
              ),
              source: "estimated",
            }
          : { neurons: outcome.neurons, source: "reported" };

      return await this.finishImage(input, outcome.imageData, sizePlan.exact, usage, warnings);
    } catch (error) {
      if (controller.signal.aborted) {
        return {
          success: false,
          errorCode: "REQUEST_TIMEOUT",
          error: `Image generation timed out after ${timeoutMs}ms.`,
          internalError: error instanceof Error ? error.message : String(error),
        };
      }

      return {
        success: false,
        errorCode: "CLOUDFLARE_API_ERROR",
        error: "Cloudflare Workers AI image generation failed.",
        internalError: error instanceof Error ? error.message : String(error),
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private async buildRequest(
    input: GenerateImageInput,
    modelName: string,
    spec: CloudflareModelSpec,
    size: ImageSize | null
  ): Promise<CloudflareRequest> {
    const url = `${CLOUDFLARE_API_BASE_URL}/${encodeURIComponent(this.config.accountId)}/ai/run/${modelName}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.config.apiToken}`,
    };

    if (spec.requestFormat === "json") {
      headers["Content-Type"] = "application/json";
      return { url, headers, body: JSON.stringify({ prompt: input.prompt, ...size }) };
    }

    const form = new FormData();
    form.append("prompt", input.prompt);
    if (size) {
      form.append("width", String(size.width));
      form.append("height", String(size.height));
    }

    for (const [index, reference] of (input.referenceImages ?? []).entries()) {
      const prepared = await prepareCloudflareReferenceImage(reference);
      form.append(
        `input_image_${index}`,
        new Blob([new Uint8Array(prepared.data)], { type: prepared.mimeType }),
        `reference-${index}.${prepared.mimeType === "image/jpeg" ? "jpg" : "png"}`
      );
    }

    // fetch derives the multipart Content-Type, boundary included, from the FormData.
    return { url, headers, body: form };
  }

  private async sendWithRetry(
    request: CloudflareRequest,
    signal: AbortSignal,
    deadline: number
  ): Promise<{ outcome: AttemptOutcome; attempts: number }> {
    for (let attempts = 1; ; attempts += 1) {
      const outcome = await this.send(request, signal);
      const delayMs = this.retryDelaysMs[attempts - 1];

      // Waiting past the deadline would replace the real reason with a timeout.
      if (
        outcome.ok ||
        !outcome.failure.retryable ||
        delayMs === undefined ||
        Date.now() + delayMs >= deadline
      ) {
        return { outcome, attempts };
      }

      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  private async send(request: CloudflareRequest, signal: AbortSignal): Promise<AttemptOutcome> {
    let response: Response;
    try {
      response = await this.fetchImpl(request.url, {
        method: "POST",
        headers: request.headers,
        body: request.body,
        signal,
      });
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }
      return { ok: false, failure: describeNetworkFailure(error), neurons: undefined };
    }

    const neurons = readReportedNeurons(response.headers);
    const contentType = response.headers.get("content-type") ?? "";

    if (response.ok && contentType.startsWith("image/")) {
      return { ok: true, imageData: Buffer.from(await response.arrayBuffer()), neurons };
    }

    const text = await response.text();
    const envelope = parseJson(text);

    if (!response.ok || envelope?.success === false) {
      return {
        ok: false,
        failure: describeCloudflareFailure(response.status, envelope, text),
        neurons,
      };
    }

    const base64Data = envelope?.result?.image ?? envelope?.image;
    return {
      ok: true,
      imageData: base64Data ? Buffer.from(base64Data, "base64") : undefined,
      neurons,
    };
  }

  /** Checks what came back and brings it to the exact size, if one was asked for. */
  private async finishImage(
    input: GenerateImageInput,
    imageData: Buffer | undefined,
    exactSize: ImageSize | null,
    usage: GenerateImageResult["usage"],
    warnings: string[]
  ): Promise<GenerateImageResult> {
    if (!imageData || imageData.length === 0) {
      return {
        success: false,
        errorCode: "CLOUDFLARE_EMPTY_RESPONSE",
        error: "Cloudflare did not return a generated image.",
        warnings,
        usage,
      };
    }

    const mimeType = sniffImageMimeType(imageData);
    if (!mimeType) {
      return {
        success: false,
        errorCode: "CLOUDFLARE_UNRECOGNIZED_IMAGE",
        error: "Cloudflare returned data that is not a PNG, JPEG or WebP image.",
        warnings,
        usage,
      };
    }

    if (input.outputFormat && `image/${input.outputFormat}` !== mimeType) {
      warnings.push(
        `outputFormat "${input.outputFormat}" is not supported by Cloudflare models; saved as ${mimeType} as returned.`
      );
    }

    let finalData = imageData;
    if (exactSize) {
      // The image is already paid for, so a failed crop keeps it and says so.
      const cropped = await cropToExactSize(imageData, mimeType, exactSize).catch(() => null);
      if (cropped) {
        finalData = cropped;
      } else {
        warnings.push(
          `Could not crop the image to exactly ${exactSize.width}x${exactSize.height}; saved it at the size Cloudflare returned.`
        );
      }
    }

    return {
      success: true,
      base64Data: finalData.toString("base64"),
      mimeType,
      warnings: warnings.length > 0 ? warnings : undefined,
      usage,
    };
  }
}
