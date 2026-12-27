// The pure part of the brain tumour regions: four sequences on one grid to the model's input, the blended answer, and
// back onto the viewer's planes. The model was fed x, y, z (x slowest); the viewer's planes are z, y, x. Errors are
// fixed codes.
import type { Dims, Volume } from "../ct/types";
import { toFile, type RasView } from "../lobes/grid";
import type { BrainResult } from "./types";

/** The order the model takes them in. */
export const SEQUENCES = ["t1c", "t1", "t2", "flair"] as const;
export type Sequence = (typeof SEQUENCES)[number];
/** x, y, z. The largest that ran three times out of three under 3 GB. */
export const PATCH: Dims = [128, 96, 96];
/** A 240 x 240 x 155 scan was measured; the input is 16 bytes a voxel. */
const MAX_VOXELS = 240 * 240 * 170;

const fail = (code: "brain_grid" | "brain_spacing" | "brain_too_big" | "brain_empty" | "brain_orientation" | "brain_4d"): never => {
  throw new Error(code);
};

/** What the viewer noticed while reading and the model cannot be given: a guessed left and right, or the wrong volume. */
export function checkNotices(volumes: Pick<Volume, "notices">[]): void {
  for (const { notices } of volumes) {
    if (notices.includes("no_orientation")) fail("brain_orientation");
    if (notices.includes("first_frame")) fail("brain_4d");
  }
}

/** All four on the same voxels, about 1 mm: the model reads them one over another. */
export function checkScans(views: RasView[]): void {
  const [first] = views;
  if (!first || views.length !== SEQUENCES.length) fail("brain_grid");
  for (const view of views) {
    if (view.size.some((n, i) => n !== first!.size[i])) fail("brain_grid");
    if (view.affine.some((row, r) => row.some((v, c) => Math.abs(v - first!.affine[r]![c]!) > 1e-2))) fail("brain_grid");
  }
  if (first!.spacing.some((mm) => mm < 0.95 || mm > 1.05)) fail("brain_spacing");
  if (first!.size[0] * first!.size[1] * first!.size[2] > MAX_VOXELS) fail("brain_too_big");
}

/** x, y, z of the grid the model sees: the scan, padded with nothing up to a patch. */
const shapeOf = ([nz, ny, nx]: Dims): Dims => [Math.max(nx, PATCH[0]), Math.max(ny, PATCH[1]), Math.max(nz, PATCH[2])];

export function toInput(views: RasView[]): { data: Float32Array; shape: Dims } {
  checkScans(views);
  const [nz, ny, nx] = views[0]!.size;
  const shape = shapeOf(views[0]!.size);
  const count = shape[0] * shape[1] * shape[2];
  const data = new Float32Array(SEQUENCES.length * count);
  views.forEach(({ voxels, base, stride: [sz, sy, sx], slope, inter }, c) => {
    let n = 0;
    let sum = 0;
    let squares = 0;
    const each = (on: (value: number, to: number) => void) => {
      for (let x = 0; x < nx; x++)
        for (let y = 0; y < ny; y++) {
          let to = c * count + (x * shape[1] + y) * shape[2];
          const from = base + x * sx + y * sy;
          for (let z = 0; z < nz; z++, to++) {
            const value = voxels[from + z * sz]! * slope + inter;
            // outside the head the scans are 0, and stay 0; the viewer's rounding may give it back a hair off
            if (Math.abs(value) > Math.abs(slope) / 2) on(value, to);
          }
        }
    };
    each((v) => {
      n++;
      sum += v;
      squares += v * v;
    });
    if (!n) fail("brain_empty");
    const mean = sum / n;
    const spread = Math.sqrt(Math.max(0, squares / n - mean * mean)) || 1;
    each((v, to) => (data[to] = (v - mean) / spread));
  });
  return { data, shape };
}

/** A Gaussian along one side of the patch: a window is trusted most at its middle. */
const weights = (p: number) => Float32Array.from({ length: p }, (_, i) => Math.max(Math.exp(-((i - (p - 1) / 2) ** 2) / (2 * (p / 8) ** 2)), 1e-3));

/** The sliding window's answer for the three maps; the weights are positive, so the sign of the sum is the answer. */
export function createBlend(shape: Dims) {
  const [X, Y, Z] = shape;
  const count = X * Y * Z;
  const [px, py, pz] = PATCH;
  const gauss = PATCH.map(weights) as [Float32Array, Float32Array, Float32Array];
  const acc = [0, 1, 2].map(() => new Float32Array(count));
  return {
    add(out: Float32Array, [x0, y0, z0]: Dims): void {
      for (let c = 0, from = 0; c < 3; c++) {
        const sums = acc[c]!;
        for (let x = 0; x < px; x++)
          for (let y = 0; y < py; y++) {
            const w = gauss[0][x]! * gauss[1][y]!;
            let to = ((x + x0) * Y + y + y0) * Z + z0;
            for (let z = 0; z < pz; z++) sums[to++]! += out[from++]! * w * gauss[2][z]!;
          }
      }
    },
    /** Bit 0: tumour core, bit 1: whole tumour, bit 2: enhancing. */
    bits(): Uint8Array {
      const bits = new Uint8Array(count);
      for (let c = 0; c < 3; c++) {
        const sums = acc[c]!;
        for (let i = 0; i < count; i++) {
          // NaN would read as "nothing here"
          if (Number.isNaN(sums[i]!)) throw new Error("brain_failed");
          if (sums[i]! > 0) bits[i]! |= 1 << c;
        }
      }
      return bits;
    },
  };
}

/** The viewer's label numbers, whose colours are the demo's: 1 enhancing, 3 swelling, 5 core. */
export function toLabels(bits: Uint8Array, shape: Dims, view: RasView): BrainResult {
  const [nz, ny, nx] = view.size;
  const planes = new Uint8Array(nx * ny * nz);
  const counts = [0, 0, 0, 0, 0, 0];
  let slice = 0;
  let most = 0;
  for (let z = 0, p = 0; z < nz; z++) {
    let here = 0;
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++, p++) {
        const b = bits[(x * shape[1] + y) * shape[2] + z]!;
        const label = b & 4 ? 1 : b & 1 ? 5 : b & 2 ? 3 : 0;
        if (!label) continue;
        planes[p] = label;
        counts[label]!++;
        here++;
      }
    if (here > most) [most, slice] = [here, z];
  }
  const ml = (label: number) => (counts[label]! * view.spacing[0] * view.spacing[1] * view.spacing[2]) / 1000;
  const solid = toFile((data) => data.set(planes), view.size, view.affine);
  return { labels: { planes, full: view.size, solid }, ml: { enhancing: ml(1), swelling: ml(3), core: ml(5) }, slice: most ? slice + 1 : null };
}

