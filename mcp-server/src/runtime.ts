import os from "node:os";
import path from "node:path";
import {
  DEFAULT_CLOUDFLARE_IMAGE_MODEL,
  DEFAULT_LOG_LEVEL,
  DEFAULT_REQUEST_TIMEOUT_MS,
  FALLBACK_IMAGE_MODELS,
  FALLBACK_OPENAI_IMAGE_MODELS,
} from "./types.js";
import type {
  GeminiModel,
  ImageProvider,
  LogLevel,
  RuntimeConfig,
} from "./types.js";

const LOG_LEVEL_PRIORITY: Record<LogLevel, number> = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

export interface Logger {
  error(message: string, meta?: unknown): void;
  warn(message: string, meta?: unknown): void;
  info(message: string, meta?: unknown): void;
  debug(message: string, meta?: unknown): void;
}

export function formatErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

export function parseLogLevel(value?: string): LogLevel {
  const normalized = value?.trim().toLowerCase();
  if (
    normalized === "error" ||
    normalized === "warn" ||
    normalized === "info" ||
    normalized === "debug"
  ) {
    return normalized;
  }

  return DEFAULT_LOG_LEVEL;
}

export function parseRequestTimeoutMs(value?: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return DEFAULT_REQUEST_TIMEOUT_MS;
  }

  return Math.floor(parsed);
}

/**
 * Reads a setting, treating a placeholder the host left unexpanded (such as
 * ${user_config.GEMINI_API_KEY} for a field the user skipped) as not set.
 */
function readSetting(value: string | undefined): string {
  const trimmed = value?.trim() ?? "";
  return /^\$\{[^}]*\}$/.test(trimmed) ? "" : trimmed;
}

/**
 * The cap protects against spending, so a value that cannot be read stops the
 * program instead of being ignored.
 */
export function parseDailyNeuronCap(value?: string): number | undefined {
  const setting = readSetting(value);
  if (!setting) {
    return undefined;
  }

  const cap = Number(setting);
  if (!Number.isFinite(cap) || cap < 0) {
    throw new Error(
      `CLOUDFLARE_DAILY_NEURON_CAP must be a number of neurons such as 8000; got "${setting}".`
    );
  }

  return cap;
}

function resolveDirectory(value: string | undefined, defaultName: string): string {
  const homeDirectory = os.homedir();
  const trimmedValue = value?.trim();

  if (!trimmedValue) {
    return path.join(homeDirectory, defaultName);
  }

  const expandedValue = trimmedValue
    .replace(/\$\{HOME\}/g, homeDirectory)
    .replace(/\$HOME/g, homeDirectory)
    .replace(/\$\{USERPROFILE\}/g, homeDirectory)
    .replace(/%USERPROFILE%/g, homeDirectory)
    .replace(/^~(?=[\\/]|$)/, homeDirectory);

  if (expandedValue.includes("${")) {
    return path.join(homeDirectory, defaultName);
  }

  return path.isAbsolute(expandedValue)
    ? expandedValue
    : path.resolve(expandedValue);
}

export function getFallbackImageModels(
  configuredDefaultModel: GeminiModel
): string[] {
  return [...new Set([configuredDefaultModel, ...FALLBACK_IMAGE_MODELS])];
}

export function resolveDefaultModel(
  availableModels: string[],
  configuredDefaultModel: GeminiModel
): GeminiModel {
  if (availableModels.includes(configuredDefaultModel)) {
    return configuredDefaultModel;
  }

  return availableModels[0] || configuredDefaultModel;
}

export function parseImageProvider(
  value: string | undefined,
  geminiApiKey: string,
  openaiApiKey: string,
  cloudflareConfigured: boolean = false
): ImageProvider {
  const normalized = value?.trim().toLowerCase();
  if (
    normalized === "gemini" ||
    normalized === "openai" ||
    normalized === "cloudflare"
  ) {
    return normalized;
  }

  if (!geminiApiKey && openaiApiKey) {
    return "openai";
  }

  if (!geminiApiKey && cloudflareConfigured) {
    return "cloudflare";
  }

  return "gemini";
}

/** Workers AI calls need both halves: the account in the URL and the token in the header. */
export function hasCloudflareCredentials(config: RuntimeConfig): boolean {
  return Boolean(config.cloudflareAccountId && config.cloudflareApiToken);
}

export function hasAnyApiKey(config: RuntimeConfig): boolean {
  return Boolean(
    config.geminiApiKey || config.openaiApiKey || hasCloudflareCredentials(config)
  );
}

export function createRuntimeConfig(
  env: NodeJS.ProcessEnv = process.env
): RuntimeConfig {
  const geminiApiKey = readSetting(env.GEMINI_API_KEY);
  const openaiApiKey = readSetting(env.OPENAI_API_KEY);
  const cloudflareAccountId = readSetting(env.CLOUDFLARE_ACCOUNT_ID);
  const cloudflareApiToken = readSetting(env.CLOUDFLARE_API_TOKEN);

  return {
    geminiApiKey,
    openaiApiKey,
    cloudflareAccountId,
    cloudflareApiToken,
    geminiDefaultModel:
      readSetting(env.GEMINI_DEFAULT_MODEL) || FALLBACK_IMAGE_MODELS[0],
    openaiDefaultModel:
      readSetting(env.OPENAI_DEFAULT_MODEL) || FALLBACK_OPENAI_IMAGE_MODELS[0],
    cloudflareDefaultModel:
      readSetting(env.CLOUDFLARE_DEFAULT_MODEL) || DEFAULT_CLOUDFLARE_IMAGE_MODEL,
    defaultProvider: parseImageProvider(
      env.IMAGE_PROVIDER,
      geminiApiKey,
      openaiApiKey,
      Boolean(cloudflareAccountId && cloudflareApiToken)
    ),
    outputDirectory: resolveDirectory(env.IMAGE_OUTPUT_DIR, "generated-images"),
    stateDirectory: resolveDirectory(env.MEDIA_PIPELINE_STATE_DIR, ".media-pipeline"),
    cloudflareDailyNeuronCap: parseDailyNeuronCap(env.CLOUDFLARE_DAILY_NEURON_CAP),
    requestTimeoutMs: parseRequestTimeoutMs(env.GEMINI_REQUEST_TIMEOUT_MS),
    logLevel: parseLogLevel(env.MEDIA_PIPELINE_LOG_LEVEL),
  };
}

function serializeMeta(meta?: unknown): string {
  if (meta === undefined) {
    return "";
  }

  try {
    return ` ${JSON.stringify(meta)}`;
  } catch {
    return " [meta-unserializable]";
  }
}

export function createLogger(component: string, configuredLevel?: string): Logger {
  const level = parseLogLevel(configuredLevel);

  function emit(targetLevel: LogLevel, message: string, meta?: unknown): void {
    if (LOG_LEVEL_PRIORITY[targetLevel] > LOG_LEVEL_PRIORITY[level]) {
      return;
    }

    const timestamp = new Date().toISOString();
    console.error(
      `[${timestamp}] [media-pipeline] [${component}] [${targetLevel}] ${message}${serializeMeta(meta)}`
    );
  }

  return {
    error(message, meta) {
      emit("error", message, meta);
    },
    warn(message, meta) {
      emit("warn", message, meta);
    },
    info(message, meta) {
      emit("info", message, meta);
    },
    debug(message, meta) {
      emit("debug", message, meta);
    },
  };
}
