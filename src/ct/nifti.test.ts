import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOnly, halve, prepare } from "./nifti";
import { PLANES_COMPUTER, SMALL, type Dims, type Limits, type Volume } from "./types";

const TYPES = { uint8: [2, 8], int16: [4, 16], int32: [8, 32], float32: [16, 32], rgb: [128, 24], float64: [64, 64], int8: [256, 8], uint16: [512, 16], rgba: [2304, 32] } as const;
type Type = keyof typeof TYPES;
interface Options {
  dims?: number[];
  type?: Type;
  data?: ArrayLike<number>;
  slope?: number;
  inter?: number;
  sform?: number[][] | null;
  qform?: { b: number; c: number; d: number; offset: number[]; qfac: number } | null;
  spacing?: number[];
  /** xyzt_units: 1 metre, 2 millimetre, 3 micron. */
  units?: number;
  gzip?: boolean;
  bigEndian?: boolean;
  /** Header only: no voxel data at all. */
  noData?: boolean;
}
const IDENTITY = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];

function nii({ dims = [8, 8, 8], type = "int16", data, slope = 1, inter = 0, sform = IDENTITY, qform = null, spacing = [1, 1, 1], gzip = false, bigEndian = false, noData = false, units = 0 }: Options = {}): Blob {
  const count = dims.reduce((a, b) => a * Math.max(b, 0), 1);
  const [code, bits] = TYPES[type];
  const bytes = new Uint8Array(352 + (noData ? 0 : count * (bits / 8)));
  const v = new DataView(bytes.buffer);
  const le = !bigEndian;
  v.setInt32(0, 348, le);
  v.setInt16(40, dims.length, le);
  for (let i = 0; i < 7; i++) v.setInt16(42 + 2 * i, dims[i] ?? 1, le);
  v.setInt16(70, code, le);
  v.setInt16(72, bits, le);
  v.setFloat32(76, qform?.qfac ?? 1, le);
  spacing.forEach((s, i) => v.setFloat32(80 + 4 * i, s, le));
  v.setFloat32(108, 352, le);
  v.setUint8(123, units);
  v.setFloat32(112, slope, le);
  v.setFloat32(116, inter, le);
  if (qform) {
    v.setInt16(252, 1, le);
    [qform.b, qform.c, qform.d, ...qform.offset].forEach((x, i) => v.setFloat32(256 + 4 * i, x, le));
  }
  if (sform) {
    v.setInt16(254, 1, le);
    sform.flat().forEach((x, i) => v.setFloat32(280 + 4 * i, x, le));
  }
  bytes.set([0x6e, 0x2b, 0x31, 0], 344);
  if (!noData && type !== "rgb" && type !== "rgba") {
    const set = { uint8: "setUint8", int8: "setInt8", int16: "setInt16", uint16: "setUint16", int32: "setInt32", float32: "setFloat32", float64: "setFloat64" }[type] as "setInt16";
    for (let i = 0; i < count; i++) v[set](352 + (i * bits) / 8, data?.[i] ?? 0, le);
  }
  return new Blob([gzip ? gzipSync(bytes) : bytes]);
}

/** Reads back a NIfTI this module wrote. */
function read(buffer: ArrayBuffer) {
  const v = new DataView(buffer);
  const dims = [v.getInt16(42, true), v.getInt16(44, true), v.getInt16(46, true)] as Dims;
  const affine = [0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => v.getFloat32(280 + 16 * r + 4 * c, true)));
  const data = new Int16Array(buffer, 352, dims[0] * dims[1] * dims[2]);
  const slope = v.getFloat32(112, true);
  const inter = v.getFloat32(116, true);
  return { dims, affine, data, slope, inter, value: (i: number) => data[i]! * slope + inter, sformCode: v.getInt16(254, true), text: new Uint8Array(buffer, 148, 80) };
}
const LIMITS: Limits = { voxels: PLANES_COMPUTER, axis: 2048 };
const open = (o: Options, limits = LIMITS, kind?: "ct" | "mr") => prepare(nii(o), limits, kind);
const fails = (o: Options | Blob, code: string) => expect(prepare(o instanceof Blob ? o : nii(o), LIMITS)).rejects.toThrow(new RegExp(`^${code}$`));
const ramp = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));
const world = (affine: number[][], i: number, j: number, k: number) => affine.map((r) => r[0]! * i + r[1]! * j + r[2]! * k + r[3]!);

