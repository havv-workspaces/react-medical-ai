import type { Dims } from "../ct/types";
import type { Labels } from "../lobes/grid";

export const BRAIN_ERROR_CODES = ["brain_grid", "brain_spacing", "brain_too_big", "brain_empty", "brain_orientation", "brain_4d", "brain_unsupported", "brain_memory", "brain_unavailable", "brain_failed", "model_unavailable", "model_corrupt"] as const;
export type BrainError = (typeof BRAIN_ERROR_CODES)[number];
export type BrainProgress = { stage: "download" | "wait" | "run"; fraction: number };
export interface Volumes {
  swelling: number;
  core: number;
  enhancing: number;
}
/** `labels` is what the viewer draws; `slice` (1-based, axial) has the most of it, null when nothing is marked. */
export interface BrainResult {
  labels: Labels;
  ml: Volumes;
  slice: number | null;
}
export type Shape = Dims;

export type WorkerRequest = { type: "load"; planes: ArrayBuffer[] } | { type: "go" };
export type WorkerResponse =
  | { type: "progress"; progress: BrainProgress }
  | { type: "loaded" }
  | { type: "done"; result: BrainResult }
  | { type: "error"; code: BrainError };
