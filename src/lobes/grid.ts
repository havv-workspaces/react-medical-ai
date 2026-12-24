// The pure part of finding the lobes: the viewer's planes to the model's 3 mm grid and back. All grid sizes are
// z, y, x (the model's order); NIfTI and the drawing layer are x fastest, which is the same memory order.
// Errors are thrown as Error("lobes_too_big" | "lobes_failed"); nothing from the file is ever put in a message.
import type { Dims } from "../ct/types";

export const PATCH: Dims = [64, 96, 96];
export const CLASSES = 7;
/** At 3 mm, about 500 x 500 x 1300 mm. The sizes in mm come from the file's header, so they are bounded here. */
export const MAX_GRID = 12_000_000;
const SPACING = 3;
// what the model was trained with (TotalSegmentator v2, Dataset297)
const [LOW, HIGH, MEAN, STD] = [-1004, 1588, -50.38697721419439, 503.39235619144];
const DATA_AT = 352;

/** `full`: the planes in RAS order; `affine`: of the unpadded 3 mm grid, RAS, three rows of four. */
export interface Grid {
  data: Float32Array;
  shape: Dims;
  lo: Dims;
  rs: Dims;
  full: Dims;
  affine: number[][];
}
export interface Labels {
  /** One byte per voxel of the planes, in their RAS order: what NiiVue's drawing layer takes. */
  planes: Uint8Array;
  /** The size `planes` was made for, z, y, x. */
  full: Dims;
  /** A uint8 NIfTI on the 3 mm grid, for the 3D view. */
  solid: ArrayBuffer;
}

const fail = (code: "lobes_too_big" | "lobes_failed"): never => {
  throw new Error(code);
};

/**
 * Which voxel axis runs along each world axis, chosen exactly as NiiVue 0.69 `calculateRAS` does: the drawing layer is
 * filled in NiiVue's order, so another choice on a tilted scan would scramble the labels. Voxel axis i takes the world
 * axis it runs most along, j the better of the two left, k the last.
 */
function axesOf(affine: number[][]): [number, number, number] {
  const size = (world: number, voxel: number) => Math.abs(affine[world]![voxel]!);
  let x = size(1, 0) > size(0, 0) ? 1 : 0;
  if (size(2, 0) > size(0, 0) && size(2, 0) > size(1, 0)) x = 2;
  const [p, q] = [0, 1, 2].filter((w) => w !== x) as [number, number];
  const y = size(p, 1) > size(q, 1) ? p : q;
  const out: [number, number, number] = [2, 2, 2];
  out[x] = 0;
  out[y] = 1;
  return out;
}

/** For each output position along one axis: the two voxels around it and the weight of the second. */
function taps(old: number, next: number) {
  return Array.from({ length: next }, (_, i) => {
    const at = Math.min(old - 1, Math.max(0, ((i + 0.5) * old) / next - 0.5));
    const first = Math.floor(at);
    return [first, Math.min(old - 1, first + 1), at - first] as const;
  });
}

/** The planes as RAS reads them, from the header alone. Sizes are x, y, z here. */
function rasHeader(planes: ArrayBuffer) {
  if (planes.byteLength < DATA_AT) fail("lobes_failed");
  const v = new DataView(planes);
  const dims = [0, 1, 2].map((i) => v.getInt16(42 + 2 * i, true)) as Dims;
  if (dims.some((n) => n < 1)) fail("lobes_failed");
  const affine = [0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => v.getFloat32(280 + 16 * r + 4 * c, true)));
  const norm = [0, 1, 2].map((c) => Math.hypot(...affine.map((r) => r[c]!)));
  if (!affine.flat().every(Number.isFinite) || norm.some((n) => n === 0)) fail("lobes_failed");

  const axis = axesOf(affine);
  const flip = axis.map((a, w) => affine[w]![a]! < 0);
  // x, y, z in RAS
  const size = axis.map((a) => dims[a]!);
  const spacing = axis.map((a) => norm[a]!);
  const step = [1, dims[0], dims[0] * dims[1]];
  // the stored index of RAS (0, 0, 0), and the signed step along each RAS axis
  let base = 0;
  const stride = axis.map((a, w) => {
    if (!flip[w]) return step[a]!;
    base += (dims[a]! - 1) * step[a]!;
    return -step[a]!;
  });
  // the columns of the RAS planes, and where their first voxel is
  const columns = axis.map((a, w) => affine.map((r) => r[a]! * (flip[w] ? -1 : 1)));
  const origin = affine.map((r) => r[3]! + axis.reduce((sum, a, w) => sum + (flip[w] ? r[a]! * (dims[a]! - 1) : 0), 0));
  const count = dims[0] * dims[1] * dims[2];
  const voxels = () => {
    if (planes.byteLength < DATA_AT + 2 * count) fail("lobes_failed");
    return new Int16Array(planes, DATA_AT, count);
  };
  return { size, spacing, base, stride, columns, origin, voxels, slope: v.getFloat32(112, true) || 1, inter: v.getFloat32(116, true) };
}