afterEach(() => vi.unstubAllGlobals());

describe("prepare: what is read", () => {
  it("gives the same volume for gzip and plain, known by its first bytes", async () => {
    const data = ramp(512, (i) => i - 100);
    const plain = read((await open({ data })).planes);
    const packed = read((await open({ data, gzip: true })).planes);
    expect([...packed.data]).toEqual([...plain.data]);
    expect([...plain.data]).toEqual(data);
  });

  it("writes NIfTI-1 with an sform and no header text", async () => {
    const out = read((await open({ sform: [[2, 0, 0, 5], [0, 3, 0, 6], [0, 0, 4, 7]] })).planes);
    expect(out.sformCode).toBe(1);
    expect(out.affine).toEqual([[2, 0, 0, 5], [0, 3, 0, 6], [0, 0, 4, 7]]);
    expect(out.text.every((b) => b === 0)).toBe(true);
  });

  it("limits slices, not the other axes", async () => {
    await expect(open({ dims: [600, 8, 8] })).resolves.toBeTruthy();
    await fails({ dims: [4, 4, 1001] }, "ct_many_slices");
    await fails({ dims: [4, 4, 7] }, "ct_few_slices");
    await fails({ dims: [64, 64] }, "ct_few_slices");
  });

  it("refuses over 600 MB from the header alone", async () => {
    await fails({ dims: [2000, 2000, 200], noData: true }, "ct_too_large");
  });

  it("calls a broken file broken", async () => {
    await fails({ noData: true }, "ct_corrupt");
    await fails({ dims: [0, 8, 8] }, "ct_corrupt");
    await fails({ dims: [8, -8, 8] }, "ct_corrupt");
    await fails({ spacing: [1, NaN, 1] }, "ct_corrupt");
    await fails({ sform: [[1, 0, 0, 0], [1, 0, 0, 0], [0, 0, 1, 0]] }, "ct_corrupt");
    await fails({ bigEndian: true }, "ct_corrupt");
    await fails(new Blob([ramp(4000, (i) => (i * 7919) % 251).join(",")]), "ct_corrupt");
    await fails(new Blob([]), "ct_corrupt");
    await fails(new Blob([new Uint8Array([0x1f, 0x8b, 8, 0, 1, 2, 3])]), "ct_corrupt");
    await fails(new Blob([(await nii({ gzip: true }).arrayBuffer()).slice(0, 30)]), "ct_corrupt");
  });

  it("refuses colour", async () => {
    await fails({ type: "rgb" }, "ct_colour");
    await fails({ type: "rgba" }, "ct_colour");
  });

  it("keeps the values of every number type", async () => {
    const source: Record<string, number[]> = {
      uint8: ramp(512, (i) => i % 256),
      int8: ramp(512, (i) => (i % 256) - 128),
      uint16: ramp(512, (i) => i * 128),
      int32: ramp(512, (i) => i * 100000 - 5),
      float32: ramp(512, (i) => i / 4 - 20),
      float64: ramp(512, (i) => i * 0.001),
    };
    for (const [type, data] of Object.entries(source)) {
      const out = read((await open({ type: type as Type, data, slope: 2, inter: -10 })).planes);
      const real = data.map((x) => x * 2 - 10);
      const tolerance = (Math.max(...real) - Math.min(...real)) / 65535;
      real.forEach((x, i) => expect(Math.abs(out.value(i) - x), `${type} ${i}`).toBeLessThanOrEqual(tolerance));
    }
    const exact = read((await open({ data: ramp(512, (i) => i), slope: 0.5, inter: -1024 })).planes);
    expect([...exact.data]).toEqual(ramp(512, (i) => i));
    expect([exact.slope, exact.inter]).toEqual([0.5, -1024]);
  });

  it("puts NaN and infinity at the minimum", async () => {
    const out = read((await open({ type: "float32", data: ramp(512, (i) => (i === 0 ? NaN : i === 1 ? Infinity : i === 2 ? -Infinity : i)) })).planes);
    expect([out.value(0), out.value(1), out.value(2)].map(Math.round)).toEqual([3, 3, 3]);
  });

  it("takes the first frame of a 4D file and says so", async () => {
    const volume = await open({ dims: [8, 8, 8, 3], data: ramp(1536, (i) => (i < 512 ? 1 : 99)) });
    expect(volume.notices).toContain("first_frame");
    expect(new Set(read(volume.planes).data)).toEqual(new Set([1]));
    expect(volume.original).toEqual([8, 8, 8]);
  });

  it("says when the file has no orientation, and keeps its spacing", async () => {
    const volume = await open({ sform: null, spacing: [2, 3, 4] });
    expect(volume.notices).toContain("no_orientation");
    expect(read(volume.planes).affine).toEqual([[2, 0, 0, 0], [0, 3, 0, 0], [0, 0, 4, 0]]);
  });

  it("reads a qform like the same sform", async () => {
    // half a turn about z, slices running the other way (qfac -1)
    const volume = await open({ sform: null, qform: { b: 0, c: 0, d: 1, offset: [10, 20, 30], qfac: -1 }, spacing: [2, 3, 4] });
    expect(volume.notices).not.toContain("no_orientation");
    const want = [[-2, 0, 0, 10], [0, -3, 0, 20], [0, 0, -4, 30]];
    read(volume.planes).affine.forEach((row, r) => row.forEach((x, c) => expect(x).toBeCloseTo(want[r]![c]!, 5)));
  });

  it("guesses CT or MR from the values unless told", async () => {
    const air = ramp(512, (i) => (i < 200 ? -1000 : 40));
    expect((await open({ data: air })).kind).toBe("ct");
    expect((await open({ data: ramp(512, (i) => i) })).kind).toBe("mr");
    expect((await open({ data: air }, LIMITS, "mr")).kind).toBe("mr");
  });

  it("gives the 2nd to 98th percentile as the range", async () => {
    const volume = await open({ dims: [10, 10, 10], data: ramp(1000, (i) => i) }, LIMITS, "mr");
    expect(volume.range.level).toBeCloseTo(499.5, -1);
    expect(volume.range.width).toBeCloseTo(960, -1);
  });

  it("keeps a usable window for values far below 1", async () => {
    const data = ramp(512, (i) => (i / 511) * 0.003);
    const volume = await open({ type: "float32", data }, LIMITS, "mr");
    expect(volume.range.width).toBeGreaterThan(0.002);
    expect(volume.range.width).toBeLessThan(0.0031);
    expect((await open({ data: ramp(512, () => 7) }, LIMITS, "mr")).range.width).toBeGreaterThan(0);
  });

  it("reads metres and microns as millimetres", async () => {
    for (const [units, size] of [[1, 0.001], [3, 1000], [2, 1], [0, 1]] as const) {
      const sform = [[size, 0, 0, size * 4], [0, size, 0, 0], [0, 0, size, 0]];
      const out = read((await open({ units, sform, spacing: [size, size, size] })).planes);
      out.affine.flat().forEach((x, i) => expect(x, `units ${units}`).toBeCloseTo([1, 0, 0, 4, 0, 1, 0, 0, 0, 0, 1, 0][i]!, 4));
    }
    const fine = read((await open({ sform: [[0.005, 0, 0, 0], [0, 0.005, 0, 0], [0, 0, 0.005, 0]], spacing: [0.005, 0.005, 0.005] })).planes);
    expect(fine.affine[0]![0]).toBeCloseTo(0.005, 6);
  });

  it("treats a huge no-data value like NaN", async () => {
    const out = read((await open({ type: "float32", data: ramp(512, (i) => (i === 0 ? -3.4e38 : i)) })).planes);
    expect(out.value(0)).toBeCloseTo(1, 1);
    expect(out.value(511)).toBeCloseTo(511, 1);
  });

  it("counts 8-bit voxels as the int16 they become", async () => {
    await fails({ dims: [1000, 1000, 400], type: "uint8", noData: true }, "ct_too_large");
  });

  it("says ct_memory when the memory cannot be had", async () => {
    const file = nii({ dims: [64, 64, 64] });
    const Real = ArrayBuffer;
    vi.stubGlobal("ArrayBuffer", class extends Real {
      constructor(length: number) {
        if (length > 100_000) throw new RangeError("Array buffer allocation failed");
        super(length);
      }
    });
    await expect(prepare(file, LIMITS)).rejects.toThrow(/^ct_memory$/);
  });
});

