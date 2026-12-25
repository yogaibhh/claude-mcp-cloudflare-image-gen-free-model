import type { AssetBudgetResponse, AssetUsage, CreateAssetRequest } from "../types.js";
import type { DailyUsage } from "./usage-ledger.js";
/** What a request will cost, worked out before anything is sent. */
export declare function estimateRequestNeurons(model: string, request: CreateAssetRequest): number;
/** Neurons left of the free allocation, or of the user's own cap if that is lower. */
export declare function getRemainingNeurons(usage: DailyUsage, dailyCap?: number): number;
export declare function describeAssetUsage(neurons: number, source: AssetUsage["source"], today: DailyUsage, dailyCap?: number): AssetUsage;
export declare function buildBudgetReport(today: DailyUsage, now: Date, dailyCap?: number): AssetBudgetResponse;
