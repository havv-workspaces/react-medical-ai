import { describe, expect, it } from "vitest";
import type { Dims } from "../ct/types";
import { accumulate, argmax7, MAX_GRID, PATCH, tiles, toLabels, toModelGrid, type Grid } from "./grid";

type Affine = number[][];
const MEAN = -50.38697721419439;
const STD = 503.39235619144;

/** A NIfTI as the viewer writes them: int16 at byte 352, an sform, nothing else read. `dims` is x, y, z. */
function nii(dims: Dims, affine: Affine, value: (i: number, j: number, k: number) => number, { slope = 1, inter = 0, data = true } = {}): ArrayBuffer {
  const [nx, ny, nz] = dims;
  const buffer = new ArrayBuffer(352 + (data ? 2 * nx * ny * nz : 0));
  const v = new DataView(buffer);
  v.setInt32(0, 348, true);
  [3, nx, ny, nz].forEach((n, i) => v.setInt16(40 + 2 * i, n, true));
  v.setInt16(70, 4, true);
  v.setFloat32(108, 352, true);
  v.setFloat32(112, slope, true);
  v.setFloat32(116, inter, true);
  v.setInt16(254, 1, true);
  affine.flat().forEach((n, i) => v.setFloat32(280 + 4 * i, n, true));
  if (data) {
    const voxels = new Int16Array(buffer, 352);
    for (let k = 0, p = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, p++) voxels[p] = value(i, j, k);
  }
  return buffer;
}
const scale = (s: number): Affine => [[s, 0, 0, 0], [0, s, 0, 0], [0, 0, s, 0]];
/** The voxel of the unpadded 3 mm grid (x, y, z), back in Hounsfield units. */
const hu = (g: Grid, x: number, y: number, z: number) => g.data[((z + g.lo[0]) * g.shape[1] + y + g.lo[1]) * g.shape[2] + x + g.lo[2]]! * STD + MEAN;

// One block phantom, 3 mm voxels, stored three ways. World coordinates of a voxel are the same in all three.
const DIMS: Dims = [20, 24, 28]; // x, y, z in RAS
const phantom = (x: number, y: number, z: number) => (x < 5 && y > 18 && z > 20 ? 1000 : x > 14 ? 40 : -800);
const RAS: [Dims, Affine, (i: number, j: number, k: number) => number] = [DIMS, scale(3), phantom];
const LPS: typeof RAS = [DIMS, [[-3, 0, 0, 57], [0, -3, 0, 69], [0, 0, 3, 0]], (i, j, k) => phantom(19 - i, 23 - j, k)];
// sagittal storage: i runs anterior, j superior, k right
const SAG: typeof RAS = [[24, 28, 20], [[0, 0, 3, 0], [3, 0, 0, 0], [0, 3, 0, 0]], (i, j, k) => phantom(k, i, j)];

describe("toModelGrid", () => {
  it("resamples like the training pipeline", () => {
    const g = toModelGrid(nii([4, 4, 4], scale(1.5), (i, j, k) => 100 * i + 10 * j + k));
    expect(g.rs).toEqual([2, 2, 2]);
    expect(g.full).toEqual([4, 4, 4]);
    // half-voxel centres: each output voxel is the mean of a pair along every axis
    expect(hu(g, 0, 0, 0)).toBeCloseTo(50 + 5 + 0.5, 2);
    expect(hu(g, 1, 1, 1)).toBeCloseTo(250 + 25 + 2.5, 2);
  });

  it("applies the slope and intercept of the file", () => {
    const g = toModelGrid(nii([4, 4, 4], scale(3), () => 100, { slope: 2, inter: -1000 }));
    expect(hu(g, 0, 0, 0)).toBeCloseTo(-800, 2);
  });

  it("is the same grid however the file is stored", () => {
    const [a, b, c] = [RAS, LPS, SAG].map((f) => toModelGrid(nii(...f)));
    for (const other of [b!, c!]) {
      expect(other.shape).toEqual(a!.shape);
      expect(other.rs).toEqual(a!.rs);
      expect(other.full).toEqual(a!.full);
      expect(Buffer.from(other.data.buffer).equals(Buffer.from(a!.data.buffer))).toBe(true);
    }
    expect(hu(a!, 0, 23, 27)).toBeCloseTo(1000, 1);
    expect(hu(a!, 19, 0, 0)).toBeCloseTo(40, 1);
  });

  it("orders the axes of a tilted scan as NiiVue does, or the drawing layer would be scrambled", () => {
    // -34 degrees about each axis: NiiVue takes the axes column by column and keeps them as stored
    const [c, n] = [Math.cos((-34 * Math.PI) / 180), Math.sin((-34 * Math.PI) / 180)];
    const tilted = [
      [3 * c * c, 3 * (c * n * n - n * c), 3 * (c * n * c + n * n), 0],
      [3 * n * c, 3 * (n * n * n + c * c), 3 * (n * n * c - c * n), 0],
      [-3 * n, 3 * c * n, 3 * c * c, 0],
    ];
    expect(toModelGrid(nii([10, 20, 30], tilted, () => 0)).full).toEqual([30, 20, 10]);
  });

  it("clips and pads", () => {
    const g = toModelGrid(nii([10, 10, 10], scale(3), (i) => (i === 0 ? -3000 : i === 1 ? 3000 : 0)));
    expect(g.shape).toEqual(PATCH);
    expect(g.lo).toEqual([27, 43, 43]);
    expect(hu(g, 0, 0, 0)).toBeCloseTo(-1004, 1);
    expect(hu(g, 1, 0, 0)).toBeCloseTo(1588, 1);
    expect(g.data[0]).toBe(0);
  });

  it("refuses a grid that is too big before allocating it", () => {
    const huge = nii([512, 512, 300], scale(10), () => 0, { data: false });
    expect(1707 * 1707 * 1000).toBeGreaterThan(MAX_GRID);
    expect(() => toModelGrid(huge)).toThrow("lobes_too_big");
  });

  it("refuses a file that ends early, or with sizes that are no sizes", () => {
    expect(() => toModelGrid(new ArrayBuffer(100))).toThrow("lobes_failed");
    expect(() => toModelGrid(nii([8, 8, 8], scale(3), () => 0, { data: false }))).toThrow("lobes_failed");
    expect(() => toModelGrid(nii([8, 8, 8], scale(0), () => 0))).toThrow("lobes_failed");
    expect(() => toModelGrid(nii([8, 8, 8], scale(Number.NaN), () => 0))).toThrow("lobes_failed");
  });
});

