import { describe, expect, it } from "vitest";
import type { Dims } from "../ct/types";
import { rasView } from "../lobes/grid";
import { AIR, boxOf, createSampler, createSlab, gridOf, isThick, keepPieces, MAX_AIRWAY, PATCH, toPlanes, toSolid, type Box } from "./grid";

type Affine = number[][];
const MEAN = -302.0950927734375;
const STD = 412.8112487792969;

/** A NIfTI as the viewer writes them. `dims` and `value` are x, y, z. */
function nii(dims: Dims, affine: Affine, value: (i: number, j: number, k: number) => number, type: 2 | 4 = 4, data = true): ArrayBuffer {
  const [nx, ny, nz] = dims;
  const buffer = new ArrayBuffer(352 + (data ? (type / 2) * nx * ny * nz : 0));
  const v = new DataView(buffer);
  v.setInt32(0, 348, true);
  [3, nx, ny, nz].forEach((n, i) => v.setInt16(40 + 2 * i, n, true));
  v.setInt16(70, type, true);
  v.setFloat32(108, 352, true);
  v.setFloat32(112, 1, true);
  v.setInt16(254, 1, true);
  affine.flat().forEach((n, i) => v.setFloat32(280 + 4 * i, n, true));
  if (data) {
    const voxels = type === 4 ? new Int16Array(buffer, 352) : new Uint8Array(buffer, 352);
    for (let k = 0, p = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, p++) voxels[p] = value(i, j, k);
  }
  return buffer;
}
const scale = (x: number, y = x, z = x): Affine => [[x, 0, 0, 0], [0, y, 0, 0], [0, 0, z, 0]];
/** Every voxel of a view, in RAS order, x fastest. */
const read = (view: ReturnType<typeof rasView>) => {
  const [nz, ny, nx] = view.size;
  const out: number[] = [];
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) out.push(view.voxels[view.base + z * view.stride[0] + y * view.stride[1] + x * view.stride[2]]!);
  return out;
};

describe("rasView", () => {
  const phantom = (x: number, y: number, z: number) => x + 10 * y + 100 * z;
  it("gives the same voxels however the file is stored", () => {
    const ras = rasView(nii([8, 9, 10], scale(1), phantom));
    const lps = rasView(nii([8, 9, 10], [[-1, 0, 0, 7], [0, -1, 0, 8], [0, 0, 1, 0]], (i, j, k) => phantom(7 - i, 8 - j, k)));
    const sag = rasView(nii([9, 10, 8], [[0, 0, 1, 0], [1, 0, 0, 0], [0, 1, 0, 0]], (i, j, k) => phantom(k, i, j)));
    expect(ras.size).toEqual([10, 9, 8]);
    for (const other of [lps, sag]) {
      expect(other.size).toEqual(ras.size);
      expect(read(other)).toEqual(read(ras));
    }
  });
});

describe("boxOf", () => {
  // 40 x 40 x 40 voxels of 3 mm; a 30 mm lung block (27 mL) at voxels 10..19 along z and x, 5..14 along y
  const block = (i: number, j: number, k: number) => (i >= 10 && i < 20 && j >= 5 && j < 15 && k >= 10 && k < 20 ? 1 : 0);
  it("is the labelled block and 10 mm around it, never outside the scan", () => {
    expect(boxOf(nii([40, 40, 40], scale(3), block, 2))).toEqual({ lo: [20, 5, 20], hi: [70, 55, 70] });
    expect(boxOf(nii([40, 40, 40], scale(3), (i, j, k) => (i < 10 && j < 10 && k < 10 ? 2 : 0), 2))).toEqual({ lo: [0, 0, 0], hi: [40, 40, 40] });
  });
  it("is not widened by a stray speck far away", () => {
    const stray = (i: number, j: number, k: number) => block(i, j, k) || (i === 39 && j === 39 && k > 36 ? 5 : 0);
    expect(boxOf(nii([40, 40, 40], scale(3), stray, 2))).toEqual(boxOf(nii([40, 40, 40], scale(3), block, 2)));
  });
  it("fails when no piece is large enough to be a lung", () => {
    expect(() => boxOf(nii([20, 20, 20], scale(3), (i, j, k) => (i + j + k === 0 ? 1 : 0), 2))).toThrow("airway_failed");
  });
});

describe("gridOf and the sampler", () => {
  const view = rasView(nii([96, 96, 120], scale(0.703125, 0.703125, 1), (i, _j, k) => (i < 48 ? 100 : 0) + k));
  const whole: Box = { lo: [0, 0, 0], hi: [120, 67.5, 67.5] };

  it("has at least one patch on every side", () => {
    expect(gridOf(view, { lo: [0, 0, 0], hi: [10, 10, 10] })).toEqual(PATCH);
    expect(gridOf(view, whole)).toEqual([120, 96, 96]);
  });

  it("refuses a grid over the limit before anything is allocated", () => {
    expect(MAX_AIRWAY).toBe(80_000_000);
    // 400 x 427 x 427 = 73 million, 400 x 455 x 455 = 83 million
    expect(gridOf(view, { lo: [0, 0, 0], hi: [400, 300, 300] })).toEqual([400, 427, 427]);
    expect(() => gridOf(view, { lo: [0, 0, 0], hi: [400, 320, 320] })).toThrow("airway_too_big");
  });

  it("normalises what it reads and calls what is outside the scan air", () => {
    const sample = createSampler(view, { lo: [0, 0, 0], hi: [20, 67.5, 67.5] }, [48, 96, 96]);
    const slab = sample(0);
    expect(slab.length).toBe(48 * 96 * 96);
    // on its own grid: the value itself
    expect(slab[0]! * STD + MEAN).toBeCloseTo(100, 2);
    expect(slab[10 * 96 * 96 + 95]! * STD + MEAN).toBeCloseTo(10, 2);
    const beyond = createSampler(view, { lo: [100, 0, 0], hi: [120, 67.5, 67.5] }, [48, 96, 96])(0);
    expect(beyond[47 * 96 * 96]).toBeCloseTo(AIR, 5);
  });

  it("gives the same slabs one after another as each on its own", () => {
    const next = createSampler(view, whole, [120, 96, 96]);
    for (const z0 of [0, 24, 48, 72]) {
      const alone = createSampler(view, whole, [120, 96, 96])(z0);
      expect(Buffer.from(next(z0).buffer).equals(Buffer.from(alone.buffer))).toBe(true);
    }
  });
});

