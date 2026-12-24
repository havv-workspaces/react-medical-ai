// NIfTI bytes to checked, reduced volumes. Pure: it runs in the CT worker and in the tests.
// Errors are thrown as Error(<CtErrorCode>); nothing from the file is ever put in a message.
import { CT_ERROR_CODES, MAX_RAW, MAX_SLICES, MIN_SLICES, SMALL, type CtErrorCode, type CtNotice, type Dims, type Limits, type Volume } from "./types";

const fail = (code: CtErrorCode): never => {
  throw new Error(code);
};
/** Room before the voxels for the 348 byte header and its 4 byte extension flag. */
const DATA_AT = 352;
const COLOUR = new Set([128, 2304]);
const TYPES: Record<number, { bytes: number; view: (b: ArrayBuffer) => ArrayLike<number> }> = {
  2: { bytes: 1, view: (b) => new Uint8Array(b) },
  4: { bytes: 2, view: (b) => new Int16Array(b) },
  8: { bytes: 4, view: (b) => new Int32Array(b) },
  16: { bytes: 4, view: (b) => new Float32Array(b) },
  64: { bytes: 8, view: (b) => new Float64Array(b) },
  256: { bytes: 1, view: (b) => new Int8Array(b) },
  512: { bytes: 2, view: (b) => new Uint16Array(b) },
  768: { bytes: 4, view: (b) => new Uint32Array(b) },
};

/** Exact reads from the file, unpacked on the way if it starts with the gzip mark. */
async function byteSource(file: Blob) {
  const magic = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const stream = magic[0] === 0x1f && magic[1] === 0x8b ? file.stream().pipeThrough(new DecompressionStream("gzip")) : file.stream();
  const reader = stream.getReader();
  let rest: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  return {
    /** Fills `into`, or skips `into` bytes; a file that ends first is corrupt. */
    async read(into: Uint8Array<ArrayBuffer> | number): Promise<void> {
      const want = typeof into === "number" ? into : into.length;
      for (let done = 0; done < want; ) {
        if (rest.length === 0) {
          const next = await reader.read();
          if (next.done) fail("ct_corrupt");
          rest = next.value!;
        }
        const n = Math.min(rest.length, want - done);
        if (typeof into !== "number") into.set(rest.subarray(0, n), done);
        rest = rest.subarray(n);
        done += n;
      }
    },
    close: () => void reader.cancel().catch(() => undefined),
  };
}

interface Head {
  dims: Dims;
  frames: number;
  type: number;
  offset: number;
  slope: number;
  inter: number;
  affine: number[][];
  oriented: boolean;
}

function parseHeader(bytes: Uint8Array): Head {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  // little endian NIfTI-1 in one file, and nothing else
  if (v.getInt32(0, true) !== 348 || v.getUint32(344, true) !== 0x00312b6e) fail("ct_corrupt");
  const rank = v.getInt16(40, true);
  if (rank < 1 || rank > 7) fail("ct_corrupt");
  const dim = Array.from({ length: 7 }, (_, i) => (i < rank ? v.getInt16(42 + 2 * i, true) : 1));
  if (dim.some((n) => n < 1)) fail("ct_corrupt");
  const dims: Dims = [dim[0]!, dim[1]!, dim[2]!];
  const type = v.getInt16(70, true);
  if (COLOUR.has(type)) fail("ct_colour");
  const known = TYPES[type] ?? fail("ct_corrupt");
  if (dims[2] < MIN_SLICES) fail("ct_few_slices");
  if (dims[2] > MAX_SLICES) fail("ct_many_slices");
  // what is read, or what it becomes: every voxel ends as two bytes at least
  if (dims[0] * dims[1] * dims[2] * Math.max(2, known.bytes) > MAX_RAW) fail("ct_too_large");
  const offset = v.getFloat32(108, true);
  if (!Number.isInteger(offset) || offset < DATA_AT || offset > 16_000_000) fail("ct_corrupt");

  const spacing = [1, 2, 3].map((i) => Math.abs(v.getFloat32(76 + 4 * i, true)));
  if (spacing.some((s) => !Number.isFinite(s) || s === 0)) fail("ct_corrupt");
  const [dx, dy, dz] = spacing as Dims;
  const f = (at: number) => v.getFloat32(at, true);
  // the unit of every position in the header; unstated means millimetres
  const unit = v.getUint8(123) & 7;
  const mm = unit === 1 ? 1000 : unit === 3 ? 0.001 : 1;
  let affine: number[][];
  let oriented = true;
  if (v.getInt16(254, true) > 0) {
    affine = [0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => f(280 + 16 * r + 4 * c)));
  } else if (v.getInt16(252, true) > 0) {
    const [b, c, d] = [f(256), f(260), f(264)];
    const a = Math.sqrt(Math.max(0, 1 - (b * b + c * c + d * d)));
    const z = (f(76) < 0 ? -1 : 1) * dz;
    affine = [
      [(a * a + b * b - c * c - d * d) * dx, 2 * (b * c - a * d) * dy, 2 * (b * d + a * c) * z, f(268)],
      [2 * (b * c + a * d) * dx, (a * a + c * c - b * b - d * d) * dy, 2 * (c * d - a * b) * z, f(272)],
      [2 * (b * d - a * c) * dx, 2 * (c * d + a * b) * dy, (a * a + d * d - b * b - c * c) * z, f(276)],
    ];
  } else {
    oriented = false;
    affine = [[dx, 0, 0, 0], [0, dy, 0, 0], [0, 0, dz, 0]];
  }
  affine = affine.map((row) => row.map((x) => x * mm));
  const [[a, b, c], [d, e, g], [h, i, j]] = affine as [[number, number, number], [number, number, number], [number, number, number]];
  const det = a * (e * j - g * i) - b * (d * j - g * h) + c * (d * i - e * h);
  // flat or folded, measured against the voxel's own size, which may be far under a millimetre
  const size = Math.hypot(a, d, h) * Math.hypot(b, e, i) * Math.hypot(c, g, j);
  if (!affine.flat().every(Number.isFinite) || !(Math.abs(det) > 1e-6 * size)) fail("ct_corrupt");

  let slope = f(112);
  let inter = f(116);
  if (!Number.isFinite(slope) || slope === 0) [slope, inter] = [1, 0];
  if (!Number.isFinite(inter)) inter = 0;
  return { dims, frames: dim.slice(3).reduce((n, x) => n * x, 1), type, offset, slope, inter, affine, oriented };
}

