export interface CloudflareApiError {
    code?: number;
    message?: string;
}
export interface CloudflareEnvelope {
    success?: boolean;
    errors?: CloudflareApiError[];
    result?: {
        image?: string;
    };
    image?: string;
}
export interface CloudflareFailure {
    errorCode: string;
    error: string;
    internalError: string;
    /** True only when the same request can succeed a moment later. */
    retryable: boolean;
}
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
export declare function describeCloudflareFailure(status: number, body: CloudflareEnvelope | undefined, rawText: string): CloudflareFailure;
/**
 * Describes a fetch that threw. Only failures to connect are retryable: once a
 * request may have arrived, Cloudflare may have billed it, and sending it again
 * could spend the allocation twice for one image.
 */
export declare function describeNetworkFailure(error: unknown): CloudflareFailure;