export interface RasView {
  voxels: Int16Array;
  /** The stored index of RAS (0, 0, 0); `stride`, `size` and `spacing` are z, y, x. */
  base: number;
  stride: Dims;
  size: Dims;
  spacing: Dims;
  slope: number;
  inter: number;
  /** Three rows: voxel x, y, z of the RAS planes and 1, to millimetres in the world. */
  affine: number[][];
}

const zyx = ([x, y, z]: number[]): Dims => [z!, y!, x!];

export function rasView(planes: ArrayBuffer): RasView {
  const h = rasHeader(planes);
  const affine = [0, 1, 2].map((r) => [...h.columns.map((c) => c[r]!), h.origin[r]!]);
  return { voxels: h.voxels(), base: h.base, stride: zyx(h.stride), size: zyx(h.size), spacing: zyx(h.spacing), slope: h.slope, inter: h.inter, affine };
}

export function toModelGrid(planes: ArrayBuffer): Grid {
  const { size, spacing, base, stride, columns, origin, voxels: read, slope, inter } = rasHeader(planes);
  const next = size.map((n, w) => Math.max(1, Math.round((n * spacing[w]!) / SPACING)));
  const rs: Dims = [next[2]!, next[1]!, next[0]!];
  const shape = rs.map((n, i) => Math.max(n, PATCH[i]!)) as Dims;
  if (shape[0] * shape[1] * shape[2] > MAX_GRID) fail("lobes_too_big");
  const voxels = read();

  const [xs, ys, zs] = size.map((n, w) => taps(n, next[w]!));
  const lo = shape.map((n, i) => Math.floor((n - rs[i]!) / 2)) as Dims;
  const data = new Float32Array(shape[0] * shape[1] * shape[2]);
  const [sx, sy, sz] = stride as [number, number, number];
  for (let z = 0; z < rs[0]; z++) {
    const [z0, z1, fz] = zs![z]!;
    for (let y = 0; y < rs[1]; y++) {
      const [y0, y1, fy] = ys![y]!;
      let to = ((z + lo[0]) * shape[1] + y + lo[1]) * shape[2] + lo[2];
      // the four rows around this one, and along each the value between the two neighbours
      const p = base + z0 * sz + y0 * sy;
      const q = base + z0 * sz + y1 * sy;
      const r = base + z1 * sz + y0 * sy;
      const u = base + z1 * sz + y1 * sy;
      for (let x = 0; x < rs[2]; x++) {
        const [x0, x1, fx] = xs![x]!;
        const left = x0 * sx;
        const right = x1 * sx;
        const a = voxels[p + left]! + (voxels[p + right]! - voxels[p + left]!) * fx;
        const b = voxels[q + left]! + (voxels[q + right]! - voxels[q + left]!) * fx;
        const c = voxels[r + left]! + (voxels[r + right]! - voxels[r + left]!) * fx;
        const d = voxels[u + left]! + (voxels[u + right]! - voxels[u + left]!) * fx;
        const near = a + (b - a) * fy;
        const hu = (near + (c + (d - c) * fy - near) * fz) * slope + inter;
        data[to++] = (Math.min(HIGH, Math.max(LOW, hu)) - MEAN) / STD;
      }
    }
  }

  // the columns of the RAS planes, then of the 3 mm grid: voxel 0 sits half a voxel further in
  const factor = size.map((n, w) => n / next[w]!);
  const grid = [0, 1, 2].map((r) => [
    ...[0, 1, 2].map((w) => columns[w]![r]! * factor[w]!),
    origin[r]! + [0, 1, 2].reduce((sum, w) => sum + columns[w]![r]! * (0.5 * factor[w]! - 0.5), 0),
  ]);
  return { data, shape, lo, rs, full: [size[2]!, size[1]!, size[0]!], affine: grid };
}

/** The labels as a NIfTI-1 file: uint8, an sform, millimetres, no text. */
export function toFile(voxels: (data: Uint8Array) => void, [nz, ny, nx]: Dims, affine: number[][]): ArrayBuffer {
  const buffer = new ArrayBuffer(DATA_AT + nx * ny * nz);
  const v = new DataView(buffer);
  v.setInt32(0, 348, true);
  [3, nx, ny, nz, 1, 1, 1, 1].forEach((n, i) => v.setInt16(40 + 2 * i, n, true));
  v.setInt16(70, 2, true);
  v.setInt16(72, 8, true);
  [1, ...[0, 1, 2].map((c) => Math.hypot(...affine.map((r) => r[c]!)))].forEach((n, i) => v.setFloat32(76 + 4 * i, n, true));
  v.setFloat32(108, DATA_AT, true);
  v.setFloat32(112, 1, true);
  v.setUint8(123, 2);
  v.setInt16(254, 1, true);
  affine.flat().forEach((n, i) => v.setFloat32(280 + 4 * i, n, true));
  v.setUint32(344, 0x00312b6e, true);
  voxels(new Uint8Array(buffer, DATA_AT));
  return buffer;
}

