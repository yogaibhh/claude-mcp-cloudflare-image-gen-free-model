import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Jimp } from "jimp";
import { readImageDimensions } from "../build/image-dimensions.js";
import { MediaPipelineService } from "../build/media-pipeline-service.js";
import { createRuntimeConfig } from "../build/runtime.js";
import { createAssetArgsSchema } from "../build/schemas.js";

const silentLogger = { error() {}, warn() {}, info() {}, debug() {} };

test("width and height must come together and replace aspectRatio", () => {
  const parse = (args) => createAssetArgsSchema.safeParse({ prompt: "x", ...args });

  assert.equal(parse({ width: 1200, height: 630 }).success, true);
  assert.deepEqual(parse({ width: 1200 }).error.issues[0].path, ["height"]);
  assert.deepEqual(parse({ height: 630 }).error.issues[0].path, ["width"]);
  assert.deepEqual(
    parse({ width: 1200, height: 630, aspectRatio: "16:9" }).error.issues[0].path,
    ["aspectRatio"]
  );
  assert.equal(parse({ width: 1200.5, height: 630 }).success, false);
  assert.equal(parse({ width: 0, height: 630 }).success, false);
});

test("readImageDimensions reads real PNG and JPEG headers", async () => {
  const image = new Jimp({ width: 321, height: 123, color: 0x336699ff });

  for (const mimeType of ["image/png", "image/jpeg"]) {
    assert.deepEqual(readImageDimensions(await image.getBuffer(mimeType)), {
      width: 321,
      height: 123,
    });
  }

  assert.equal(readImageDimensions(Buffer.from("not an image")), undefined);
  assert.equal(readImageDimensions(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), undefined);
  assert.equal(readImageDimensions(Buffer.alloc(0)), undefined);
});

test("the response carries the saved size, and no aspect ratio for an exact size", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "media-pipeline-size-test-"));
  try {
    const image = new Jimp({ width: 1200, height: 630, color: 0x336699ff });
    const base64Data = (await image.getBuffer("image/jpeg")).toString("base64");
    const calls = [];
    const client = {
      async generateImage(input) {
        calls.push(input);
        return { success: true, base64Data, mimeType: "image/jpeg" };
      },
    };
    const config = createRuntimeConfig({
      CLOUDFLARE_ACCOUNT_ID: "account-1",
      CLOUDFLARE_API_TOKEN: "token",
      GEMINI_API_KEY: "key",
      IMAGE_OUTPUT_DIR: directory,
      MEDIA_PIPELINE_STATE_DIR: path.join(directory, "state"),
      IMAGE_PROVIDER: "cloudflare",
    });
    const service = new MediaPipelineService(config, silentLogger, undefined, {
      clients: { cloudflare: client, gemini: client },
      fetchGeminiModels: async () => ["gemini-test-image"],
    });

    const saved = await service.createAsset({ prompt: "card", width: 1200, height: 630 });
    assert.equal(saved.success, true, saved.error);
    assert.deepEqual([saved.width, saved.height], [1200, 630]);
    assert.equal("aspectRatio" in saved, false);
    assert.deepEqual([calls[0].width, calls[0].height], [1200, 630]);

    const refused = await service.createAsset({
      prompt: "card",
      model: "gemini-test-image",
      width: 1200,
      height: 630,
    });
    assert.equal(refused.errorCode, "OPTION_UNSUPPORTED_BY_MODEL");
    assert.equal(calls.length, 1);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("placeholders a host leaves unexpanded count as not set", () => {
  const config = createRuntimeConfig({
    CLOUDFLARE_ACCOUNT_ID: "account-1",
    CLOUDFLARE_API_TOKEN: "token",
    GEMINI_API_KEY: "${user_config.GEMINI_API_KEY}",
    CLOUDFLARE_DEFAULT_MODEL: "${user_config.CLOUDFLARE_DEFAULT_MODEL}",
  });

  assert.equal(config.geminiApiKey, "");
  assert.equal(config.defaultProvider, "cloudflare");
  assert.equal(config.cloudflareDefaultModel, "@cf/black-forest-labs/flux-2-klein-4b");
});