/** int16 voxels with room before them for the header, so that writing the file needs no second copy. */
const voxels = (n: number): Int16Array<ArrayBuffer> => new Int16Array(new ArrayBuffer(DATA_AT + 2 * n), DATA_AT, n);

/** NaN, infinity, and the huge numbers some tools write for "no data". */
const usable = (x: number) => Math.abs(x) < 1e30;

/** Any other number type to int16 over its own range; unusable values become the minimum. */
function quantise(raw: ArrayLike<number>, slope: number, inter: number) {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < raw.length; i++) {
    const x = raw[i]! * slope + inter;
    if (!usable(x)) continue;
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  if (lo > hi) lo = hi = 0;
  const step = hi > lo ? (hi - lo) / 65535 : 1;
  const data = voxels(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const x = raw[i]! * slope + inter;
    data[i] = Math.round(((usable(x) ? x : lo) - lo) / step) - 32768;
  }
  return { data, slope: step, inter: lo + 32768 * step };
}

/** Means of pairs along one axis, halves rounded up; an odd last slice is kept as it is. */
export function halve(data: Int16Array, dims: Dims, affine: number[][], axis: 0 | 1 | 2) {
  const out: Dims = [...dims];
  out[axis] = Math.ceil(dims[axis] / 2);
  const small = voxels(out[0] * out[1] * out[2]);
  const stride = [1, dims[0], dims[0] * dims[1]][axis]!;
  let to = 0;
  for (let k = 0; k < out[2]; k++)
    for (let j = 0; j < out[1]; j++)
      for (let i = 0; i < out[0]; i++) {
        const at = [i, j, k];
        const first = at[axis]! * 2;
        at[axis] = first;
        const p = at[0]! + dims[0] * (at[1]! + dims[1] * at[2]!);
        small[to++] = first + 1 < dims[axis] ? (data[p]! + data[p + stride]! + 1) >> 1 : data[p]!;
      }
  const moved = affine.map((row) => {
    const r = [...row];
    r[3] = row[3]! + row[axis]! / 2;
    r[axis] = row[axis]! * 2;
    return r;
  });
  return { data: small, dims: out, affine: moved };
}

type Box = { data: Int16Array; dims: Dims; affine: number[][] };

/** Halves the finest axis until the volume fits, then any side longer than a texture may be. */
function fit(box: Box, max: number, axisMax: number): Box {
  let out = box;
  const spacing = (a: number) => Math.hypot(...out.affine.map((r) => r[a]!));
  while (out.dims[0] * out.dims[1] * out.dims[2] > max) {
    const finest = ([0, 1, 2] as const).filter((a) => out.dims[a] > 1).reduce((best, a) => (spacing(a) < spacing(best) ? a : best));
    out = halve(out.data, out.dims, out.affine, finest);
  }
  for (const a of [0, 1, 2] as const) while (out.dims[a] > axisMax) out = halve(out.data, out.dims, out.affine, a);
  return out;
}

