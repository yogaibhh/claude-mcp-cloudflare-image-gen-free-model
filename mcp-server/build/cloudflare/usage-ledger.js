import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { roundNeurons } from "./neurons.js";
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
    directory;
    account;
    now;
    constructor(options) {
        this.directory = options.directory;
        this.account = createHash("sha256").update(options.accountId).digest("hex").slice(0, 12);
        this.now = options.now ?? (() => new Date());
    }
    record(event, model, neurons) {
        const now = this.now();
        const entry = {
            at: now.toISOString(),
            account: this.account,
            event,
            model,
            neurons: roundNeurons(neurons),
        };
        fs.mkdirSync(this.directory, { recursive: true });
        fs.appendFileSync(this.getFilePath(now), `${JSON.stringify(entry)}\n`);
    }
    today() {
        const now = this.now();
        const usage = {
            date: toUtcDate(now),
            neurons: 0,
            images: 0,
            quotaExhausted: false,
            resetsAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString(),
        };
        for (const entry of this.readEntries(now)) {
            usage.neurons += entry.neurons;
            if (entry.event === "image") {
                usage.images += 1;
                // An image after a refusal means the account got more allocation,
                // for example by moving to the paid plan.
                usage.quotaExhausted = false;
            }
            else if (entry.event === "quota_exhausted") {
                usage.quotaExhausted = true;
            }
        }
        usage.neurons = roundNeurons(usage.neurons);
        return usage;
    }
    readEntries(now) {
        let text;
        try {
            text = fs.readFileSync(this.getFilePath(now), "utf8");
        }
        catch (error) {
            if (error.code === "ENOENT") {
                return [];
            }
            throw error;
        }
        return text
            .split("\n")
            .map(parseEntry)
            .filter((entry) => entry?.account === this.account);
    }
    getFilePath(now) {
        return path.join(this.directory, `cloudflare-usage-${toUtcDate(now)}.jsonl`);
    }
}
function toUtcDate(date) {
    return date.toISOString().slice(0, 10);
}
/** A line cut short by a crash is skipped instead of losing the whole day. */
function parseEntry(line) {
    try {
        const entry = JSON.parse(line);
        return Number.isFinite(entry.neurons) ? entry : undefined;
    }
    catch {
        return undefined;
    }
}