describe("halve", () => {
  it("averages pairs, halves up, and moves the origin half a voxel", () => {
    const out = halve(Int16Array.from([0, 10, 20, 31]), [4, 1, 1], [[2, 0, 0, 100], [0, 1, 0, 0], [0, 0, 1, 0]], 0);
    expect([...out.data]).toEqual([5, 26]);
    expect(out.dims).toEqual([2, 1, 1]);
    expect(out.affine).toEqual([[4, 0, 0, 101], [0, 1, 0, 0], [0, 0, 1, 0]]);
  });

  it("averages an odd last slice with nothing", () => {
    const out = halve(Int16Array.from([2, 4, 9]), [1, 1, 3], IDENTITY, 2);
    expect([...out.data]).toEqual([3, 9]);
  });
});

/** World position of the middle of the voxels over 500. */
function middle(volume: Volume) {
  const { data, dims, affine } = read(volume.planes);
  const sum = [0, 0, 0];
  let n = 0;
  data.forEach((v, at) => {
    if (v <= 500) return;
    const i = at % dims[0];
    const j = Math.floor(at / dims[0]) % dims[1];
    const k = Math.floor(at / dims[0] / dims[1]);
    world(affine, i, j, k).forEach((x, a) => (sum[a]! += x));
    n++;
  });
  return sum.map((x) => x / n);
}
const marked = (dims: Dims) => ramp(dims[0] * dims[1] * dims[2], (at) => {
  const i = at % dims[0], j = Math.floor(at / dims[0]) % dims[1], k = Math.floor(at / dims[0] / dims[1]);
  return i >= 3 && i < 9 && j >= 2 && j < 7 && k >= 5 && k < 12 ? 1000 : 0;
});

