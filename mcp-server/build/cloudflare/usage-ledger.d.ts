export type UsageEvent = "image" | "failed" | "quota_exhausted";
export interface UsageEntry {
    at: string;
    account: string;
    event: UsageEvent;
    model: string;
    neurons: number;
}
export interface DailyUsage {
    /** UTC day, which is what Cloudflare's allocation runs on. */
    date: string;
    neurons: number;
    images: number;
    /** True when Cloudflare itself answered that the allocation is used up. */
    quotaExhausted: boolean;
    resetsAt: string;
}
export interface UsageLedgerOptions {
    directory: string;
    accountId: string;
    now?: () => Date;
}
/**
 * Remembers what today's images cost, on this computer only.
 *
 * Cloudflare has no endpoint a Workers AI token can ask for its remaining
 * allocation, so the cost reported with each image is added up here. The file
 * is append-only, one JSON line per request, because several Claude sessions
 * and the CLI can write at the same time and must not overwrite each other.
 * Prompts are never stored, and the account ID only as a short hash.
 */
export declare class CloudflareUsageLedger {
    private readonly directory;
    private readonly account;
    private readonly now;
    constructor(options: UsageLedgerOptions);
    record(event: UsageEvent, model: string, neurons: number): void;
    today(): DailyUsage;
    private readEntries;
    private getFilePath;
}
