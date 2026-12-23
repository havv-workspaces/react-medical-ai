// What the screen shows. Every event names its job, so news from a superseded file changes nothing.
import type { CxrErrorCode, CxrProgress, CxrResult } from "./cxr/types";

export type State = { job: number; selected: number; overlay: boolean } & (
  | { phase: "idle" }
  | { phase: "working"; progress: CxrProgress }
  /** An opened DICOM film waits for the visitor to say what it is. */
  | { phase: "confirm"; autoContrast: boolean }
  | { phase: "done"; result: CxrResult }
  | { phase: "error"; code: CxrErrorCode }
);

export type Action =
  | { type: "start"; job: number }
  | { type: "progress"; job: number; progress: CxrProgress }
  | { type: "opened"; job: number; autoContrast: boolean }
  | { type: "done"; job: number; result: CxrResult }
  | { type: "failed"; job: number; code: CxrErrorCode }
  | { type: "select"; index: number }
  | { type: "overlay"; on: boolean };

export const initialState: State = { job: 0, selected: 0, overlay: false, phase: "idle" };

export function reducer(state: State, action: Action): State {
  // on by itself only above the threshold: a map over a low score would read as "a lesion is here"
  if (action.type === "select") return { ...state, selected: action.index, overlay: state.phase === "done" && !!state.result.scores[action.index]?.above };
  if (action.type === "overlay") return { ...state, overlay: action.on };
  if (action.type === "start") return { job: action.job, selected: 0, overlay: false, phase: "working", progress: { stage: "prepare" } };
  if (action.job !== state.job) return state;
  const base = { job: state.job, selected: state.selected, overlay: state.overlay };
  if (action.type === "progress") return { ...base, phase: "working", progress: action.progress };
  if (action.type === "opened") return { ...base, phase: "confirm", autoContrast: action.autoContrast };
  if (action.type === "failed") return { ...base, phase: "error", code: action.code };
  const { scores } = action.result;
  const highest = scores.reduce((best, s, i) => (s.score > scores[best]!.score ? i : best), 0);
  return { ...base, selected: highest, overlay: scores[highest]!.above, phase: "done", result: action.result };
}

/** Trying the same file again only helps when a download, not the image, was the problem. */
export const retryable = (code: CxrErrorCode): boolean => code === "model_unavailable" || code === "model_corrupt" || code === "decoder_unavailable";