export function toLabels(labels: Uint8Array, { shape, lo, rs, full, affine }: Grid): Labels & { lungMl: number } {
  const small = new Uint8Array(rs[0] * rs[1] * rs[2]);
  for (let z = 0, to = 0; z < rs[0]; z++)
    for (let y = 0; y < rs[1]; y++, to += rs[2]) {
      const from = ((z + lo[0]) * shape[1] + y + lo[1]) * shape[2] + lo[2];
      small.set(labels.subarray(from, from + rs[2]), to);
    }
  let lung = 0;
  for (let p = 0; p < small.length; p++) if (small[p]! >= 1 && small[p]! <= 5) lung++;
  const [[a, b, c], [d, e, f], [g, h, i]] = affine as [[number, number, number], [number, number, number], [number, number, number]];
  const voxelMm3 = Math.abs(a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g));

  const nearest = (to: number, from: number) => Int32Array.from({ length: to }, (_, n) => Math.min(from - 1, Math.floor(((n + 0.5) * from) / to)));
  const [zs, ys, xs] = [nearest(full[0], rs[0]), nearest(full[1], rs[1]), nearest(full[2], rs[2])];
  const planes = new Uint8Array(full[0] * full[1] * full[2]);
  for (let z = 0, to = 0; z < full[0]; z++)
    for (let y = 0; y < full[1]; y++) {
      const row = (zs[z]! * rs[1] + ys[y]!) * rs[2];
      for (let x = 0; x < full[2]; x++) planes[to++] = small[row + xs[x]!]!;
    }
  return { planes, full, solid: toFile((data) => data.set(small), rs, affine), lungMl: (lung * voxelMm3) / 1000 };
}

export function tiles(n: number, patch: number): number[] {
  if (n <= patch) return [0];
  const count = Math.ceil((n - patch) / (patch / 2)) + 1;
  return Array.from({ length: count }, (_, i) => Math.round(((n - patch) / (count - 1)) * i));
}

let weights: Float32Array | undefined;
/** A Gaussian over the patch: a window is trusted most at its middle. */
function patchWeights(): Float32Array {
  if (weights) return weights;
  const [gz, gy, gx] = PATCH.map((p) => Array.from({ length: p }, (_, i) => Math.exp(-((i - Math.floor(p / 2)) ** 2) / (2 * (p / 8) ** 2)))) as [number[], number[], number[]];
  weights = new Float32Array(PATCH[0] * PATCH[1] * PATCH[2]);
  for (let z = 0, p = 0; z < PATCH[0]; z++) for (let y = 0; y < PATCH[1]; y++) for (let x = 0; x < PATCH[2]; x++) weights[p++] = Math.max(1e-8, gz[z]! * gy[y]! * gx[x]!);
  return weights;
}

/** Adds one PATCH-sized output of CLASSES channels at `at` (z, y, x), weighted. */
export function accumulate(acc: Float32Array, out: Float32Array, at: Dims, shape: Dims): void {
  const w = patchWeights();
  const [pz, py, px] = PATCH;
  const all = shape[0] * shape[1] * shape[2];
  for (let c = 0; c < CLASSES; c++) {
    let from = c * w.length;
    let p = 0;
    for (let z = 0; z < pz; z++)
      for (let y = 0; y < py; y++) {
        let to = c * all + ((z + at[0]) * shape[1] + y + at[1]) * shape[2] + at[2];
        for (let x = 0; x < px; x++) acc[to++]! += out[from++]! * w[p++]!;
      }
  }
}

export function argmax7(acc: Float32Array): Uint8Array {
  const n = acc.length / CLASSES;
  const out = new Uint8Array(n);
  const best = acc.slice(0, n);
  // NaN loses every comparison: unseen, a broken answer would read as "no lung here"
  for (let p = 0; p < n; p++) if (Number.isNaN(best[p])) fail("lobes_failed");
  for (let c = 1; c < CLASSES; c++)
    for (let p = 0, at = c * n; p < n; p++, at++) {
      const value = acc[at]!;
      if (value > best[p]!) {
        best[p] = value;
        out[p] = c;
      } else if (Number.isNaN(value)) fail("lobes_failed");
    }
  return out;
}
