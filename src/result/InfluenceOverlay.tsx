// The model's influence map (7×7, 0..1) drawn over the part of the image the model saw, and nowhere else.
import { useEffect, useRef } from "react";
import type { CxrCrop } from "../cxr/types";

const SIZE = 224;
const MAX_ALPHA = 0.6;

/** Bilinear upscaling of a square map, sampled at pixel centres. */
export function upscale(map: Float32Array, from: number, to: number): Float32Array {
  const out = new Float32Array(to * to);
  const at = (i: number) => {
    const p = Math.min(from - 1, Math.max(0, ((i + 0.5) * from) / to - 0.5));
    const low = Math.floor(p);
    return { low, high: Math.min(from - 1, low + 1), t: p - low };
  };
  for (let y = 0; y < to; y++) {
    const v = at(y);
    for (let x = 0; x < to; x++) {
      const h = at(x);
      const top = map[v.low * from + h.low]! * (1 - h.t) + map[v.low * from + h.high]! * h.t;
      const bottom = map[v.high * from + h.low]! * (1 - h.t) + map[v.high * from + h.high]! * h.t;
      out[y * to + x] = top * (1 - v.t) + bottom * v.t;
    }
  }
  return out;
}

/** Yellow to red, clear where the value is 0. */
export function heatmap(values: Float32Array): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(values.length * 4);
  values.forEach((v, i) => rgba.set([255, 220 * (1 - v), 0, 255 * MAX_ALPHA * v], i * 4));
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
    canvas.current?.getContext("2d")?.putImageData(new ImageData(heatmap(upscale(map, Math.sqrt(map.length), SIZE)), SIZE, SIZE), 0, 0);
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
