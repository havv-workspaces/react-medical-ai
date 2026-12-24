// The sliding window over the airway grid, and what becomes of its answer. Pure: the worker hands in the model, the
// tests a fake one.
import type { Dims } from "../ct/types";
import { tiles, type RasView } from "../lobes/grid";
import { createSampler, createSlab, isThick, keepPieces, PATCH, SPACING, toPlanes, toSolid, type Box } from "./grid";
import { AIRWAY_ERROR_CODES, type AirwayError, type AirwayResult } from "./types";

/** 1 where the blended margin says airway. `infer` answers one margin per voxel of the patch it was given. */
export async function segment(view: RasView, box: Box, shape: Dims, infer: (patch: Float32Array) => Promise<Float32Array>, on: (fraction: number) => void): Promise<Uint8Array> {
  const [nz, ny, nx] = shape;
  const [pz, py, px] = PATCH;
  const [zs, ys, xs] = shape.map((n, i) => tiles(n, PATCH[i]!)) as [number[], number[], number[]];
  const sample = createSampler(view, box, shape);
  const answer = createSlab(shape);
  const patch = new Float32Array(pz * py * px);
  const mask = new Uint8Array(nz * ny * nx);
  let done = 0;
  for (let at = 0; at < zs.length; at++) {
    const z = zs[at]!;
    const slab = sample(z);
    for (const y of ys)
      for (const x of xs) {
        for (let k = 0, to = 0; k < pz; k++)
          for (let j = 0; j < py; j++, to += px) {
            const from = (k * ny + y + j) * nx + x;
            patch.set(slab.subarray(from, from + px), to);
          }
        answer.add(await infer(patch), [z, y, x]);
        on(++done / (zs.length * ys.length * xs.length));
      }
    // the slices no later patch reaches
    const end = zs[at + 1] ?? nz;
    const margin = answer.finish(z, end);
    for (let p = 0, to = z * ny * nx; p < margin.length; p++, to++) if (margin[p]! > 0) mask[to] = 1;
  }
  return mask;
}

/** The pieces too small to mean anything go; what is left is drawn on the planes and in 3D. */
export function finish(mask: Uint8Array, shape: Dims, box: Box, view: RasView, lobes: ArrayBuffer): AirwayResult {
  keepPieces(mask, shape, SPACING[0] * SPACING[1] * SPACING[2]);
  if (!mask.includes(1)) return null;
  return { planes: toPlanes(mask, shape, box, view), full: view.size, solid: toSolid(mask, shape, box, view, lobes), thick: isThick(view) };
}

/** A code the page knows; the message of anything else may hold paths or names and is dropped. */
export function codeOf(e: unknown): AirwayError {
  const message = e instanceof Error ? e.message : "";
  const known = AIRWAY_ERROR_CODES.find((code) => code === message);
  if (known) return known;
  // a page where the manifest should be: the model could not be had
  if (message === "ai_assets_missing") return "model_unavailable";
  return e instanceof RangeError || /out of memory|allocation failed|failed to allocate|bad_alloc|\bOOM\b/i.test(message) ? "airway_memory" : "airway_failed";
}
