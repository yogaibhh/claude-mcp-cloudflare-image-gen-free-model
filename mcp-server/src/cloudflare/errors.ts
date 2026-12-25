export interface CloudflareApiError {
  code?: number;
  message?: string;
}

export interface CloudflareEnvelope {
  success?: boolean;
  errors?: CloudflareApiError[];
  result?: { image?: string };
  image?: string;
}

export interface CloudflareFailure {
  errorCode: string;
  error: string;
  internalError: string;
  /** True only when the same request can succeed a moment later. */
  retryable: boolean;
}

/** Internal codes from developers.cloudflare.com/workers-ai/platform/errors. */
const QUOTA_CODES = [3036, 4006];
const CAPACITY_CODES = [3040];
const PAID_PLAN_CODES = [5035];
const ACCOUNT_RESTRICTED_CODES = [3023, 3041, 5016, 5018];
const MODEL_UNAVAILABLE_CODES = [3042, 5007, 5028];

/**
 * Turns a non-2xx Workers AI response into a caller-facing failure.
 *
 * HTTP status alone is not enough: Cloudflare answers 429 both when the daily
 * allocation is gone (nothing to do until it resets) and when a model is briefly
 * out of capacity (try again), and 403 both for bad credentials and for models
 * that need a paid plan. The internal code decides, the status is the fallback.
 *
 * 4xx answers describe the caller's own request, so their text is passed
 * through; 5xx stays generic.
 */
export function describeCloudflareFailure(
  status: number,
  body: CloudflareEnvelope | undefined,
  rawText: string
): CloudflareFailure {
  const apiMessage =
    body?.errors?.map((entry) => entry.message).filter(Boolean).join("; ") ||
    rawText.slice(0, 500) ||
    `HTTP ${status}`;
  const internalError = `HTTP ${status}: ${apiMessage}`;
  const hasCode = (codes: number[]) =>
    body?.errors?.some((entry) => entry.code !== undefined && codes.includes(entry.code)) ??
    false;

  if (hasCode(QUOTA_CODES) || /free allocation/i.test(apiMessage)) {
    return {
      errorCode: "CLOUDFLARE_QUOTA_EXCEEDED",
      error: `Cloudflare Workers AI daily free allocation is used up (it resets at 00:00 UTC). The API answers: "${apiMessage}"`,
      internalError,
      retryable: false,
    };
  }

  if (hasCode(CAPACITY_CODES)) {
    return {
      errorCode: "CLOUDFLARE_BUSY",
      error: `Cloudflare is temporarily out of capacity for this model. Your daily allocation is not the problem; try again in a minute. The API answers: "${apiMessage}"`,
      internalError,
      retryable: true,
    };
  }

  if (status === 429) {
    return {
      errorCode: "CLOUDFLARE_RATE_LIMITED",
      error: `Cloudflare is rate limiting these requests; wait a minute before trying again. The API answers: "${apiMessage}"`,
      internalError,
      retryable: true,
    };
  }

  if (hasCode(PAID_PLAN_CODES)) {
    return {
      errorCode: "CLOUDFLARE_PAID_PLAN_REQUIRED",
      error: `This model needs the Workers Paid plan; the credentials are fine. Use @cf/black-forest-labs/flux-2-klein-4b on the free plan. The API answers: "${apiMessage}"`,
      internalError,
      retryable: false,
    };
  }

  if (hasCode(ACCOUNT_RESTRICTED_CODES)) {
    return {
      errorCode: "CLOUDFLARE_ACCOUNT_RESTRICTED",
      error: `This Cloudflare account may not use the model. The API answers: "${apiMessage}"`,
      internalError,
      retryable: false,
    };
  }

  if (hasCode(MODEL_UNAVAILABLE_CODES) || status === 410) {
    return {
      errorCode: "CLOUDFLARE_MODEL_UNAVAILABLE",
      error: `Cloudflare no longer serves this model. The API answers: "${apiMessage}"`,
      internalError,
      retryable: false,
    };
  }

  if (status === 401 || status === 403) {
    return {
      errorCode: "CLOUDFLARE_AUTH_ERROR",
      error: `Cloudflare rejected the credentials: check CLOUDFLARE_ACCOUNT_ID and that CLOUDFLARE_API_TOKEN has the Workers AI permission. The API answers: "${apiMessage}"`,
      internalError,
      retryable: false,
    };
  }

  if (status >= 400 && status < 500) {
    return {
      errorCode: "CLOUDFLARE_API_ERROR",
      error: `Cloudflare rejected the request: ${apiMessage}`,
      internalError,
      retryable: false,
    };
  }

  return {
    errorCode: "CLOUDFLARE_API_ERROR",
    error: "Cloudflare Workers AI image generation failed.",
    internalError,
    retryable: status >= 500,
  };
}

/** Failures that happen before the request can have reached Cloudflare. */
const UNSENT_REQUEST_CODES = new Set([
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ENETUNREACH",
  "ENOTFOUND",
  "UND_ERR_CONNECT_TIMEOUT",
]);

/**
 * Describes a fetch that threw. Only failures to connect are retryable: once a
 * request may have arrived, Cloudflare may have billed it, and sending it again
 * could spend the allocation twice for one image.
 */
export function describeNetworkFailure(error: unknown): CloudflareFailure {
  const internalError = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined;
  const unsent = typeof cause?.code === "string" && UNSENT_REQUEST_CODES.has(cause.code);

  return {
    errorCode: unsent ? "CLOUDFLARE_UNREACHABLE" : "CLOUDFLARE_API_ERROR",
    error: unsent
      ? "Could not connect to Cloudflare; check the internet connection."
      : "Cloudflare Workers AI image generation failed.",
    internalError: unsent ? `${internalError} (${String(cause?.code)})` : internalError,
    retryable: unsent,
  };
}
