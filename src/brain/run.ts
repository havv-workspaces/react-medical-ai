// The sliding window over the model grid. Pure: the worker hands in the model.
import type { Dims } from "../ct/types";
import type { RasView } from "../lobes/grid";
import { tiles } from "../lobes/grid";
import { createBlend, PATCH, SEQUENCES, toLabels } from "./grid";
import { BRAIN_ERROR_CODES, type BrainError, type BrainResult } from "./types";

export async function segment(data: Float32Array, shape: Dims, view: RasView, infer: (patch: Float32Array) => Promise<Float32Array>, on: (fraction: number) => void): Promise<BrainResult> {
  const [px, py, pz] = PATCH;
  const [X, Y, Z] = shape;
  const [xs, ys, zs] = shape.map((n, i) => tiles(n, PATCH[i]!)) as [number[], number[], number[]];
  const patch = new Float32Array(SEQUENCES.length * px * py * pz);
  const blend = createBlend(shape);
  let done = 0;
  for (const x0 of xs)
    for (const y0 of ys)
      for (const z0 of zs) {
        for (let c = 0, to = 0; c < SEQUENCES.length; c++)
          for (let x = 0; x < px; x++)
            for (let y = 0; y < py; y++, to += pz) {
              const from = c * X * Y * Z + ((x + x0) * Y + y + y0) * Z + z0;
              patch.set(data.subarray(from, from + pz), to);
            }
        blend.add(await infer(patch), [x0, y0, z0]);
        on(++done / (xs.length * ys.length * zs.length));
      }
  return toLabels(blend.bits(), shape, view);
}

/** A code the page knows; the message of anything else may hold paths or names and is dropped. */
export function codeOf(e: unknown): BrainError {
  const message = e instanceof Error ? e.message : "";
  const known = BRAIN_ERROR_CODES.find((code) => code === message);
  if (known) return known;
  if (message === "ai_assets_missing") return "model_unavailable";
  return e instanceof RangeError || /out of memory|allocation failed|failed to allocate|bad_alloc|\bOOM\b/i.test(message) ? "brain_memory" : "brain_failed";
}
