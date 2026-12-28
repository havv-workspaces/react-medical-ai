import { describe, expect, it } from "vitest";
import { checkKind } from "./kind";

describe("the kind of film", () => {
  it("only the section's own kind passes", () => {
    expect(() => checkKind("chest", Float32Array.of(3, 1, 0))).not.toThrow();
    expect(() => checkKind("bone", Float32Array.of(0, 2, 1))).not.toThrow();
    expect(() => checkKind("bone", Float32Array.of(3, 1, 0))).toThrow("wrong_kind");
    expect(() => checkKind("chest", Float32Array.of(0, 1, 3))).toThrow("wrong_kind");
  });

  it("does not take an answer it cannot read for a yes", () => {
    expect(() => checkKind("chest", Float32Array.of(3, 1))).toThrow("inference_failed");
    expect(() => checkKind("chest", Float32Array.of(3, NaN, 0))).toThrow("inference_failed");
  });
});
