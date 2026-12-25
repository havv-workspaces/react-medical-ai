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

describe("the lobes", () => {
  const shown = run({ type: "start", job: 1, step: "prepare" }, { type: "ready", job: 1, volume: volume(), narrow: false });
  const labels = { planes: new Uint8Array(1), full: [1, 1, 1] as [number, number, number], solid: new ArrayBuffer(1) };

  it("start off, with every part on", () => {
    expect(ready(shown).ai).toEqual({ phase: "off" });
    expect(ready(shown).parts).toEqual([true, true, true, true, true, true]);
  });

  it("choose the 3D look when found, and give it back when they go", () => {
    const done = ready(reducer(shown, { type: "ai", job: 1, ai: { phase: "done", labels } }));
    expect(done.controls.look).toBe("lobes");
    expect(ready(reducer(done, { type: "ai", job: 1, ai: { phase: "off" } })).controls.look).toBe("lung");
    // progress leaves a look the visitor chose alone
    const bone = reducer(shown, { type: "set", patch: { look: "bone" } });
    expect(ready(reducer(bone, { type: "ai", job: 1, ai: { phase: "busy", progress: { stage: "download", fraction: 0 } } })).controls.look).toBe("bone");
  });

  it("are dropped by a new scan, and news for the old one changes nothing", () => {
    const next = run({ type: "start", job: 1, step: "prepare" }, { type: "ready", job: 1, volume: volume(), narrow: false }, { type: "start", job: 2, step: "prepare" }, { type: "ready", job: 2, volume: volume(), narrow: false });
    expect(reducer(next, { type: "ai", job: 1, ai: { phase: "done", labels } })).toBe(next);
    expect(ready(next).ai).toEqual({ phase: "off" });
  });

  it("stay through a lost view, with the switches as they were", () => {
    const done = reducer(reducer(shown, { type: "ai", job: 1, ai: { phase: "done", labels } }), { type: "parts", parts: [false, true, true, true, true, true] });
    const back = ready(reducer(reducer(done, { type: "lost" }), { type: "redraw" }));
    expect(back.ai).toMatchObject({ phase: "done" });
    expect(back.parts[0]).toBe(false);
  });
});

describe("the viewer around a lobe run", () => {
  const volumeOf = (bytes: number): Volume => ({ ...volume(), planes: new ArrayBuffer(bytes) });
  const shown = (bytes: number) => run({ type: "start", job: 1, step: "prepare" }, { type: "ready", job: 1, volume: volumeOf(bytes), narrow: false });
  const running: CtAction = { type: "ai", job: 1, ai: { phase: "busy", progress: { stage: "run", fraction: 0.4 } } };
  const labels = { planes: new Uint8Array(1), full: [1, 1, 1] as [number, number, number], solid: new ArrayBuffer(1) };

  it("stays closed a moment after a run on a large scan, however the run ended", () => {
    for (const ai of [{ phase: "done", labels }, { phase: "off" }, { phase: "nolungs" }, { phase: "failed", code: "lobes_memory" }] as const) {
      const ended = ready(reducer(reducer(shown(100_000_000), running), { type: "ai", job: 1, ai }));
      expect(ended.settling).toBeGreaterThan(0);
      expect(ready(reducer(ended, { type: "settled", job: 1 })).settling).toBe(0);
    }
  });

  it("is drawn again at once for a small scan, or when the model never ran", () => {
    expect(ready(reducer(reducer(shown(1000), running), { type: "ai", job: 1, ai: { phase: "off" } })).settling).toBe(0);
    const downloading = reducer(shown(100_000_000), { type: "ai", job: 1, ai: { phase: "busy", progress: { stage: "download", fraction: 0.2 } } });
    expect(ready(reducer(downloading, { type: "ai", job: 1, ai: { phase: "off" } })).settling).toBe(0);
  });

  it("starts the wait again when a second run ends during it", () => {
    const off: CtAction = { type: "ai", job: 1, ai: { phase: "off" } };
    const once = ready(reducer(reducer(shown(100_000_000), running), off));
    const twice = ready(reducer(reducer(once, running), off));
    expect(twice.settling).not.toBe(once.settling);
  });

  it("takes the news of the search while the picture is lost", () => {
    const lost = reducer(reducer(shown(1000), { type: "ai", job: 1, ai: { phase: "busy", progress: { stage: "download", fraction: 0.2 } } }), { type: "lost" });
    const answered = reducer(lost, { type: "ai", job: 1, ai: { phase: "done", labels } });
    expect(answered.phase).toBe("lost");
    expect(ready(reducer(answered, { type: "redraw" })).ai).toMatchObject({ phase: "done" });
  });
});