describe("prepare: reduction", () => {
  const dims: Dims = [32, 32, 16];
  const sform = [[1, 0, 0, -16], [0, 1.5, 0, -24], [0, 0, 3, -24]];
  const scan = { dims, data: marked(dims), sform, spacing: [1, 1.5, 3] };

  it("halves the finest axis until it fits, and keeps the block in place", async () => {
    const whole = await open(scan, LIMITS, "mr");
    const small = await open(scan, { voxels: 5000, axis: 2048 }, "mr");
    expect(small.notices).toContain("reduced");
    expect(small.original).toEqual(dims);
    // x (1 mm) first, then y (1.5 mm before 2 mm)
    expect(small.shown).toEqual([16, 16, 16]);
    expect(read(small.planes).dims).toEqual([16, 16, 16]);
    middle(small).forEach((x, a) => expect(Math.abs(x - middle(whole)[a]!)).toBeLessThan(scan.spacing[a]!));
    expect(whole.notices).not.toContain("reduced");
  });

  it("halves an axis longer than the texture limit", async () => {
    const volume = await open({ dims: [64, 8, 8] }, { voxels: PLANES_COMPUTER, axis: 16 });
    expect(volume.shown).toEqual([16, 8, 8]);
    expect(volume.notices).toContain("reduced");
  });

  it("keeps the 3D copy under SMALL, and shares the bytes of the planes when they already fit", async () => {
    const small = await open({ data: ramp(512, (i) => i) }, LIMITS, "mr");
    expect(small.solid).toBe(small.planes);
    const big = await open({ dims: [520, 520, 64], spacing: [0.5, 0.5, 2], sform: [[0.5, 0, 0, 0], [0, 0.5, 0, 0], [0, 0, 2, 0]] }, LIMITS, "mr");
    const solid = read(big.solid);
    expect(solid.dims[0] * solid.dims[1] * solid.dims[2]).toBeLessThanOrEqual(SMALL);
    expect(read(big.planes).dims).toEqual([520, 520, 64]);
  });
});

