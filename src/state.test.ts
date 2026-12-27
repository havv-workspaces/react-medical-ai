import { describe, expect, it } from "vitest";
import type { CxrResult } from "./cxr/types";
import { initialState, reducer, retryable, type Action, type State } from "./state";

const result = { scores: [{ id: "a", score: 0.1, above: false }, { id: "b", score: 0.9, above: true }, { id: "c", score: 0.3, above: false }] } as unknown as CxrResult;
const run = (...actions: Action[]): State => actions.reduce(reducer, initialState);

describe("screen state", () => {
  it("goes from a chosen file to a result, with the highest score selected and the overlay on", () => {
    const state = run({ type: "start", job: 1 }, { type: "progress", job: 1, progress: { stage: "infer" } }, { type: "done", job: 1, result });
    expect(state).toMatchObject({ phase: "done", selected: 1, shown: [1] });
  });

  it("second drop wins: news of the first job changes nothing", () => {
    const second = run({ type: "start", job: 1 }, { type: "start", job: 2 });
    for (const late of [
      { type: "progress", job: 1, progress: { stage: "infer" } },
      { type: "done", job: 1, result },
      { type: "failed", job: 1, code: "corrupt" },
    ] satisfies Action[]) {
      expect(reducer(second, late)).toBe(second);
    }
  });

  it("a new file drops the old result and its regions", () => {
    const state = run({ type: "start", job: 1 }, { type: "done", job: 1, result }, { type: "overlay", on: true }, { type: "start", job: 2 });
    expect(state).toMatchObject({ phase: "working", shown: [] });
    expect(state).not.toHaveProperty("result");
  });

  const many = { scores: [0.51, 0.9, 0.2, 0.6, 0.55].map((score, i) => ({ id: `f${i}`, score, above: score >= 0.5 })) } as unknown as CxrResult;
  const scored = () => run({ type: "start", job: 1 }, { type: "done", job: 1, result: many });

  it("draws the three highest findings above the threshold at first", () => {
    expect(scored()).toMatchObject({ selected: 1, shown: [1, 3, 4] });
  });

  it("adds a chosen finding above the threshold, never one below it", () => {
    expect(reducer(scored(), { type: "select", index: 0 })).toMatchObject({ selected: 0, shown: [1, 3, 4, 0] });
    const low = reducer(scored(), { type: "select", index: 2 });
    expect(low).toMatchObject({ selected: 2, shown: [1, 3, 4] });
    // the reader may still ask for it
    expect(reducer(low, { type: "overlay", on: true })).toMatchObject({ shown: [1, 3, 4, 2] });
  });

  it("switches one region at a time", () => {
    const off = reducer(scored(), { type: "overlay", on: false });
    expect(off).toMatchObject({ selected: 1, shown: [3, 4] });
    expect(reducer(off, { type: "toggle", index: 3 })).toMatchObject({ selected: 1, shown: [4] });
    expect(reducer(off, { type: "toggle", index: 0 })).toMatchObject({ shown: [3, 4, 0] });
  });

  it("draws nothing when even the highest score is below the threshold", () => {
    const quiet = { scores: [{ id: "a", score: 0.1, above: false }, { id: "b", score: 0.49, above: false }] } as unknown as CxrResult;
    expect(run({ type: "start", job: 1 }, { type: "done", job: 1, result: quiet })).toMatchObject({ selected: 1, shown: [] });
  });

  it("asks before scoring an opened film, and only for the newest file", () => {
    const opening = run({ type: "start", job: 2 });
    expect(reducer(opening, { type: "opened", job: 1, autoContrast: true })).toBe(opening);
    const asking = reducer(opening, { type: "opened", job: 2, autoContrast: true });
    expect(asking).toMatchObject({ phase: "confirm", autoContrast: true });
    expect(reducer(asking, { type: "start", job: 3 })).toMatchObject({ phase: "working" });
  });

  it("keeps the code of a failure", () => {
    expect(run({ type: "start", job: 1 }, { type: "failed", job: 1, code: "not_grayscale" })).toMatchObject({ phase: "error", code: "not_grayscale" });
  });

  it("offers a retry only when the model, not the image, was the problem", () => {
    expect(retryable("model_unavailable")).toBe(true);
    expect(retryable("model_corrupt")).toBe(true);
    expect(retryable("decoder_unavailable")).toBe(true);
    expect(retryable("not_grayscale")).toBe(false);
    expect(retryable("dicom_lateral")).toBe(false);
  });
});