/** One step of a 6-neighbour erosion or dilation. Outside the volume counts as "same as here". */
function morph(mask: Uint8Array, [nx, ny, nz]: Dims, grow: boolean): Uint8Array<ArrayBuffer> {
  const out = mask.slice();
  const want = grow ? 1 : 0;
  for (let k = 0, p = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++, p++) {
        if (mask[p] === want) continue;
        if (
          (i > 0 && mask[p - 1] === want) || (i < nx - 1 && mask[p + 1] === want) ||
          (j > 0 && mask[p - nx] === want) || (j < ny - 1 && mask[p + nx] === want) ||
          (k > 0 && mask[p - nx * ny] === want) || (k < nz - 1 && mask[p + nx * ny] === want)
        )
          out[p] = want;
      }
  return out;
}

/** A part this large beside the largest is kept; what is left of a table after opening is far smaller. */
const LIKE_SIZE = 0.3;

/** The largest 6-connected part of the mask, and any other of like size: two legs are both the body. */
function largest(mask: Uint8Array, [nx, ny, nz]: Dims): Uint8Array<ArrayBuffer> {
  const seen = new Uint8Array(mask.length);
  const queue = new Int32Array(mask.length);
  const parts: [number, number][] = [];
  let biggest = 0;
  let end = 0;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const first = end;
    seen[start] = 1;
    queue[end++] = start;
    for (let head = first; head < end; head++) {
      const p = queue[head]!;
      const i = p % nx;
      const j = ((p / nx) | 0) % ny;
      const k = (p / (nx * ny)) | 0;
      const take = (q: number) => {
        if (mask[q] && !seen[q]) {
          seen[q] = 1;
          queue[end++] = q;
        }
      };
      if (i > 0) take(p - 1);
      if (i < nx - 1) take(p + 1);
      if (j > 0) take(p - nx);
      if (j < ny - 1) take(p + nx);
      if (k > 0) take(p - nx * ny);
      if (k < nz - 1) take(p + nx * ny);
    }
    parts.push([first, end]);
    biggest = Math.max(biggest, end - first);
  }
  const out = new Uint8Array(mask.length);
  for (const [from, to] of parts) if (to - from >= biggest * LIKE_SIZE) for (let h = from; h < to; h++) out[queue[h]!] = 1;
  return out;
}

/** Adds to the mask, slice by slice, what cannot be reached from the edge of the slice. */
function fillSlices(mask: Uint8Array, [nx, ny, nz]: Dims): void {
  const outside = new Uint8Array(nx * ny);
  const stack = new Int32Array(nx * ny);
  for (let k = 0; k < nz; k++) {
    const slice = mask.subarray(k * nx * ny, (k + 1) * nx * ny);
    outside.fill(0);
    let n = 0;
    const take = (p: number) => {
      if (!slice[p] && !outside[p]) {
        outside[p] = 1;
        stack[n++] = p;
      }
    };
    for (let i = 0; i < nx; i++) (take(i), take(i + (ny - 1) * nx));
    for (let j = 0; j < ny; j++) (take(j * nx), take(j * nx + nx - 1));
    while (n > 0) {
      const p = stack[--n]!;
      const i = p % nx;
      if (i > 0) take(p - 1);
      if (i < nx - 1) take(p + 1);
      if (p >= nx) take(p - nx);
      if (p < nx * (ny - 1)) take(p + nx);
    }
    for (let p = 0; p < slice.length; p++) if (!outside[p]) slice[p] = 1;
  }
}

/** A CT without its table: what is outside the body becomes `fill`. `over` and `fill` are stored values. */
export function bodyOnly(data: Int16Array, dims: Dims, over = -500, fill = -1000): Int16Array {
  let mask = new Uint8Array(data.length);
  for (let p = 0; p < data.length; p++) mask[p] = data[p]! > over ? 1 : 0;
  // opened twice: the thin contacts with the table break before the largest part is taken
  for (const grow of [false, false, true, true]) mask = morph(mask, dims, grow);
  mask = largest(mask, dims);
  if (!mask.includes(1)) return data;
  for (let n = 0; n < 3; n++) mask = morph(mask, dims, true);
  fillSlices(mask, dims);
  const out = voxels(data.length);
  for (let p = 0; p < data.length; p++) out[p] = mask[p] ? data[p]! : fill;
  return out;
}

