import type { Dims } from "../ct/types";

export const AIRWAY_ERROR_CODES = ["airway_unsupported", "airway_too_big", "airway_memory", "airway_unavailable", "airway_failed", "model_unavailable", "model_corrupt"] as const;
export type AirwayError = (typeof AIRWAY_ERROR_CODES)[number];
export type AirwayProgress = { stage: "download" | "wait" | "run"; fraction: number };
/** `planes`: 1 where airway, on the viewer's planes; `solid`: the 3D view's volume. Null: no piece was kept. */
export type AirwayResult = { planes: Uint8Array; full: Dims; solid: ArrayBuffer; thick: boolean } | null;

export type WorkerRequest = { type: "load"; planes: ArrayBuffer; solid: ArrayBuffer } | { type: "go" };
export type WorkerResponse =
  | { type: "progress"; progress: AirwayProgress }
  | { type: "loaded" }
  | { type: "done"; result: AirwayResult }
  | { type: "error"; code: AirwayError };
