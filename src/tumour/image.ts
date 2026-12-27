// One T1 slice for the tumour type model, prepared as training did it (PIL: grey, padded to a square, never cropped,
// bilinear with its area support), and what the model answers: four logits and then a 14x14 map for each.
export const SIZE = 224;
export const GRID = 14;
/** In model output order. */
export const CLASSES = ["glioma", "meningioma", "pituitary", "no_tumor"] as const;
/** Of the map's peak: the outline's cut, measured on the BRISC test slices with `cubic` below. */
export const CUT = 0.7;

/** How far the channels of a pixel may differ, on average, before it is not a grey scan. */
const COLOUR = 8;

export function squareGray(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): { pixels: Uint8Array; side: number } {
  const side = Math.max(width, height);
  const pixels = new Uint8Array(side * side);
  const left = (side - width) >> 1;
  const top = (side - height) >> 1;
  let colour = 0;
  let low = 255;
  let high = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = rgba[i]!;
      const g = rgba[i + 1]!;
      const b = rgba[i + 2]!;
      colour += Math.max(r, g, b) - Math.min(r, g, b);
      // PIL's "L"
      const v = (r * 19595 + g * 38470 + b * 7471 + 0x8000) >> 16;
      low = Math.min(low, v);
      high = Math.max(high, v);
      pixels[(y + top) * side + x + left] = v;
    }
  if (colour / (width * height) > COLOUR) throw new Error("not_grayscale");
  if (high - low < 16) throw new Error("blank");
  return { pixels, side };
}

type Taps = { first: number; weights: number[] }[];

/** PIL's sampling: a kernel as wide as the step when scaling down, cut at the border and made to add up to one. */
function taps(from: number, to: number, support: number, kernel: (x: number) => number): Taps {
  const scale = from / to;
  const stretch = Math.max(scale, 1);
  return Array.from({ length: to }, (_, i) => {
    const centre = (i + 0.5) * scale;
    const first = Math.max(0, Math.floor(centre - support * stretch + 0.5));
    const end = Math.min(from, Math.floor(centre + support * stretch + 0.5));
    const weights = Array.from({ length: end - first }, (_, k) => kernel((first + k - centre + 0.5) / stretch));
    const total = weights.reduce((s, w) => s + w, 0);
    return { first, weights: weights.map((w) => w / total) };
  });
}

/** Across, then down, each pass stored in `Out`, which rounds as PIL does for 8-bit pictures. */
function resample<T extends Float32Array | Uint8ClampedArray>(src: ArrayLike<number>, from: number, to: number, t: Taps, Out: new (length: number) => T): T {
  const across = new Out(to * from);
  for (let y = 0; y < from; y++)
    for (let x = 0; x < to; x++) {
      const { first, weights } = t[x]!;
      let v = 0;
      for (let k = 0; k < weights.length; k++) v += weights[k]! * src[y * from + first + k]!;
      across[y * to + x] = v;
    }
  const out = new Out(to * to);
  for (let y = 0; y < to; y++) {
    const { first, weights } = t[y]!;
    for (let x = 0; x < to; x++) {
      let v = 0;
      for (let k = 0; k < weights.length; k++) v += weights[k]! * across[(first + k) * to + x]!;
      out[y * to + x] = v;
    }
  }
  return out;
}

const triangle = (x: number) => Math.max(0, 1 - Math.abs(x));
const keys = (x: number) => {
  const a = Math.abs(x);
  return a < 1 ? (1.5 * a - 2.5) * a * a + 1 : a < 2 ? ((-0.5 * a + 2.5) * a - 4) * a + 2 : 0;
};

export const resize = (pixels: Uint8Array, from: number, to: number): Uint8ClampedArray => resample(pixels, from, to, taps(from, to, 1, triangle), Uint8ClampedArray);
export const cubic = (map: Float32Array, from: number, to: number): Float32Array => resample(map, from, to, taps(from, to, 2, keys), Float32Array);

export function toInput(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): Float32Array {
  const { pixels, side } = squareGray(rgba, width, height);
  return Float32Array.from(resize(pixels, side, SIZE), (v) => (v / 255 - 0.449) / 0.226);
}

export function readOutput(output: Float32Array): { scores: number[]; maps: Float32Array[] } {
  const k = CLASSES.length;
  if (output.length !== k + k * GRID * GRID) throw new Error("inference_failed");
  const top = Math.max(...output.subarray(0, k));
  const exps = Array.from(output.subarray(0, k), (v) => Math.exp(v - top));
  const total = exps.reduce((s, v) => s + v, 0);
  return { scores: exps.map((v) => v / total), maps: CLASSES.map((_, i) => output.slice(k + i * GRID * GRID, k + (i + 1) * GRID * GRID)) };
}

/** The class an outline is drawn for: the highest, when it is a tumour and its score reaches the threshold. */
export function marked(scores: number[]): number | null {
  const top = scores.indexOf(Math.max(...scores));
  return CLASSES[top] !== "no_tumor" && scores[top]! >= 0.5 ? top : null;
}

/** The map as a picture with peak 1; all zero where it never rises above nothing. */
export function region(map: Float32Array, size: number): Float32Array {
  const big = cubic(map.map((v) => Math.max(0, v)), GRID, size);
  let top = 0;
  for (const v of big) top = Math.max(top, v);
  return top > 0 ? big.map((v) => Math.max(0, v / top)) : big.fill(0);
}
