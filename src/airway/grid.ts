// The pure part of the airway tree: the box of the lobes, the viewer's planes to the model's 1 mm grid a slab at a
// time, the blended answer, and the way back. All sizes are z, y, x in RAS. Errors are fixed codes.
import type { Dims } from "../ct/types";
import { tiles, toFile, type RasView } from "../lobes/grid";

export const PATCH: Dims = [48, 96, 96];
export const SPACING: Dims = [1, 0.703125, 0.703125];
/** 79 million ran in the spike; the four measured crops had at most 54 million. */
export const MAX_AIRWAY = 80_000_000;
export const THICK_MM = 2.5;
// what the model was trained with (TotalSegmentator v2.5, Dataset117)
const [LOW, HIGH, MEAN, STD] = [-1024, 499, -302.0950927734375, 412.8112487792969];
export const AIR = (LOW - MEAN) / STD;
/** A piece of lung under this is a stray label, and would widen the box. */
const MIN_LUNG_PIECE_MM3 = 10_000;
const MARGIN_MM = 10;
const AIRWAY_LABEL = 7;
const DATA_AT = 352;

/** Millimetres from the scan's RAS corner. */
export interface Box {
  lo: Dims;
  hi: Dims;
}

const fail = (code: "airway_too_big" | "airway_failed"): never => {
  throw new Error(code);
};

/** A uint8 NIfTI as the lobe search writes it: voxels, sizes and spacing, z, y, x. */
function labelsOf(file: ArrayBuffer) {
  const v = new DataView(file);
  const dims = [0, 1, 2].map((i) => v.getInt16(46 - 2 * i, true)) as Dims;
  const spacing = [2, 1, 0].map((c) => Math.hypot(...[0, 1, 2].map((r) => v.getFloat32(280 + 16 * r + 4 * c, true)))) as Dims;
  return { data: new Uint8Array(file, DATA_AT, dims[0] * dims[1] * dims[2]), dims, spacing };
}

/** The connected pieces (26 neighbours) of everything that is 1 in `mask`; each is marked 2 and handed to `on`. */
function pieces(mask: Uint8Array, [nz, ny, nx]: Dims, on: (members: number[]) => void): void {
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1) continue;
    mask[start] = 2;
    const members = [start];
    for (let at = 0; at < members.length; at++) {
      const p = members[at]!;
      const x = p % nx;
      const y = Math.floor(p / nx) % ny;
      const z = Math.floor(p / (nx * ny));
      for (let k = Math.max(0, z - 1); k <= Math.min(nz - 1, z + 1); k++)
        for (let j = Math.max(0, y - 1); j <= Math.min(ny - 1, y + 1); j++)
          for (let i = Math.max(0, x - 1); i <= Math.min(nx - 1, x + 1); i++) {
            const q = (k * ny + j) * nx + i;
            if (mask[q] !== 1) continue;
            mask[q] = 2;
            members.push(q);
          }
    }
    on(members);
  }
}

/** Around the lobes and the trachea, 10 mm wider, never outside the scan. */
export function boxOf(solid: ArrayBuffer): Box {
  const { data, dims, spacing } = labelsOf(solid);
  const mask = Uint8Array.from(data, (v) => (v >= 1 && v <= 6 ? 1 : 0));
  const voxelMm3 = spacing[0] * spacing[1] * spacing[2];
  const lo: Dims = [Infinity, Infinity, Infinity];
  const hi: Dims = [-Infinity, -Infinity, -Infinity];
  pieces(mask, dims, (members) => {
    if (members.length * voxelMm3 < MIN_LUNG_PIECE_MM3) return;
    for (const p of members) {
      const at = [Math.floor(p / (dims[1] * dims[2])), Math.floor(p / dims[2]) % dims[1], p % dims[2]];
      for (let a = 0; a < 3; a++) {
        if (at[a]! < lo[a]!) lo[a] = at[a]!;
        if (at[a]! + 1 > hi[a]!) hi[a] = at[a]! + 1;
      }
    }
  });
  if (!Number.isFinite(lo[0])) fail("airway_failed");
  return {
    lo: lo.map((n, a) => Math.max(0, n * spacing[a]! - MARGIN_MM)) as Dims,
    hi: hi.map((n, a) => Math.min(dims[a]! * spacing[a]!, n * spacing[a]! + MARGIN_MM)) as Dims,
  };
}

export function gridOf(_view: RasView, { lo, hi }: Box): Dims {
  const shape = PATCH.map((p, a) => Math.max(p, Math.round((hi[a]! - lo[a]!) / SPACING[a]!))) as Dims;
  if (shape[0] * shape[1] * shape[2] > MAX_AIRWAY) fail("airway_too_big");
  return shape;
}

export const isThick = (view: RasView): boolean => Math.max(...view.spacing) > THICK_MM;