describe("createSlab", () => {
  it("blends like the whole array would", () => {
    const shape: Dims = [72, 96, 96];
    const [pz, py, px] = PATCH;
    const a = new Float32Array(pz * py * px).fill(2);
    const b = new Float32Array(pz * py * px).fill(-4);
    const slab = createSlab(shape);
    slab.add(a, [0, 0, 0]);
    const first = slab.finish(0, 24);
    slab.add(b, [24, 0, 0]);
    const rest = slab.finish(24, 72);
    const weight = (i: number) => Math.max(Math.exp(-((i - (pz - 1) / 2) ** 2) / (2 * (pz / 8) ** 2)), 1e-3);
    for (const z of [0, 23, 24, 30, 36, 47, 48, 71]) {
      const [wa, wb] = [z < 48 ? weight(z) : 0, z >= 24 ? weight(z - 24) : 0];
      const want = ((2 * wa - 4 * wb) / (wa + wb)) * 8;
      const got = z < 24 ? first[z * 96 * 96]! : rest[(z - 24) * 96 * 96]!;
      expect(Math.abs(got - want)).toBeLessThanOrEqual(1);
    }
    expect(first.length).toBe(24 * 96 * 96);
    expect(rest.length).toBe(48 * 96 * 96);
  });

  it("clamps what does not fit a byte", () => {
    const shape: Dims = [...PATCH];
    const slab = createSlab(shape);
    slab.add(new Float32Array(48 * 96 * 96).fill(100), [0, 0, 0]);
    expect(slab.finish(0, 48)[5]).toBe(127);
  });
});

describe("keepPieces", () => {
  it("keeps two large pieces and drops a small one", () => {
    const shape: Dims = [10, 10, 40];
    const mask = new Uint8Array(10 * 10 * 40);
    const fill = (x0: number, n: number) => {
      for (let z = 0; z < 5; z++) for (let y = 0; y < 5; y++) for (let x = x0; x < x0 + n; x++) mask[(z * 10 + y) * 40 + x] = 1;
    };
    fill(0, 4); // 100 voxels
    fill(10, 4); // 100
    mask[(8 * 10 + 8) * 40 + 30] = 1;
    keepPieces(mask, shape, 1, 50);
    expect(mask.reduce((n, v) => n + v, 0)).toBe(200);
    expect(mask[(8 * 10 + 8) * 40 + 30]).toBe(0);
  });

  it("joins voxels that only touch at a corner", () => {
    const mask = new Uint8Array(4 * 4 * 4);
    for (let i = 0; i < 4; i++) mask[(i * 4 + i) * 4 + i] = 1;
    keepPieces(mask, [4, 4, 4], 20, 50);
    expect(mask.reduce((n, v) => n + v, 0)).toBe(4);
  });
});

describe("toPlanes, toSolid and isThick", () => {
  const view = rasView(nii([96, 96, 48], scale(0.703125, 0.703125, 1), () => 0));
  const box: Box = { lo: [0, 0, 0], hi: [48, 67.5, 67.5] };
  const tube = new Uint8Array(48 * 96 * 96);
  for (let z = 5; z < 40; z++) tube[(z * 96 + 50) * 96 + 20] = 1;

  it("gives a mask back exactly on an equal grid", () => {
    expect(Buffer.from(toPlanes(tube, PATCH, box, view)).equals(Buffer.from(tube))).toBe(true);
  });

  it("puts 7 wherever a cell holds airway, and the lobe elsewhere", () => {
    const lobes = nii([23, 23, 16], scale(3), () => 3, 2);
    const file = toSolid(tube, PATCH, box, view, lobes);
    const v = new DataView(file);
    const [nx, ny, nz] = [v.getInt16(42, true), v.getInt16(44, true), v.getInt16(46, true)];
    const data = new Uint8Array(file, 352);
    expect(data.length).toBe(nx * ny * nz);
    expect(nx * ny * nz).toBeLessThanOrEqual(256 ** 3);
    expect(v.getFloat32(80, true)).toBeCloseTo(1.5, 5);
    // the tube is one voxel thin and still there along its whole length
    const sevens = new Set<number>();
    data.forEach((value, p) => value === 7 && sevens.add(Math.floor(p / (nx * ny))));
    expect([...sevens].sort((a, b) => a - b)).toEqual(Array.from({ length: 24 }, (_, i) => i + 3));
    expect(data[0]).toBe(3);
  });

  it("calls slices over 2.5 mm thick", () => {
    expect(isThick(rasView(nii([8, 8, 8], scale(0.7, 0.7, 1.25), () => 0)))).toBe(false);
    expect(isThick(rasView(nii([8, 8, 8], scale(0.7, 0.7, 5), () => 0)))).toBe(true);
  });
});
