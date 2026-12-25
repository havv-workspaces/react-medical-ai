// What the CT page shows. Every piece of news names its job, so a superseded file changes nothing.
import type { AirwayError, AirwayProgress, AirwayResult } from "../airway/types";
import type { Labels } from "../lobes/grid";
import type { LobesError, LobesProgress } from "../lobes/types";
import type { Sample } from "./samples";
import type { CtErrorCode, SeriesChoice, Step, Volume } from "./types";
import { PARTS, WINDOWS, type Look, type Slices, type View, type Win } from "./view";

export interface Controls {
  view: View;
  /** "custom": the level or width slider was moved, or the values have no fixed scale (MRI). */
  preset: keyof typeof WINDOWS | "custom";
  win: Win;
  /** Where a double click on level or width goes back to: the preset last chosen. */
  home: Win;
  look: Look;
  turn: number;
  cut: number;
  /** Null until the scene has said how many there are. */
  slices: Slices | null;
}

/** Every volume starts with controls of its own: nothing chosen for one scan carries to the next. */
export function startControls(volume: Volume, narrow: boolean): Controls {
  const ct = volume.kind === "ct";
  const win = ct ? WINDOWS.lung : volume.range;
  return { view: narrow ? "axial" : "all", preset: ct ? "lung" : "custom", win, home: win, look: ct ? "lung" : "surface", turn: 0, cut: 0, slices: null };
}

/** The lobe search on the scan shown. */
export type Ai = { phase: "off" } | { phase: "busy"; progress: LobesProgress } | { phase: "done"; labels: Labels } | { phase: "nolungs" } | { phase: "failed"; code: LobesError };

/** The airway search, offered once the lobes are found. `shown`: the switch. */
export type Tree =
  | { phase: "off" }
  | { phase: "busy"; progress: AirwayProgress }
  | { phase: "done"; result: NonNullable<AirwayResult>; shown: boolean }
  | { phase: "none" }
  | { phase: "failed"; code: AirwayError };

type Shown = { volume: Volume; sample?: Sample | undefined; controls: Controls; ai: Ai; tree: Tree; parts: boolean[];
  /** Not 0: the viewer stays closed a moment. It grows with each run that ends so, which starts the wait again. */
  settling: number };

/**
 * A terminated worker's memory, the graphics process's included, comes back only after a moment (measured: about two
 * seconds). Drawing a large scan again before that loses the 3D context; small scans have the room to spare.
 */
const LARGE_PLANES = 64_000_000;
/** `owed`: a model's worker was ended for another scan, which must not be drawn before its memory is back. */
export type CtState = { job: number; owed?: true } & (
  | { phase: "idle" }
  | { phase: "loading"; step: Step }
  | { phase: "choose"; series: SeriesChoice[] }
  | ({ phase: "ready" } & Shown)
  /** The browser took the drawing away; the volume is kept for drawing it again. */
  | ({ phase: "lost" } & Shown)
  | { phase: "error"; code: CtErrorCode }
);

export type CtAction =
  | { type: "start"; job: number; step: Step["step"] }
  | { type: "step"; job: number; step: Step }
  | { type: "choose"; job: number; series: SeriesChoice[] }
  | { type: "ready"; job: number; volume: Volume; sample?: Sample | undefined; narrow: boolean }
  | { type: "failed"; job: number; code: CtErrorCode }
  | { type: "reset"; job: number }
  | { type: "set"; patch: Partial<Controls> }
  | { type: "ai"; job: number; ai: Ai }
  | { type: "tree"; job: number; tree: Tree }
  | { type: "parts"; parts: boolean[] }
  | { type: "settled"; job: number }
  | { type: "lost" }
  | { type: "redraw" };

export const initialCt: CtState = { job: 0, phase: "idle" };

const holdsMemory = (s: CtState): boolean =>
  !!s.owed ||
  ((s.phase === "ready" || s.phase === "lost") &&
    (s.settling > 0 || (s.ai.phase === "busy" && s.ai.progress.stage === "run") || (s.tree.phase === "busy" && s.tree.progress.stage === "run")));

const owedBy = (s: CtState): { owed?: true } => (holdsMemory(s) ? { owed: true } : {});

export function reducer(state: CtState, action: CtAction): CtState {
  switch (action.type) {
    case "start":
      return { job: action.job, ...owedBy(state), phase: "loading", step: { step: action.step } };
    case "reset":
      return { job: action.job, ...owedBy(state), phase: "idle" };
    case "set":
      return state.phase === "ready" ? { ...state, controls: { ...state.controls, ...action.patch } } : state;
    case "parts":
      return state.phase === "ready" ? { ...state, parts: action.parts } : state;
    case "lost":
      return state.phase === "ready" ? { ...state, phase: "lost" } : state;
    case "redraw":
      return state.phase === "lost" ? { ...state, phase: "ready", controls: { ...state.controls, slices: null } } : state;
  }
  if (action.job !== state.job) return state;
  if (action.type === "settled") return state.phase === "ready" || state.phase === "lost" ? { ...state, settling: 0 } : state;
  if (action.type === "ai") {
    // a lost picture keeps the search going: its answer must not be dropped
    if (state.phase !== "ready" && state.phase !== "lost") return state;
    const { look } = state.controls;
    const ran = state.ai.phase === "busy" && state.ai.progress.stage === "run";
    const settling = ran && action.ai.phase !== "busy" && state.volume.planes.byteLength > LARGE_PLANES ? state.settling + 1 : state.settling;
    // found: the lobes are what was asked for; gone: a look that needs them cannot stay
    const next: Look = action.ai.phase === "done" ? "lobes" : look === "lobes" ? "lung" : look;
    // the tree was drawn inside the lobes it was found with
    const tree: Tree = action.ai.phase === "busy" ? { phase: "off" } : state.tree;
    return { ...state, ai: action.ai, tree, settling, controls: { ...state.controls, look: next } };
  }
  if (action.type === "tree") {
    if (state.phase !== "ready" && state.phase !== "lost") return state;
    const ran = state.tree.phase === "busy" && state.tree.progress.stage === "run";
    // the card gets its memory back a moment after the worker is gone, whatever the size of the scan
    const settling = ran && action.tree.phase !== "busy" ? state.settling + 1 : state.settling;
    // it could not be drawn: the lobes it replaced come back
    if (action.tree.phase === "failed" && state.tree.phase === "done") return { ...state, tree: action.tree, settling, parts: state.parts.map((on, i) => i < 5 || on) };
    if (action.tree.phase !== "done" || state.tree.phase === "done") return { ...state, tree: action.tree, settling };
    // newly found: the five lobes would hide it
    const parts = state.parts.map((on, i) => (i < 5 ? false : on));
    return { ...state, tree: action.tree, settling, parts, controls: { ...state.controls, look: "lobes" } };
  }
  if (action.type === "step") return { job: state.job, ...owedBy(state), phase: "loading", step: action.step };
  if (action.type === "choose") return { job: state.job, ...owedBy(state), phase: "choose", series: action.series };
  if (action.type === "failed") return { job: state.job, ...owedBy(state), phase: "error", code: action.code };
  return { job: state.job, phase: "ready", volume: action.volume, sample: action.sample, controls: startControls(action.volume, action.narrow), ai: { phase: "off" }, tree: { phase: "off" }, parts: PARTS.map(() => true), settling: state.owed ? 1 : 0 };
}

/** Trying again only helps when a download, not the scan, was the problem. */
export const retryable = (code: CtErrorCode): boolean => code === "ct_viewer_unavailable" || code === "ct_reader_unavailable" || code === "ct_sample_unavailable";
