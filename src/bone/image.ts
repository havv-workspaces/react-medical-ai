// One bone film for the fracture model, prepared as training did it (PIL: grey, padded to a square, scaled to 256 and
// then to 224), and what the model answers: one logit, then a 14x14 map.
import type { CxrCrop, CxrScore } from "../cxr/types";
import { GRID, resize, SIZE, squareGray } from "../tumour/image";

export const MODEL_ID = "bone-fracture";
/** Finds nine fractures in ten on the validation films (python-medical-ai, training/bone/evaluate.py). */
export const THRESHOLD = 0.07585818002124355;

const STORED = 256;
const LONGEST = 4;

/** Padded to a square, scaled to 256 and then to 224: also how the kind model takes any film. */
export function filmInput(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): Float32Array {
  const { pixels, side } = squareGray(rgba, width, height);
  return Float32Array.from(resize(Uint8Array.from(resize(pixels, side, STORED)), STORED, SIZE), (v) => (v / 255 - 0.449) / 0.226);
}

export function prepareBone(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): { input: Float32Array; crop: CxrCrop } {
  const [short, long] = [Math.min(width, height), Math.max(width, height)];
  if (short < SIZE) throw new Error("too_small");
  if (long > LONGEST * short) throw new Error("bad_aspect");
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) throw new Error("transparent");
  return {
    input: filmInput(rgba, width, height),
    // the square in picture coordinates: it starts outside the picture where it was padded
    crop: { x: 0 - ((long - width) >> 1), y: 0 - ((long - height) >> 1), side: long },
  };
}

function checked(output: Float32Array): Float32Array {
  if (output.length !== 1 + GRID * GRID || !output.every(Number.isFinite)) throw new Error("inference_failed");
  return output;
}

/** 0.5 is the threshold, as on the chest page. Not a probability. */
export function scoreBone(output: Float32Array): CxrScore[] {
  const p = 1 / (1 + Math.exp(-checked(output)[0]!));
  const score = p < THRESHOLD ? p / (2 * THRESHOLD) : 1 - (1 - p) / (2 * (1 - THRESHOLD));
  return [{ id: MODEL_ID, score, above: score >= 0.5 }];
}

export const boneMap = (output: Float32Array): Float32Array => checked(output).slice(1);
