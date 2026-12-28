// The edge of where a finding's influence map (7×7, 0..1) is strong, over the part of the image the model saw and
// nowhere else. One colour per finding, so that several can be told apart.
import { useEffect, useRef } from "react";
import type { CxrCrop } from "../cxr/types";

const SIZE = 448;
/** Of the cleared and rescaled map: inside this is the region whose edge is drawn. */
const EDGE = 0.55;
/** How thick the line is, in canvas pixels. */
const LINE = 3;

const FLOOR = 0.12;

/** Cubic B-spline weight. */
const spline = (u: number): number => {
  const a = Math.abs(u);
  return a < 1 ? (4 - 6 * a * a + 3 * a * a * a) / 6 : a < 2 ? (2 - a) ** 3 / 6 : 0;
};

/** The square map as a smooth picture: peak 1, faint areas cleared. */
export function influence(map: Float32Array, from: number, to: number): Float32Array {
  const taps = Array.from({ length: to }, (_, i) => {
    const p = ((i + 0.5) * from) / to - 0.5;
    const f = Math.floor(p);
    return [-1, 0, 1, 2].map((d) => [Math.max(0, Math.min(from - 1, f + d)), spline(p - f - d)] as const);
  });
  const out = new Float32Array(to * to);
  let top = 0;
  for (let y = 0; y < to; y++) {
    for (let x = 0; x < to; x++) {
      let v = 0;
      for (const [row, wy] of taps[y]!) for (const [col, wx] of taps[x]!) v += wy * wx * map[row * from + col]!;
      out[y * to + x] = v;
      top = Math.max(top, v);
    }
  }
  if (top > 0) for (let i = 0; i < out.length; i++) out[i] = Math.max(0, (out[i]! / top - FLOOR) / (1 - FLOOR));
  return out;
}

export type Colour = readonly [number, number, number];

/** By model output index (approved in the colour demo). */
export const COLOURS: readonly Colour[] = [
  [230, 25, 75], [60, 180, 75], [255, 225, 25], [67, 99, 216], [245, 130, 49], [145, 30, 180],
  [66, 212, 244], [240, 50, 230], [191, 239, 69], [250, 190, 212], [70, 153, 144], [220, 190, 255],
  [154, 99, 36], [255, 250, 200], [128, 0, 0], [170, 255, 195], [128, 128, 0], [255, 216, 177],
];

/** The pixels of the region that lie within LINE of its outside; off the picture counts as outside. */
export function outline(values: Float32Array, size: number, [r, g, b]: Colour, edge = EDGE): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(size * size * 4);
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && values[y * size + x]! >= edge;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (!inside(x, y)) continue;
      for (let d = 1; d <= LINE; d++) {
        if (inside(x - d, y) && inside(x + d, y) && inside(x, y - d) && inside(x, y + d)) continue;
        rgba.set([r, g, b, 255], (y * size + x) * 4);
        break;
      }
    }
  return rgba;
}

interface Props {
  id: string;
  colour: Colour;
  map: Float32Array;
  crop: CxrCrop;
  width: number;
  height: number;
  /** How the map is enlarged (peak 1) and cut, where a model was measured another way. */
  region?: (map: Float32Array, size: number) => Float32Array;
  edge?: number;
}

const smooth = (map: Float32Array, size: number) => influence(map, Math.sqrt(map.length), size);

export function InfluenceOverlay({ id, colour, map, crop, width, height, region = smooth, edge = EDGE }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    canvas.current?.getContext("2d")?.putImageData(new ImageData(outline(region(map, SIZE), SIZE, colour, edge), SIZE, SIZE), 0, 0);
  }, [map, colour, region, edge]);
  const percent = (part: number, whole: number) => `${(part * 100) / whole}%`;
  return (
    <canvas
      ref={canvas}
      className="overlay"
      data-testid="overlay"
      data-id={id}
      aria-hidden="true"
      width={SIZE}
      height={SIZE}
      style={{ left: percent(crop.x, width), top: percent(crop.y, height), width: percent(crop.side, width), height: percent(crop.side, height) }}
    />
  );
}