/** For each grid position along one axis: the two voxels around it, the weight of the second, and whether it is in. */
function taps(view: RasView, box: Box, shape: Dims, a: 0 | 1 | 2) {
  const [size, mm] = [view.size[a], view.spacing[a]];
  return Array.from({ length: shape[a] }, (_, i) => {
    const at = box.lo[a] + (i + 0.5) * SPACING[a];
    const index = Math.min(size - 1, Math.max(0, at / mm - 0.5));
    const first = Math.floor(index);
    return { first, second: Math.min(size - 1, first + 1), f: index - first, inside: at < size * mm };
  });
}

/**
 * The model's input, 48 slices from `z0`, trilinear and normalised; outside the scan it is air. One buffer is reused:
 * slices the last slab already had are moved, not sampled again.
 */
export function createSampler(view: RasView, box: Box, shape: Dims): (z0: number) => Float32Array {
  const [, ny, nx] = shape;
  const [zs, ys, xs] = [taps(view, box, shape, 0), taps(view, box, shape, 1), taps(view, box, shape, 2)];
  const { voxels, base, slope, inter } = view;
  const [sz, sy, sx] = view.stride;
  const slab = new Float32Array(PATCH[0] * ny * nx);
  let start = -1;

  const slice = (z: number, to: number) => {
    const tz = zs[z]!;
    if (!tz.inside) return void slab.fill(AIR, to, to + ny * nx);
    for (let y = 0; y < ny; y++) {
      const ty = ys[y]!;
      if (!ty.inside) {
        slab.fill(AIR, to, (to += nx));
        continue;
      }
      // the four rows around this one, and along each the value between the two neighbours
      const p = base + tz.first * sz + ty.first * sy;
      const q = base + tz.first * sz + ty.second * sy;
      const r = base + tz.second * sz + ty.first * sy;
      const u = base + tz.second * sz + ty.second * sy;
      for (let x = 0; x < nx; x++) {
        const tx = xs[x]!;
        if (!tx.inside) {
          slab[to++] = AIR;
          continue;
        }
        const left = tx.first * sx;
        const right = tx.second * sx;
        const a = voxels[p + left]! + (voxels[p + right]! - voxels[p + left]!) * tx.f;
        const b = voxels[q + left]! + (voxels[q + right]! - voxels[q + left]!) * tx.f;
        const c = voxels[r + left]! + (voxels[r + right]! - voxels[r + left]!) * tx.f;
        const d = voxels[u + left]! + (voxels[u + right]! - voxels[u + left]!) * tx.f;
        const near = a + (b - a) * ty.f;
        const hu = (near + (c + (d - c) * ty.f - near) * tz.f) * slope + inter;
        slab[to++] = (Math.min(HIGH, Math.max(LOW, hu)) - MEAN) / STD;
      }
    }
  };

  return (z0) => {
    const depth = PATCH[0];
    const kept = start >= 0 && z0 >= start && z0 < start + depth ? start + depth - z0 : 0;
    if (kept) slab.copyWithin(0, (z0 - start) * ny * nx);
    for (let z = kept; z < depth; z++) slice(z0 + z, z * ny * nx);
    start = z0;
    return slab;
  };
}

/** A Gaussian along one side of the patch: a window is trusted most at its middle. */
const weights = (p: number) => Float32Array.from({ length: p }, (_, i) => Math.max(Math.exp(-((i - (p - 1) / 2) ** 2) / (2 * (p / 8) ** 2)), 1e-3));

/**
 * The blended answer of the sliding window, held only one patch deep: patches arrive in z order, and `finish` hands out
 * the slices no later patch can reach, as margin x 8 in a byte.
 */
export function createSlab(shape: Dims) {
  const [nz, ny, nx] = shape;
  const gauss = PATCH.map(weights) as [Float32Array, Float32Array, Float32Array];
  const sums = shape.map((n, a) => {
    const sum = new Float32Array(n);
    for (const start of tiles(n, PATCH[a]!)) gauss[a]!.forEach((w, i) => (sum[start + i]! += w));
    return sum;
  }) as [Float32Array, Float32Array, Float32Array];
  const depth = Math.min(PATCH[0], nz);
  const acc = new Float32Array(depth * ny * nx);
  /** The grid slice `acc` begins with. */
  let from = 0;
  return {
    add(out: Float32Array, [z0, y0, x0]: Dims): void {
      const [pz, py, px] = PATCH;
      for (let z = 0, p = 0; z < pz; z++)
        for (let y = 0; y < py; y++) {
          const w = gauss[0][z]! * gauss[1][y]!;
          let to = ((z + z0 - from) * ny + y + y0) * nx + x0;
          for (let x = 0; x < px; x++) acc[to++]! += out[p++]! * w * gauss[2][x]!;
        }
    },
    finish(z0: number, z1: number): Int8Array {
      const out = new Int8Array((z1 - z0) * ny * nx);
      for (let z = z0, p = 0; z < z1; z++)
        for (let y = 0; y < ny; y++) {
          const w = sums[0][z]! * sums[1][y]!;
          let at = ((z - from) * ny + y) * nx;
          for (let x = 0; x < nx; x++) {
            const value = acc[at++]! / (w * sums[2][x]!);
            // NaN would read as "no airway here"
            if (Number.isNaN(value)) fail("airway_failed");
            out[p++] = Math.max(-127, Math.min(127, Math.round(value * 8)));
          }
        }
      acc.copyWithin(0, (z1 - from) * ny * nx);
      acc.fill(0, acc.length - (z1 - from) * ny * nx);
      from = z1;
      return out;
    },
  };
}

