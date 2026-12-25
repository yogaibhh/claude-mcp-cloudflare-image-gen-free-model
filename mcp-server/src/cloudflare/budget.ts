import type { AssetBudgetResponse, AssetUsage, CreateAssetRequest } from "../types.js";
import { CLOUDFLARE_IMAGE_MODEL_IDS, CLOUDFLARE_IMAGE_MODELS } from "./models.js";
import {
  estimateNeurons,
  FREE_DAILY_NEURONS,
  getCostBasis,
  roundNeurons,
} from "./neurons.js";
import { DEFAULT_SQUARE_SIZE, planCloudflareSize } from "./sizing.js";
import type { DailyUsage } from "./usage-ledger.js";

const BUDGET_NOTE =
  "Counts only images made with this tool on this computer. Other Workers AI usage on the same Cloudflare account is not included, so the real remainder can be lower. Account total: https://dash.cloudflare.com/?to=/:account/ai/workers-ai";

/** What a request will cost, worked out before anything is sent. */
export function estimateRequestNeurons(model: string, request: CreateAssetRequest): number {
  const spec = CLOUDFLARE_IMAGE_MODELS[model];
  const plan = spec ? planCloudflareSize(model, spec, request) : undefined;
  const size = plan?.ok && plan.request ? plan.request : DEFAULT_SQUARE_SIZE;

  return estimateNeurons(model, size, request.referenceImages?.length);
}

/** Neurons left of the free allocation, or of the user's own cap if that is lower. */
export function getRemainingNeurons(usage: DailyUsage, dailyCap?: number): number {
  if (usage.quotaExhausted) {
    return 0;
  }

  const limit = Math.min(FREE_DAILY_NEURONS, dailyCap ?? FREE_DAILY_NEURONS);
  return roundNeurons(Math.max(0, limit - usage.neurons));
}

export function describeAssetUsage(
  neurons: number,
  source: AssetUsage["source"],
  today: DailyUsage,
  dailyCap?: number
): AssetUsage {
  return {
    neurons: roundNeurons(neurons),
    source,
    trackedToday: today.neurons,
    estimatedRemaining: getRemainingNeurons(today, dailyCap),
    resetsAt: today.resetsAt,
  };
}

export function buildBudgetReport(
  today: DailyUsage,
  now: Date,
  dailyCap?: number
): AssetBudgetResponse {
  const remaining = getRemainingNeurons(today, dailyCap);

  return {
    success: true,
    date: today.date,
    trackedNeurons: today.neurons,
    trackedImages: today.images,
    freeDailyNeurons: FREE_DAILY_NEURONS,
    ...(dailyCap === undefined ? {} : { dailyCap }),
    estimatedRemaining: remaining,
    quotaExhausted: today.quotaExhausted,
    resetsAt: today.resetsAt,
    resetsInMinutes: Math.ceil((Date.parse(today.resetsAt) - now.getTime()) / 60_000),
    models: CLOUDFLARE_IMAGE_MODEL_IDS.map((model) => {
      const neuronsPerImage = estimateNeurons(model, DEFAULT_SQUARE_SIZE);
      return {
        model,
        neuronsPerImage,
        costBasis: getCostBasis(model),
        imagesLeft: Math.floor(remaining / neuronsPerImage),
      };
    }),
    note: BUDGET_NOTE,
  };
}
