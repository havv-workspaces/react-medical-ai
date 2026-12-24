// The sliding window over the model grid. Pure: the worker hands in the model, the tests a fake one.
import type { Dims } from "../ct/types";
import { accumulate, argmax7, CLASSES, PATCH, tiles, toLabels, type Grid } from "./grid";
import { LOBES_ERROR_CODES, type LobesError, type LobesResult } from "./types";

/** Under this there is no lung in the scan, only stray voxels. */
const MIN_LUNG_ML = 100;

export async function segment(grid: Grid, infer: (patch: Float32Array) => Promise<Float32Array>, on: (fraction: number) => void): Promise<LobesResult> {
  const { data, shape } = grid;
  const [zs, ys, xs] = shape.map((n, i) => tiles(n, PATCH[i]!)) as [number[], number[], number[]];
  const patch = new Float32Array(PATCH[0] * PATCH[1] * PATCH[2]);
  const acc = new Float32Array(CLASSES * data.length);
  let done = 0;
  for (const z of zs)
    for (const y of ys)
      for (const x of xs) {
        for (let k = 0, to = 0; k < PATCH[0]; k++)
          for (let j = 0; j < PATCH[1]; j++, to += PATCH[2]) {
            const from = ((z + k) * shape[1] + y + j) * shape[2] + x;
            patch.set(data.subarray(from, from + PATCH[2]), to);
          }
        accumulate(acc, await infer(patch), [z, y, x] as Dims, shape);
        on(++done / (zs.length * ys.length * xs.length));
      }
  const { lungMl, ...labels } = toLabels(argmax7(acc), grid);
  return lungMl < MIN_LUNG_ML ? null : labels;
}

/** A code the page knows; the message of anything else may hold paths or names and is dropped. */
export function codeOf(e: unknown): LobesError {
  const message = e instanceof Error ? e.message : "";
  const known = LOBES_ERROR_CODES.find((code) => code === message);
  return known ?? (e instanceof RangeError || /out of memory|allocation failed|\bOOM\b/i.test(message) ? "lobes_memory" : "lobes_failed");
}
