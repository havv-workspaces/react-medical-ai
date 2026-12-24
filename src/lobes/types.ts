import type { Labels } from "./grid";

export const LOBES_ERROR_CODES = ["lobes_unsupported", "lobes_too_big", "lobes_memory", "lobes_unavailable", "lobes_failed", "model_unavailable", "model_corrupt"] as const;
export type LobesError = (typeof LOBES_ERROR_CODES)[number];
export type LobesProgress = { stage: "download" | "wait" | "run"; fraction: number };
/** Null: under 100 mL of lung, so there is nothing to show. */
export type LobesResult = Labels | null;

export type WorkerRequest = { type: "load"; planes: ArrayBuffer } | { type: "go" };
export type WorkerResponse =
  | { type: "progress"; progress: LobesProgress }
  | { type: "loaded" }
  | { type: "done"; labels: LobesResult }
  | { type: "error"; code: LobesError };
