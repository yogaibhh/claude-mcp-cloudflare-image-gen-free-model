import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { buildBudgetReport } from "../build/cloudflare/budget.js";
import { estimateNeurons, readReportedNeurons } from "../build/cloudflare/neurons.js";
import { CloudflareUsageLedger } from "../build/cloudflare/usage-ledger.js";
import { MediaPipelineService } from "../build/media-pipeline-service.js";
import { createRuntimeConfig, parseDailyNeuronCap } from "../build/runtime.js";
import { handleAssetBudgetToolCall } from "../build/server-handlers.js";

const KLEIN_4B = "@cf/black-forest-labs/flux-2-klein-4b";
const SCHNELL = "@cf/black-forest-labs/flux-1-schnell";
const PNG_BASE64 = Buffer.from("fake-png-bytes").toString("base64");
const silentLogger = { error() {}, warn() {}, info() {}, debug() {} };

function withTempDirectory(run) {
  return async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "media-pipeline-budget-test-"));
    try {
      await run(directory);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  };
}

function createLedger(directory, { accountId = "account-1", now = "2026-12-25T10:00:00Z" } = {}) {
  return new CloudflareUsageLedger({ directory, accountId, now: () => new Date(now) });
}

function createService(directory, result, env = {}) {
  const calls = [];
  const client = {
    async generateImage(input) {
      calls.push(input);
      return typeof result === "function" ? result(input) : result;
    },
  };
  const config = createRuntimeConfig({
    CLOUDFLARE_ACCOUNT_ID: "account-1",
    CLOUDFLARE_API_TOKEN: "token",
    IMAGE_OUTPUT_DIR: path.join(directory, "images"),
    MEDIA_PIPELINE_STATE_DIR: path.join(directory, "state"),
    ...env,
  });
  return {
    calls,
    service: new MediaPipelineService(config, silentLogger, undefined, {
      clients: { cloudflare: client },
    }),
  };
}

const successfulImage = {
  success: true,
  base64Data: PNG_BASE64,
  mimeType: "image/png",
  usage: { neurons: 104.2, source: "reported" },
};

test("cost formulas reproduce what Cloudflare reported for real requests", () => {
  // cf-ai-neurons values from live calls on 2026-12-25.
  assert.equal(estimateNeurons(KLEIN_4B, { width: 1200, height: 624 }), 104.2);
  assert.equal(estimateNeurons(SCHNELL, { width: 1024, height: 1024 }), 172.8);

  // 1920x1080 with a 500x260 reference was billed 208.72. The estimate assumes
  // the largest possible reference, so it may only land slightly above.
  const withReference = estimateNeurons(KLEIN_4B, { width: 1920, height: 1080 }, 1);
  assert.ok(withReference >= 208.72 && withReference < 213, String(withReference));
});

test("the neuron header is ignored when missing or malformed", () => {
  assert.equal(readReportedNeurons(new Headers({ "cf-ai-neurons": "104.20" })), 104.2);
  assert.equal(readReportedNeurons(new Headers({ "cf-ai-neurons": "0" })), 0);
  assert.equal(readReportedNeurons(new Headers()), undefined);
  assert.equal(readReportedNeurons(new Headers({ "cf-ai-neurons": "n/a" })), undefined);
  assert.equal(readReportedNeurons(new Headers({ "cf-ai-neurons": "-5" })), undefined);
});

test("the ledger adds up one UTC day and starts over at 00:00 UTC", withTempDirectory((directory) => {
  createLedger(directory, { now: "2026-12-25T23:59:00Z" }).record("image", KLEIN_4B, 104.2);
  createLedger(directory, { now: "2026-12-25T01:00:00Z" }).record("image", KLEIN_4B, 104.2);

  assert.deepEqual(createLedger(directory).today(), {
    date: "2026-12-25",
    neurons: 208.4,
    images: 2,
    quotaExhausted: false,
    resetsAt: "2026-12-26T00:00:00.000Z",
  });
  assert.equal(createLedger(directory, { now: "2026-12-26T00:00:01Z" }).today().neurons, 0);
}));

test("the ledger keeps accounts apart and never stores the account ID", withTempDirectory((directory) => {
  createLedger(directory, { accountId: "account-1" }).record("image", KLEIN_4B, 100);
  createLedger(directory, { accountId: "account-2" }).record("image", KLEIN_4B, 7);

  assert.equal(createLedger(directory, { accountId: "account-1" }).today().neurons, 100);
  assert.equal(createLedger(directory, { accountId: "account-2" }).today().neurons, 7);

  const [file] = fs.readdirSync(directory);
  assert.doesNotMatch(fs.readFileSync(path.join(directory, file), "utf8"), /account-[12]/);
}));

test("a damaged ledger line does not lose the rest of the day", withTempDirectory((directory) => {
  const ledger = createLedger(directory);
  ledger.record("image", KLEIN_4B, 50);
  fs.appendFileSync(path.join(directory, "cloudflare-usage-2026-12-25.jsonl"), '{"at":"2026-\n');
  ledger.record("image", KLEIN_4B, 25);

  assert.equal(ledger.today().neurons, 75);
}));

