// What the screen shows. Every event names its job, so news from a superseded file changes nothing.
import type { CxrErrorCode, CxrProgress, CxrResult } from "./cxr/types";

/** `shown`: the findings whose region is drawn on the film, by model output index. */
export type State = { job: number; selected: number; shown: number[] } & (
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
  /** The region of the selected finding, or of any one. */
  | { type: "overlay"; on: boolean }
  | { type: "toggle"; index: number };

export const initialState: State = { job: 0, selected: 0, shown: [], phase: "idle" };

/** How many regions are drawn without being asked: more cannot be told apart. */
const DRAWN_AT_FIRST = 3;

const set = (shown: number[], index: number, on: boolean): number[] => (on ? (shown.includes(index) ? shown : [...shown, index]) : shown.filter((i) => i !== index));

export function reducer(state: State, action: Action): State {
  // drawn by itself only above the threshold: a region over a low score would read as "a lesion is here"
  if (action.type === "select") {
    const above = state.phase === "done" && !!state.result.scores[action.index]?.above;
    return { ...state, selected: action.index, shown: above ? set(state.shown, action.index, true) : state.shown };
  }
  if (action.type === "overlay") return { ...state, shown: set(state.shown, state.selected, action.on) };
  if (action.type === "toggle") return { ...state, shown: set(state.shown, action.index, !state.shown.includes(action.index)) };
  if (action.type === "start") return { job: action.job, selected: 0, shown: [], phase: "working", progress: { stage: "prepare" } };
  if (action.job !== state.job) return state;
  const base = { job: state.job, selected: state.selected, shown: state.shown };
  if (action.type === "progress") return { ...base, phase: "working", progress: action.progress };
  if (action.type === "opened") return { ...base, phase: "confirm", autoContrast: action.autoContrast };
  if (action.type === "failed") return { ...base, phase: "error", code: action.code };
  const { scores } = action.result;
  const highest = scores.reduce((best, s, i) => (s.score > scores[best]!.score ? i : best), 0);
  const shown = scores.flatMap((s, i) => (s.above ? [i] : [])).sort((a, b) => scores[b]!.score - scores[a]!.score).slice(0, DRAWN_AT_FIRST);
  return { ...base, selected: highest, shown, phase: "done", result: action.result };
}

/** Trying the same file again only helps when a download, not the image, was the problem. */
export const retryable = (code: CxrErrorCode): boolean => code === "model_unavailable" || code === "model_corrupt" || code === "decoder_unavailable";
