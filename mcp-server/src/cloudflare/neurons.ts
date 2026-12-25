import { MAX_CLOUDFLARE_REFERENCE_DIMENSION } from "./references.js";
import type { ImageSize } from "./sizing.js";

/** Free Workers AI allocation per account and UTC day. */
export const FREE_DAILY_NEURONS = 10_000;

const NEURON_HEADER = "cf-ai-neurons";
const PIXELS_PER_MEGAPIXEL = 1024 * 1024;
const PIXELS_PER_TILE = 512 * 512;

/** References are scaled into this box, so this is the most one can cost. */
const MAX_REFERENCE_MEGAPIXELS =
  MAX_CLOUDFLARE_REFERENCE_DIMENSION ** 2 / PIXELS_PER_MEGAPIXEL;

/**
 * "measured" formulas reproduce the cf-ai-neurons header of real requests
 * (2026-12-25). "pricing-page" ones only follow Cloudflare's published rates.
 */
export type CostBasis = "measured" | "pricing-page";

interface ModelCost {
  basis: CostBasis;
  estimate(size: ImageSize, referenceCount: number): number;
}

function perMegapixel(rates: {
  basis: CostBasis;
  first: number;
  additional: number;
  reference: number;
}): ModelCost {
  return {
    basis: rates.basis,
    estimate(size, referenceCount) {
      const megapixels = (size.width * size.height) / PIXELS_PER_MEGAPIXEL;
      return (
        rates.first +
        Math.max(0, megapixels - 1) * rates.additional +
        referenceCount * MAX_REFERENCE_MEGAPIXELS * rates.reference
      );
    },
  };
}

/**
 * The pricing page lists a price "per tile" and one "per step". On
 * flux-1-schnell the step price turned out to apply to every tile: a 4-step
 * 1024x1024 image costs 172.8 neurons, not 57.6. The Leonardo models are priced
 * in the same terms, so they are assumed to follow the same rule.
 */
function perTileAndStep(rates: {
  basis: CostBasis;
  tile: number;
  step: number;
  steps: number;
}): ModelCost {
  return {
    basis: rates.basis,
    estimate(size) {
      const tiles = (size.width * size.height) / PIXELS_PER_TILE;
      return tiles * (rates.tile + rates.steps * rates.step);
    },
  };
}

const MODEL_COSTS: Readonly<Record<string, ModelCost>> = {
  "@cf/black-forest-labs/flux-2-klein-4b": perMegapixel({
    basis: "measured",
    first: 104.2,
    additional: 104.2,
    reference: 21.48,
  }),
  "@cf/black-forest-labs/flux-2-klein-9b": perMegapixel({
    basis: "pricing-page",
    first: 1363.64,
    additional: 181.82,
    reference: 181.82,
  }),
  "@cf/black-forest-labs/flux-1-schnell": perTileAndStep({
    basis: "measured",
    tile: 4.8,
    step: 9.6,
    steps: 4,
  }),
  "@cf/leonardo/lucid-origin": perTileAndStep({
    basis: "pricing-page",
    tile: 636,
    step: 12,
    steps: 25,
  }),
  "@cf/leonardo/phoenix-1.0": perTileAndStep({
    basis: "pricing-page",
    tile: 530,
    step: 10,
    steps: 25,
  }),
};

export function roundNeurons(value: number): number {
  return Math.round(value * 100) / 100;
}

export function getCostBasis(modelName: string): CostBasis {
  return MODEL_COSTS[modelName]?.basis ?? "pricing-page";
}

export function estimateNeurons(
  modelName: string,
  size: ImageSize,
  referenceCount: number = 0
): number {
  const cost = MODEL_COSTS[modelName];
  return cost ? roundNeurons(cost.estimate(size, referenceCount)) : 0;
}

/** Reads what Cloudflare says a request cost, or undefined if it did not say. */
export function readReportedNeurons(headers: Headers): number | undefined {
  const raw = headers.get(NEURON_HEADER)?.trim();
  if (!raw) {
    return undefined;
  }

  const neurons = Number(raw);
  return Number.isFinite(neurons) && neurons >= 0 ? neurons : undefined;
}