/** The volume as a NIfTI-1 file: an sform, millimetres, no text. */
function toFile({ data, dims, affine }: Box, slope: number, inter: number): ArrayBuffer {
  const buffer = data.byteOffset === DATA_AT ? (data.buffer as ArrayBuffer) : (voxelCopy(data).buffer as ArrayBuffer);
  const v = new DataView(buffer, 0, DATA_AT);
  v.setInt32(0, 348, true);
  [3, ...dims, 1, 1, 1, 1].forEach((n, i) => v.setInt16(40 + 2 * i, n, true));
  v.setInt16(70, 4, true);
  v.setInt16(72, 16, true);
  [1, ...[0, 1, 2].map((a) => Math.hypot(...affine.map((r) => r[a]!)))].forEach((n, i) => v.setFloat32(76 + 4 * i, n, true));
  v.setFloat32(108, DATA_AT, true);
  v.setFloat32(112, slope, true);
  v.setFloat32(116, inter, true);
  v.setUint8(123, 2);
  v.setInt16(254, 1, true);
  affine.flat().forEach((n, i) => v.setFloat32(280 + 4 * i, n, true));
  v.setUint32(344, 0x00312b6e, true);
  return buffer;
}
function voxelCopy(data: Int16Array): Int16Array {
  const copy = voxels(data.length);
  copy.set(data);
  return copy;
}

/** 1st, 2nd and 98th percentile of the values, from a count of every int16. */
function percentiles(data: Int16Array, slope: number, inter: number): [number, number, number] {
  const count = new Uint32Array(65536);
  for (let p = 0; p < data.length; p++) count[data[p]! + 32768]!++;
  const at = (share: number) => {
    let seen = 0;
    for (let bin = 0; bin < 65536; bin++) {
      seen += count[bin]!;
      if (seen > share * data.length) return (bin - 32768) * slope + inter;
    }
    return 32767 * slope + inter;
  };
  return [at(0.01), at(0.02), at(0.98)];
}

async function volumeFrom(file: Blob, limits: Limits, kind: "ct" | "mr" | undefined): Promise<Volume> {
  const source = await byteSource(file);
  let head: Head;
  let data: Int16Array<ArrayBuffer>;
  let { slope, inter } = { slope: 1, inter: 0 };
  try {
    const header = new Uint8Array(DATA_AT);
    await source.read(header);
    head = parseHeader(header);
    await source.read(head.offset - DATA_AT);
    const n = head.dims[0] * head.dims[1] * head.dims[2];
    const type = TYPES[head.type]!;
    // int16 as it is, straight into its final place; anything else is read and then converted
    const direct = head.type === 4 && head.slope > 0;
    if (direct) {
      data = voxels(n);
      await source.read(new Uint8Array(data.buffer, DATA_AT, 2 * n));
      ({ slope, inter } = head);
    } else {
      const raw = new ArrayBuffer(n * type.bytes);
      await source.read(new Uint8Array(raw));
      ({ data, slope, inter } = quantise(type.view(raw), head.slope, head.inter));
    }
  } finally {
    source.close();
  }

  const original = head.dims;
  const planes = fit({ data, dims: head.dims, affine: head.affine }, limits.voxels, limits.axis);
  const [p1, p2, p98] = percentiles(planes.data, slope, inter);
  const is = kind ?? (p1 < -300 ? "ct" : "mr");
  const notices: CtNotice[] = [];
  if (planes.data !== data) notices.push("reduced");
  if (head.frames > 1) notices.push("first_frame");
  if (!head.oriented) notices.push("no_orientation");

  const planesFile = toFile(planes, slope, inter);
  let solid = fit(planes, SMALL, limits.axis);
  if (is === "ct") {
    const stored = (hu: number) => Math.max(-32768, Math.min(32767, Math.round((hu - inter) / slope)));
    const body = bodyOnly(solid.data, solid.dims, stored(-500), stored(-1000));
    solid = { ...solid, data: body === planes.data ? voxelCopy(body) : body };
  }
  const solidFile = solid.data === planes.data ? planesFile : toFile(solid, slope, inter);
  return { planes: planesFile, solid: solidFile, kind: is, original, shown: planes.dims, notices, range: { level: (p2 + p98) / 2, width: p98 > p2 ? p98 - p2 : Math.abs(slope) } };
}

export async function prepare(file: Blob, limits: Limits, kind?: "ct" | "mr"): Promise<Volume> {
  try {
    return await volumeFrom(file, limits, kind);
  } catch (e) {
    if (e instanceof RangeError) throw new Error("ct_memory");
    const code = CT_ERROR_CODES.find((c) => e instanceof Error && e.message === c);
    throw new Error(code ?? "ct_corrupt");
  }
}