describe("the airway tree", () => {
  const labels = { planes: new Uint8Array(1), full: [1, 1, 1] as [number, number, number], solid: new ArrayBuffer(1) };
  const result = { planes: new Uint8Array(1), full: [1, 1, 1] as [number, number, number], solid: new ArrayBuffer(1), thick: false };
  const found = () => run({ type: "start", job: 1, step: "prepare" }, { type: "ready", job: 1, volume: volume(), narrow: false }, { type: "ai", job: 1, ai: { phase: "done", labels } });
  const busy = (stage: "download" | "run"): CtAction => ({ type: "tree", job: 1, tree: { phase: "busy", progress: { stage, fraction: 0.1 } } });
  const done: CtAction = { type: "tree", job: 1, tree: { phase: "done", result, shown: true } };

  it("starts off, and off again for another scan", () => {
    expect(ready(found()).tree).toEqual({ phase: "off" });
    const next = reducer(reducer(reducer(found(), done), { type: "start", job: 2, step: "prepare" }), { type: "ready", job: 2, volume: volume(), narrow: false });
    expect(ready(next).tree).toEqual({ phase: "off" });
  });

  it("switches the five lobes off when it arrives, keeps the trachea, and shows the lobe look in 3D", () => {
    const at = ready(reducer(reducer(found(), { type: "set", patch: { look: "bone" } }), done));
    expect(at.parts).toEqual([false, false, false, false, false, true]);
    expect(at.controls.look).toBe("lobes");
  });

  it("does not switch the lobes off again when it is only hidden or shown", () => {
    const back = reducer(reducer(found(), done), { type: "parts", parts: [true, true, false, false, false, true] });
    const hidden = reducer(back, { type: "tree", job: 1, tree: { phase: "done", result, shown: false } });
    expect(ready(hidden).parts).toEqual([true, true, false, false, false, true]);
  });

  it("waits after every run, however small the scan, and not after a download", () => {
    for (const tree of [{ phase: "done", result, shown: true }, { phase: "off" }, { phase: "none" }, { phase: "failed", code: "airway_memory" }] as const) {
      const ended = ready(reducer(reducer(found(), busy("run")), { type: "tree", job: 1, tree }));
      expect(ended.settling).toBeGreaterThan(0);
    }
    expect(ready(reducer(reducer(found(), busy("download")), { type: "tree", job: 1, tree: { phase: "off" } })).settling).toBe(0);
  });

  it("goes when the lobes are searched again", () => {
    const again = reducer(reducer(found(), done), { type: "ai", job: 1, ai: { phase: "busy", progress: { stage: "download", fraction: 0 } } });
    expect(ready(again).tree).toEqual({ phase: "off" });
  });

  it("ignores news of an older job, and keeps news for a lost view", () => {
    const now = found();
    expect(reducer(now, { ...done, job: 0 } as CtAction)).toBe(now);
    const lost = reducer(reducer(now, busy("run")), { type: "lost" });
    expect(ready(reducer(reducer(lost, done), { type: "redraw" })).tree).toMatchObject({ phase: "done" });
  });

  it("gives the five lobes back when it cannot be drawn", () => {
    const failed = ready(reducer(reducer(found(), done), { type: "tree", job: 1, tree: { phase: "failed", code: "airway_failed" } }));
    expect(failed.parts).toEqual([true, true, true, true, true, true]);
  });
});

describe("another scan while a model holds the memory", () => {
  const busy: CtAction = { type: "tree", job: 1, tree: { phase: "busy", progress: { stage: "run", fraction: 0.1 } } };
  const lobes: CtAction = { type: "ai", job: 1, ai: { phase: "busy", progress: { stage: "run", fraction: 0.1 } } };
  const shown = () => run({ type: "start", job: 1, step: "prepare" }, { type: "ready", job: 1, volume: volume(), narrow: false });
  const next = (from: CtState) => ready(reducer(reducer(from, { type: "start", job: 2, step: "prepare" }), { type: "ready", job: 2, volume: volume(), narrow: false }));

  it("is drawn only after a moment", () => {
    expect(next(reducer(shown(), lobes)).settling).toBeGreaterThan(0);
    expect(next(reducer(shown(), busy)).settling).toBeGreaterThan(0);
  });

  it("is drawn at once when nothing was running", () => {
    expect(next(shown()).settling).toBe(0);
  });

  it("still waits when the choice was withdrawn first", () => {
    expect(next(reducer(reducer(shown(), busy), { type: "reset", job: 2 })).settling).toBeGreaterThan(0);
  });
});
