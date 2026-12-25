import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { roundNeurons } from "./neurons.js";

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
export class CloudflareUsageLedger {
  private readonly directory: string;
  private readonly account: string;
  private readonly now: () => Date;

  constructor(options: UsageLedgerOptions) {
    this.directory = options.directory;
    this.account = createHash("sha256").update(options.accountId).digest("hex").slice(0, 12);
    this.now = options.now ?? (() => new Date());
  }

  record(event: UsageEvent, model: string, neurons: number): void {
    const now = this.now();
    const entry: UsageEntry = {
      at: now.toISOString(),
      account: this.account,
      event,
      model,
      neurons: roundNeurons(neurons),
    };

    fs.mkdirSync(this.directory, { recursive: true });
    fs.appendFileSync(this.getFilePath(now), `${JSON.stringify(entry)}\n`);
  }

  today(): DailyUsage {
    const now = this.now();
    const usage: DailyUsage = {
      date: toUtcDate(now),
      neurons: 0,
      images: 0,
      quotaExhausted: false,
      resetsAt: new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
      ).toISOString(),
    };

    for (const entry of this.readEntries(now)) {
      usage.neurons += entry.neurons;
      if (entry.event === "image") {
        usage.images += 1;
        // An image after a refusal means the account got more allocation,
        // for example by moving to the paid plan.
        usage.quotaExhausted = false;
      } else if (entry.event === "quota_exhausted") {
        usage.quotaExhausted = true;
      }
    }

    usage.neurons = roundNeurons(usage.neurons);
    return usage;
  }

  private readEntries(now: Date): UsageEntry[] {
    let text: string;
    try {
      text = fs.readFileSync(this.getFilePath(now), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return [];
      }
      throw error;
    }

    return text
      .split("\n")
      .map(parseEntry)
      .filter((entry): entry is UsageEntry => entry?.account === this.account);
  }

  private getFilePath(now: Date): string {
    return path.join(this.directory, `cloudflare-usage-${toUtcDate(now)}.jsonl`);
  }
}

function toUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** A line cut short by a crash is skipped instead of losing the whole day. */
function parseEntry(line: string): UsageEntry | undefined {
  try {
    const entry = JSON.parse(line) as UsageEntry;
    return Number.isFinite(entry.neurons) ? entry : undefined;
  } catch {
    return undefined;
  }
}
