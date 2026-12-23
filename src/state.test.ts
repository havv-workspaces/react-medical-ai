import { describe, expect, it } from "vitest";
import type { CxrResult } from "./cxr/types";
import { initialState, reducer, retryable, type Action, type State } from "./state";

const result = { scores: [{ id: "a", score: 0.1, above: false }, { id: "b", score: 0.9, above: true }, { id: "c", score: 0.3, above: false }] } as unknown as CxrResult;
const run = (...actions: Action[]): State => actions.reduce(reducer, initialState);

describe("screen state", () => {
  it("goes from a chosen file to a result, with the highest score selected and the overlay on", () => {
    const state = run({ type: "start", job: 1 }, { type: "progress", job: 1, progress: { stage: "infer" } }, { type: "done", job: 1, result });
    expect(state).toMatchObject({ phase: "done", selected: 1, overlay: true });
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

  it("a new file drops the old result and turns the overlay off again", () => {
    const state = run({ type: "start", job: 1 }, { type: "done", job: 1, result }, { type: "overlay", on: true }, { type: "start", job: 2 });
    expect(state).toMatchObject({ phase: "working", overlay: false });
    expect(state).not.toHaveProperty("result");
  });

  it("choosing a finding turns the overlay on above the threshold and off below it", () => {
    const done = run({ type: "start", job: 1 }, { type: "done", job: 1, result });
    const low = reducer(done, { type: "select", index: 2 });
    expect(low).toMatchObject({ selected: 2, overlay: false });
    // the reader may still ask for it
    expect(reducer(low, { type: "overlay", on: true })).toMatchObject({ selected: 2, overlay: true });
    expect(reducer(low, { type: "select", index: 1 })).toMatchObject({ selected: 1, overlay: true });
  });

  it("leaves the overlay off when even the highest score is below the threshold", () => {
    const quiet = { scores: [{ id: "a", score: 0.1, above: false }, { id: "b", score: 0.49, above: false }] } as unknown as CxrResult;
    expect(run({ type: "start", job: 1 }, { type: "done", job: 1, result: quiet })).toMatchObject({ selected: 1, overlay: false });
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
