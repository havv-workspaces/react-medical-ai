import { describe, expect, it } from "vitest";
import { SAMPLES } from "./samples";
import { initialCt, reducer, retryable, startControls, type CtAction, type CtState } from "./state";
import { CT_ERROR_CODES, type Volume } from "./types";
import { WINDOWS, type Slices } from "./view";

const volume = (kind: "ct" | "mr" = "ct", shown: [number, number, number] = [64, 64, 24]): Volume => ({ planes: new ArrayBuffer(0), solid: new ArrayBuffer(0), kind, original: shown, shown, notices: [], range: { level: 185, width: 370 } });
const slices = (n: number): Slices => ({ sagittal: { slice: 1, count: n }, coronal: { slice: 1, count: n }, axial: { slice: 1, count: n } });
const run = (...actions: Parameters<typeof reducer>[1][]) => actions.reduce(reducer, initialCt);
const ready = (s: CtState) => {
  if (s.phase !== "ready") throw new Error(s.phase);
  return s;
};

describe("startControls", () => {
  it("opens a CT in the lung window and look, a MRI in its own values and the surface", () => {
    expect(startControls(volume(), false)).toEqual({ view: "all", preset: "lung", win: WINDOWS.lung, home: WINDOWS.lung, look: "lung", turn: 0, cut: 0, slices: null });
    expect(startControls(volume("mr"), false)).toMatchObject({ preset: "custom", win: { level: 185, width: 370 }, look: "surface" });
    expect(startControls(volume(), true).view).toBe("axial");
  });
});

describe("reducer", () => {
  it("changes nothing on news of an older job", () => {
    const now = run({ type: "start", job: 2, step: "list" });
    const late_: CtAction[] = [
      { type: "step", job: 1, step: { step: "convert" } },
      { type: "ready", job: 1, volume: volume(), narrow: false },
      { type: "choose", job: 1, series: [] },
      { type: "failed", job: 1, code: "ct_corrupt" },
    ];
    for (const late of late_) expect(reducer(now, late)).toBe(now);
  });

  it("keeps the volume and its controls through a lost view", () => {
    const shown = run({ type: "start", job: 1, step: "prepare" }, { type: "ready", job: 1, volume: volume(), sample: SAMPLES[0]!, narrow: false }, { type: "set", patch: { turn: 90 } });
    const lost = reducer(shown, { type: "lost" });
    expect(lost.phase).toBe("lost");
    const back = ready(reducer(lost, { type: "redraw" }));
    expect(back.volume).toBe(ready(shown).volume);
    expect(back.controls.turn).toBe(90);
    expect(back.sample?.id).toBe("ct-s1100");
  });

  it("gives every volume controls of its own", () => {
    const mri = run({ type: "start", job: 1, step: "prepare" }, { type: "ready", job: 1, volume: volume("mr"), narrow: false }, { type: "set", patch: { look: "surface", slices: slices(160) } });
    const ct = ready(reducer(reducer(mri, { type: "start", job: 2, step: "prepare" }), { type: "ready", job: 2, volume: volume(), narrow: false }));
    expect(ct.controls.look).toBe("lung");
    expect(ct.controls.slices).toBeNull();
  });

  it("opens the next scan after a failed one", () => {
    const failed = run({ type: "start", job: 1, step: "unzip" }, { type: "failed", job: 1, code: "ct_corrupt" });
    expect(failed).toMatchObject({ phase: "error", code: "ct_corrupt" });
    expect(reducer(reducer(failed, { type: "start", job: 2, step: "prepare" }), { type: "ready", job: 2, volume: volume(), narrow: false }).phase).toBe("ready");
  });

  it("goes back to the start, and ignores controls with no picture", () => {
    expect(run({ type: "start", job: 1, step: "list" }, { type: "reset", job: 2 })).toMatchObject({ phase: "idle", job: 2 });
    expect(reducer(initialCt, { type: "set", patch: { turn: 5 } })).toBe(initialCt);
    expect(reducer(initialCt, { type: "lost" })).toBe(initialCt);
  });
});

describe("retryable", () => {
  it("only for what a download broke", () => {
    expect(CT_ERROR_CODES.filter(retryable)).toEqual(["ct_viewer_unavailable", "ct_reader_unavailable", "ct_sample_unavailable"]);
  });
});
