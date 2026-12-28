// One analysis, with every browser piece injected, so it is tested without a browser.
import { CXR_ERROR_CODES, type CxrCrop, type CxrErrorCode, type CxrProgress, type CxrResult, type CxrScore } from "./types";

export interface RunDeps {
  decode(file: File): Promise<{ rgba: Uint8Array | Uint8ClampedArray; width: number; height: number }>;
  prepare(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): { input: Float32Array; crop: CxrCrop };
  /** Rejects with "wrong_kind" when this is not the section's kind of film. */
  kind?(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, input: Float32Array): Promise<void>;
  infer(input: Float32Array): Promise<Float32Array>;
  score(output: Float32Array): CxrScore[];
  map(output: Float32Array, finding: number): Float32Array;
  model(): { id: string; sha256: string };
  backend: "webgpu" | "wasm";
  now(): Date;
}

/** Only fixed codes leave the worker: the text of a library error is never shown. */
export function codeOf(e: unknown): CxrErrorCode {
  const message = e instanceof Error ? e.message : "";
  return CXR_ERROR_CODES.find((code) => code === message) ?? "inference_failed";
}

/** For a failure while the runtime and the model are being loaded: a download problem unless it says otherwise. */
export function loadCodeOf(e: unknown): CxrErrorCode {
  return e instanceof Error && e.message === "model_corrupt" ? "model_corrupt" : "model_unavailable";
}

export async function analyseImage(file: File, deps: RunDeps, onProgress: (p: CxrProgress) => void): Promise<CxrResult> {
  try {
    onProgress({ stage: "prepare" });
    const { rgba, width, height } = await deps.decode(file);
    const { input, crop } = deps.prepare(rgba, width, height);
    onProgress({ stage: "infer" });
    await deps.kind?.(rgba, width, height, input);
    const output = await deps.infer(input);
    const scores = deps.score(output);
    return { scores, maps: scores.map((_, i) => deps.map(output, i)), crop, width, height, backend: deps.backend, model: deps.model(), at: deps.now().toISOString() };
  } catch (e) {
    throw new Error(codeOf(e));
  }
}
