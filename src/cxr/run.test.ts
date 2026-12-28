import { SessionCache, type OrtLike, type SessionLike } from "@workspaces/shared/ml";
import { describe, expect, it } from "vitest";
import { analyseImage, type RunDeps, loadCodeOf } from "./run";

const file = new File([new Uint8Array([0x89, 0x50])], "x.png");

function deps(patch: Partial<RunDeps> = {}): RunDeps {
  return {
    decode: async () => ({ rgba: new Uint8Array(4), width: 1000, height: 700 }),
    prepare: () => ({ input: new Float32Array(224 * 224), crop: { x: 150, y: 0, side: 700 } }),
    infer: async () => new Float32Array(900),
    score: () => Array.from({ length: 18 }, (_, i) => ({ id: `f${i}`, score: 0.1, above: false })),
    map: (_, i) => new Float32Array(49).fill(i),
    model: () => ({ id: "cxr-densenet121", sha256: "ab".repeat(32) }),
    backend: "wasm",
    now: () => new Date("2026-12-22T01:02:03.000Z"),
    ...patch,
  };
}

/** The real session cache over a fake runtime: only the download fails. */
function sessionDeps(load: () => Promise<ArrayBuffer>): RunDeps {
  const session: SessionLike = {
    inputNames: ["input"],
    outputNames: ["output"],
    run: async () => ({ output: { data: new Float32Array(900), dims: [1, 900] } }),
    release: async () => undefined,
  };
  const ort: OrtLike = {
    env: { wasm: { wasmPaths: "", numThreads: 0 } },
    Tensor: class {} as unknown as OrtLike["Tensor"],
    InferenceSession: { create: async () => session },
  };
  const cache = new SessionCache(ort, { bundle: "wasm", providers: ["wasm"], mode: "cpu", threads: 1 }, load);
  return deps({ infer: (input) => cache.run("cxr-densenet121", input, [1, 1, 224, 224]).then((t) => t.data) });
}

describe("analyseImage", () => {
  it("result_has_18_scores_and_18_maps", async () => {
    const stages: string[] = [];
    const got = await analyseImage(file, deps(), (p) => stages.push(p.stage));
    expect(got.scores).toHaveLength(18);
    expect(got.maps).toHaveLength(18);
    expect(got.maps[17]![0]).toBe(17);
    expect(got).toMatchObject({ width: 1000, height: 700, crop: { x: 150, y: 0, side: 700 }, backend: "wasm", model: { id: "cxr-densenet121" }, at: "2026-12-22T01:02:03.000Z" });
    expect(stages).toEqual(["prepare", "infer"]);
  });

  it("a picture of the wrong kind is never scored", async () => {
    let asked = 0;
    const wrong = deps({ kind: async () => Promise.reject(new Error("wrong_kind")), infer: async () => (asked++, new Float32Array(900)) });
    await expect(analyseImage(file, wrong, () => undefined)).rejects.toThrow("wrong_kind");
    expect(asked).toBe(0);
  });

  it("unknown_error_becomes_inference_failed", async () => {
    const boom = deps({ infer: async () => Promise.reject(new Error("Kernel panic in /secret/path/op.cc")) });
    await expect(analyseImage(file, boom, () => undefined)).rejects.toThrow(/^inference_failed$/);
    await expect(analyseImage(file, deps({ infer: async () => Promise.reject("a string") }), () => undefined)).rejects.toThrow(/^inference_failed$/);
  });

  it("keeps the codes of the wasm package and the model loader", async () => {
    const refused = deps({
      prepare: () => {
        throw new Error("blank");
      },
    });
    await expect(analyseImage(file, refused, () => undefined)).rejects.toThrow(/^blank$/);
    const internal = deps({
      score: () => {
        throw new Error("bad_output");
      },
    });
    await expect(analyseImage(file, internal, () => undefined)).rejects.toThrow(/^inference_failed$/);
  });

  it("retries_after_failed_download", async () => {
    let calls = 0;
    const d = sessionDeps(async () => {
      if (++calls === 1) throw new Error("model_unavailable");
      return new ArrayBuffer(8);
    });
    await expect(analyseImage(file, d, () => undefined)).rejects.toThrow(/^model_unavailable$/);
    await expect(analyseImage(file, d, () => undefined)).resolves.toMatchObject({ backend: "wasm" });
    expect(calls).toBe(2);
  });
});

describe("loadCodeOf", () => {
  it("a failure while loading is a download problem, so the page offers a retry", () => {
    expect(loadCodeOf(new TypeError("Failed to fetch dynamically imported module"))).toBe("model_unavailable");
    expect(loadCodeOf(new Error("ai_assets_missing"))).toBe("model_unavailable");
    expect(loadCodeOf(new Error("model_corrupt"))).toBe("model_corrupt");
  });
});