describe("the scanner table", () => {
  const dims: Dims = [30, 40, 12];
  const at = (i: number, j: number, k: number) => i + dims[0] * (j + dims[1] * k);
  /** Air with a body block, an air pocket in it, and a slab under it, joined by a bridge if asked. */
  function scene(bridge = false) {
    const data = new Int16Array(dims[0] * dims[1] * dims[2]).fill(-1000);
    for (let k = 0; k < dims[2]; k++) {
      for (let j = 5; j < 25; j++) for (let i = 5; i < 25; i++) data[at(i, j, k)] = 40;
      for (let j = 12; j < 17; j++) for (let i = 12; i < 17; i++) data[at(i, j, k)] = -900;
      for (let j = 33; j < 36; j++) for (let i = 0; i < 30; i++) data[at(i, j, k)] = 100;
    }
    if (bridge) for (let j = 25; j < 33; j++) data[at(14, j, 6)] = 100;
    return data;
  }

  it("is removed, the body and its air staying as they were", () => {
    const data = scene();
    const out = bodyOnly(data, dims);
    for (let k = 0; k < dims[2]; k++) {
      for (let j = 5; j < 25; j++) for (let i = 5; i < 25; i++) expect(out[at(i, j, k)]).toBe(data[at(i, j, k)]);
      expect(out[at(15, 34, k)]).toBe(-1000);
    }
    expect(data[at(15, 34, 0)]).toBe(100); // the input is not touched
  });

  it("is removed when a thin bridge joins it to the body", () => {
    const out = bodyOnly(scene(true), dims);
    expect(out[at(15, 34, 6)]).toBe(-1000);
    expect(out[at(14, 31, 6)]).toBe(-1000);
    expect(out[at(10, 10, 6)]).toBe(40);
  });

  it("keeps both of two parts of like size, as two legs", () => {
    const data = new Int16Array(dims[0] * dims[1] * dims[2]).fill(-1000);
    for (let k = 0; k < dims[2]; k++)
      for (let j = 5; j < 25; j++) {
        for (let i = 2; i < 12; i++) data[at(i, j, k)] = 40;
        for (let i = 19; i < 28; i++) data[at(i, j, k)] = 40;
      }
    expect(bodyOnly(data, dims)).toEqual(data);
  });

  it("leaves a volume with nothing solid alone", () => {
    const air = new Int16Array(dims[0] * dims[1] * dims[2]).fill(-900);
    expect(bodyOnly(air, dims)).toEqual(air);
  });

  it("is removed from the 3D copy of a CT only, whatever the stored slope", async () => {
    for (const [slope, inter] of [[1, 0], [1, -1024]] as const) {
      const data = [...scene()].map((v) => (v - inter) / slope);
      const ct = await open({ dims, data, slope, inter }, LIMITS, "ct");
      expect(ct.solid).not.toBe(ct.planes);
      expect(read(ct.planes).value(at(15, 34, 0))).toBe(100);
      expect(read(ct.solid).value(at(15, 34, 0))).toBe(-1000);
      expect(read(ct.solid).value(at(10, 10, 0))).toBe(40);
      const mr = await open({ dims, data, slope, inter }, LIMITS, "mr");
      expect(mr.solid).toBe(mr.planes);
    }
  });
});
