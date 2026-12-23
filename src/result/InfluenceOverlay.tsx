// The model's influence map (7×7, 0..1) drawn over the part of the image the model saw, and nowhere else.
import { useEffect, useRef } from "react";
import type { CxrCrop } from "../cxr/types";

const SIZE = 224;
const MAX_ALPHA = 0.62;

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

/** One amber colour (yellow to red would read as "red is disease"), clear where the value is 0. */
export function heatmap(values: Float32Array): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(values.length * 4);
  values.forEach((v, i) => rgba.set([251, 191, 36, 255 * MAX_ALPHA * v], i * 4));
  return rgba;
}

interface Props {
  map: Float32Array;
  crop: CxrCrop;
  width: number;
  height: number;
}

export function InfluenceOverlay({ map, crop, width, height }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    canvas.current?.getContext("2d")?.putImageData(new ImageData(heatmap(influence(map, Math.sqrt(map.length), SIZE)), SIZE, SIZE), 0, 0);
  }, [map]);
  const percent = (part: number, whole: number) => `${(part * 100) / whole}%`;
  return (
    <canvas
      ref={canvas}
      className="overlay"
      data-testid="overlay"
      aria-hidden="true"
      width={SIZE}
      height={SIZE}
      style={{ left: percent(crop.x, width), top: percent(crop.y, height), width: percent(crop.side, width), height: percent(crop.side, height) }}
    />
  );
}