test("a refused quota leaves nothing until an image gets through again", withTempDirectory((directory) => {
  const ledger = createLedger(directory);
  const now = new Date("2026-12-25T10:00:00Z");
  ledger.record("image", KLEIN_4B, 104.2);
  ledger.record("quota_exhausted", KLEIN_4B, 0);

  const exhausted = buildBudgetReport(ledger.today(), now);
  assert.equal(exhausted.quotaExhausted, true);
  assert.equal(exhausted.estimatedRemaining, 0);
  assert.equal(exhausted.resetsInMinutes, 14 * 60);
  assert.ok(exhausted.models.every((model) => model.imagesLeft === 0));

  ledger.record("image", KLEIN_4B, 104.2);
  assert.equal(buildBudgetReport(ledger.today(), now).quotaExhausted, false);
}));

test("generated images report their cost and add to the day", withTempDirectory(async (directory) => {
  const { service } = createService(directory, successfulImage);

  const first = await service.createAsset({ prompt: "one" });
  const second = await service.createAsset({ prompt: "two" });

  assert.equal(first.usage.neurons, 104.2);
  assert.equal(first.usage.source, "reported");
  assert.equal(second.usage.trackedToday, 208.4);
  assert.equal(second.usage.estimatedRemaining, 9791.6);

  const budget = service.getBudget();
  assert.equal(budget.trackedImages, 2);
  assert.equal(budget.models.find((entry) => entry.model === KLEIN_4B).imagesLeft, 93);
}));

test("a quota refusal from Cloudflare shows up in the budget", withTempDirectory(async (directory) => {
  const { service } = createService(directory, {
    success: false,
    errorCode: "CLOUDFLARE_QUOTA_EXCEEDED",
    error: "used up",
  });

  await service.createAsset({ prompt: "x" });
  assert.equal(service.getBudget().quotaExhausted, true);
}));

test("the user's own cap stops a request before it is sent", withTempDirectory(async (directory) => {
  const { service, calls } = createService(directory, successfulImage, {
    CLOUDFLARE_DAILY_NEURON_CAP: "250",
  });

  assert.equal((await service.createAsset({ prompt: "one" })).success, true);
  assert.equal((await service.createAsset({ prompt: "two" })).success, true);

  const refused = await service.createAsset({ prompt: "three" });
  assert.equal(refused.errorCode, "DAILY_CAP_REACHED");
  assert.equal(calls.length, 2);
  assert.equal(service.getBudget().estimatedRemaining, 41.6);
}));

test("an unreadable cap is an error rather than no cap", () => {
  assert.equal(parseDailyNeuronCap(undefined), undefined);
  assert.equal(parseDailyNeuronCap(""), undefined);
  assert.equal(parseDailyNeuronCap("${user_config.CLOUDFLARE_DAILY_NEURON_CAP}"), undefined);
  assert.equal(parseDailyNeuronCap("0"), 0);
  assert.equal(parseDailyNeuronCap("8000"), 8000);
  assert.throws(() => parseDailyNeuronCap("8k"), /CLOUDFLARE_DAILY_NEURON_CAP/);
  assert.throws(() => parseDailyNeuronCap("-1"), /CLOUDFLARE_DAILY_NEURON_CAP/);
});

test("an image is still delivered when the usage file cannot be written", withTempDirectory(async (directory) => {
  // A file where the state directory should be makes every write fail.
  fs.writeFileSync(path.join(directory, "state"), "");
  const { service } = createService(directory, successfulImage);

  const result = await service.createAsset({ prompt: "x" });
  assert.equal(result.success, true);
  assert.equal(result.usage, undefined);
}));

test("asset_budget returns structured content and explains a missing provider", withTempDirectory((directory) => {
  const configured = handleAssetBudgetToolCall({
    mediaPipelineService: createService(directory, successfulImage).service,
    logger: silentLogger,
  });
  assert.equal(configured.isError, false);
  assert.deepEqual(JSON.parse(configured.content[0].text), configured.structuredContent);
  assert.equal(configured.structuredContent.estimatedRemaining, 10_000);

  const missing = handleAssetBudgetToolCall({
    mediaPipelineService: createService(directory, successfulImage, {
      CLOUDFLARE_API_TOKEN: "",
      GEMINI_API_KEY: "key",
    }).service,
    logger: silentLogger,
  });
  assert.equal(missing.isError, true);
  assert.equal(missing.structuredContent.errorCode, "PROVIDER_NOT_CONFIGURED");
}));

test("the CLI prints the budget without creating an output directory", withTempDirectory(async (directory) => {
  const outputDirectory = path.join(directory, "must-not-exist");
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [path.resolve("build", "cli.js"), "--budget"],
    {
      cwd: directory,
      env: {
        ...process.env,
        CLOUDFLARE_ACCOUNT_ID: "account-1",
        CLOUDFLARE_API_TOKEN: "token",
        CLOUDFLARE_DAILY_NEURON_CAP: "",
        IMAGE_OUTPUT_DIR: outputDirectory,
        MEDIA_PIPELINE_STATE_DIR: path.join(directory, "state"),
      },
    }
  );

  assert.equal(JSON.parse(stdout).trackedNeurons, 0);
  assert.equal(fs.existsSync(outputDirectory), false);
  assert.equal(fs.existsSync(path.join(directory, "state")), false);
}));
