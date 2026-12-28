// Is this the kind of film the section scores? A small model answers before the section's own model runs.

export const KIND_MODEL = "film-kind";
/** In model output order (python-medical-ai, training/gate/train.py). */
const KINDS = ["chest", "bone", "other"] as const;
export type FilmKind = "chest" | "bone";

export function checkKind(want: FilmKind, output: Float32Array): void {
  if (output.length !== KINDS.length || !output.every(Number.isFinite)) throw new Error("inference_failed");
  if (KINDS[output.indexOf(Math.max(...output))] !== want) throw new Error("wrong_kind");
}