describe("toLabels", () => {
  /** A label 3 block at the patient's right (small x), front (large y), top (large z). */
  const mark = (g: Grid) => {
    const labels = new Uint8Array(g.shape[0] * g.shape[1] * g.shape[2]);
    for (let z = 22; z < 26; z++) for (let y = 19; y < 23; y++) for (let x = 1; x < 4; x++) labels[((z + g.lo[0]) * g.shape[1] + y + g.lo[1]) * g.shape[2] + x + g.lo[2]] = 3;
    return labels;
  };

  it("puts labels back where they came from, however the file is stored", () => {
    for (const file of [RAS, LPS, SAG]) {
      const g = toModelGrid(nii(...file));
      const out = toLabels(mark(g), g);
      // `planes` is in the RAS order of the planes, x fastest
      expect(out.planes.length).toBe(20 * 24 * 28);
      expect(out.full).toEqual([28, 24, 20]);
      expect(out.planes[2 + 20 * (20 + 24 * 23)]).toBe(3);
      expect(out.planes[17 + 20 * (20 + 24 * 23)]).toBe(0);
      expect(out.planes.reduce((n, v) => n + (v === 3 ? 1 : 0), 0)).toBe(3 * 4 * 4);
      // and `solid` is a uint8 NIfTI whose affine puts the block at the same world position
      const v = new DataView(out.solid);
      expect([v.getInt32(0, true), v.getInt16(70, true), v.getInt16(72, true)]).toEqual([348, 2, 8]);
      const [nx, ny, nz] = [v.getInt16(42, true), v.getInt16(44, true), v.getInt16(46, true)];
      const data = new Uint8Array(out.solid, 352);
      expect(data.length).toBe(nx * ny * nz);
      const at = data.indexOf(3);
      const ijk = [at % nx, Math.floor(at / nx) % ny, Math.floor(at / (nx * ny))];
      const world = [0, 1, 2].map((r) => ijk.reduce((sum, n, c) => sum + n * v.getFloat32(280 + 16 * r + 4 * c, true), v.getFloat32(280 + 16 * r + 12, true)));
      expect(world).toEqual([3, 57, 66]);
    }
  });

  it("enlarges to the planes by nearest neighbour and counts the lung before that", () => {
    const g = toModelGrid(nii([40, 40, 40], scale(1.5), () => 0));
    const labels = new Uint8Array(g.shape[0] * g.shape[1] * g.shape[2]);
    labels[(g.lo[0] * g.shape[1] + g.lo[1]) * g.shape[2] + g.lo[2]] = 1;
    labels[(g.lo[0] * g.shape[1] + g.lo[1]) * g.shape[2] + g.lo[2] + 1] = 6; // trachea is not lung
    const out = toLabels(labels, g);
    expect(out.lungMl).toBeCloseTo(0.027, 4);
    expect(out.planes.reduce((n, v) => n + (v === 1 ? 1 : 0), 0)).toBe(8);
  });
});

describe("tiles, weights and argmax", () => {
  it("covers an axis with half-overlapping windows", () => {
    expect(tiles(64, 64)).toEqual([0]);
    expect(tiles(143, 64)).toEqual([0, 26, 53, 79]);
    expect(tiles(96, 96)).toEqual([0]);
  });

  it("adds a window with more weight at its centre, and picks the largest channel", () => {
    const shape: Dims = [64, 96, 96];
    const n = 64 * 96 * 96;
    const out = new Float32Array(7 * n);
    out.fill(2, 3 * n, 4 * n);
    const acc = new Float32Array(7 * n);
    accumulate(acc, out, [0, 0, 0], shape);
    const centre = (32 * 96 + 48) * 96 + 48;
    expect(acc[3 * n + centre]).toBeCloseTo(2, 5);
    expect(acc[3 * n]).toBeCloseTo(2e-8, 12);
    expect(argmax7(acc)[centre]).toBe(3);
  });

  it("fails on a model answer that is not a number, rather than finding no lung", () => {
    for (const channel of [0, 3]) {
      const acc = new Float32Array(7 * 4);
      acc[channel * 4 + 1] = Number.NaN;
      expect(() => argmax7(acc)).toThrow("lobes_failed");
    }
  });
});
