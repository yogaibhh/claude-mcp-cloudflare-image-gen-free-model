import type { ImageSize } from "./sizing.js";
/** Free Workers AI allocation per account and UTC day. */
export declare const FREE_DAILY_NEURONS = 10000;
/**
 * "measured" formulas reproduce the cf-ai-neurons header of real requests
 * (2026-12-25). "pricing-page" ones only follow Cloudflare's published rates.
 */
export type CostBasis = "measured" | "pricing-page";
export declare function roundNeurons(value: number): number;
export declare function getCostBasis(modelName: string): CostBasis;
export declare function estimateNeurons(modelName: string, size: ImageSize, referenceCount?: number): number;
/** Reads what Cloudflare says a request cost, or undefined if it did not say. */
export declare function readReportedNeurons(headers: Headers): number | undefined;