/** Drops, in place, every piece smaller than `minMm3`. A tree broken at a bronchus keeps both halves. */
export function keepPieces(mask: Uint8Array, shape: Dims, voxelMm3: number, minMm3 = 50): void {
  pieces(mask, shape, (members) => {
    if (members.length * voxelMm3 < minMm3) for (const p of members) mask[p] = 0;
  });
  for (let p = 0; p < mask.length; p++) if (mask[p] === 2) mask[p] = 1;
}

/** The mask on the planes, nearest, so that it agrees with the pieces that were kept. */
export function toPlanes(mask: Uint8Array, shape: Dims, box: Box, view: RasView): Uint8Array {
  const [zs, ys, xs] = view.size.map((n, a) =>
    Int32Array.from({ length: n }, (_, i) => {
      const at = Math.floor(((i + 0.5) * view.spacing[a]! - box.lo[a]!) / SPACING[a]!);
      return at >= 0 && at < shape[a]! ? at : -1;
    }),
  ) as [Int32Array, Int32Array, Int32Array];
  const out = new Uint8Array(view.size[0] * view.size[1] * view.size[2]);
  for (let z = 0, p = 0; z < view.size[0]; z++)
    for (let y = 0; y < view.size[1]; y++) {
      if (zs[z]! < 0 || ys[y]! < 0) {
        p += view.size[2];
        continue;
      }
      const row = (zs[z]! * shape[1] + ys[y]!) * shape[2];
      for (let x = 0; x < view.size[2]; x++, p++) if (xs[x]! >= 0) out[p] = mask[row + xs[x]!]!;
    }
  return out;
}

/**
 * The 3D view's volume: the whole scan on a 1.5 mm grid (coarser if that is more than 256^3), 7 where any airway voxel
 * falls in a cell, the nearest lobe label elsewhere. A thin branch is never lost to the coarser grid.
 */
export function toSolid(mask: Uint8Array, shape: Dims, box: Box, view: RasView, lobes: ArrayBuffer): ArrayBuffer {
  const extent = view.size.map((n, a) => n * view.spacing[a]!) as Dims;
  let step = 1.5;
  const sizes = () => extent.map((mm) => Math.max(1, Math.ceil(mm / step - 1e-6))) as Dims;
  while (sizes().reduce((n, side) => n * side, 1) > 256 ** 3) step *= 1.01;
  const dims = sizes();
  const [nz, ny, nx] = dims;
  // voxel 0 of the new grid sits this many planes voxels in, x, y, z
  const factor = [2, 1, 0].map((a) => step / view.spacing[a]!);
  const affine = view.affine.map((r) => [
    ...[0, 1, 2].map((c) => r[c]! * factor[c]!),
    r[3]! + [0, 1, 2].reduce((sum, c) => sum + r[c]! * (0.5 * factor[c]! - 0.5), 0),
  ]);
  const label = labelsOf(lobes);
  return toFile(
    (data) => {
      const near = dims.map((n, a) => Int32Array.from({ length: n }, (_, i) => Math.min(label.dims[a]! - 1, Math.floor(((i + 0.5) * step) / label.spacing[a]!))));
      for (let z = 0, p = 0; z < nz; z++)
        for (let y = 0; y < ny; y++) {
          const row = (near[0]![z]! * label.dims[1] + near[1]![y]!) * label.dims[2];
          for (let x = 0; x < nx; x++) data[p++] = label.data[row + near[2]![x]!]!;
        }
      for (let z = 0, p = 0; z < shape[0]; z++)
        for (let y = 0; y < shape[1]; y++)
          for (let x = 0; x < shape[2]; x++, p++) {
            if (!mask[p]) continue;
            const at = [z, y, x].map((i, a) => Math.floor((box.lo[a]! + (i + 0.5) * SPACING[a]!) / step));
            if (at[0]! < nz && at[1]! < ny && at[2]! < nx) data[(at[0]! * ny + at[1]!) * nx + at[2]!] = AIRWAY_LABEL;
          }
    },
    dims,
    affine,
  );
}
