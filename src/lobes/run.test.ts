import { describe, expect, it, vi } from "vitest";
import { PATCH, toModelGrid } from "./grid";
import { codeOf, createHandler, segment } from "./run";
import type { WorkerResponse } from "./types";

/** 3 mm cubes of 40 x 30 x 80 voxels (x, y, z): one window in y and x, two along z. */
function planes(): ArrayBuffer {
  const [nx, ny, nz] = [40, 30, 80];
  const buffer = new ArrayBuffer(352 + 2 * nx * ny * nz);
  const v = new DataView(buffer);
  [nx, ny, nz].forEach((n, i) => v.setInt16(42 + 2 * i, n, true));
  [3, 0, 0, 0, 0, 3, 0, 0, 0, 0, 3, 0].forEach((n, i) => v.setFloat32(280 + 4 * i, n, true));
  return buffer;
}
const N = PATCH[0] * PATCH[1] * PATCH[2];
/** Every voxel of every window is label 2. */
const answer = () => {
  const out = new Float32Array(7 * N);
  out.fill(1, 2 * N, 3 * N);
  return out;
};

describe("segment", () => {
  it("runs the windows one after another and reports the share done", async () => {
    let running = 0;
    const infer = vi.fn(async (patch: Float32Array) => {
      expect(++running).toBe(1);
      expect(patch.length).toBe(N);
      await Promise.resolve();
      running--;
      return answer();
    });
    const seen: number[] = [];
    const result = await segment(toModelGrid(planes()), infer, (f) => seen.push(f));
    expect(infer).toHaveBeenCalledTimes(2);
    expect(seen).toEqual([0.5, 1]);
    expect(result!.planes.length).toBe(40 * 30 * 80);
    expect(result!.planes.every((v) => v === 2)).toBe(true);
  });

  it("gives null when there is under 100 mL of lung", async () => {
    const nothing = async () => new Float32Array(7 * N);
    expect(await segment(toModelGrid(planes()), nothing, () => undefined)).toBeNull();
  });
});

describe("codeOf", () => {
  it("keeps the codes the page knows and never passes a message on", () => {
    expect(codeOf(new Error("model_corrupt"))).toBe("model_corrupt");
    expect(codeOf(new Error("lobes_too_big"))).toBe("lobes_too_big");
    expect(codeOf(new RangeError("Array buffer allocation failed"))).toBe("lobes_memory");
    expect(codeOf(new Error("failed to call OrtRun(). ERROR_MESSAGE: Out of memory"))).toBe("lobes_memory");
    expect(codeOf(new Error("something /secret/path"))).toBe("lobes_failed");
    expect(codeOf("text")).toBe("lobes_failed");
    expect(codeOf(new Error("Failed to allocate memory for requested buffer of size 1"))).toBe("lobes_memory");
    expect(codeOf(new Error("std::bad_alloc"))).toBe("lobes_memory");
    expect(codeOf(new Error("ai_assets_missing"))).toBe("model_unavailable");
  });
});

describe("createHandler", () => {
  const tick = () => new Promise((r) => setTimeout(r));
  function handler(load: () => Promise<void> = async () => undefined) {
    const sent: WorkerResponse[] = [];
    let grant!: () => void;
    const granted = new Promise<void>((r) => (grant = r));
    const run = vi.fn(async () => null);
    const withLock = (fn: () => Promise<void>, onWaiting: () => void) => (onWaiting(), granted.then(fn));
    const handle = createHandler({ post: (m) => sent.push(m), load, withLock, run });
    return { handle, sent, grant, run };
  }

  it("asks the page to free memory only once the graphics card is its own, and runs on go", async () => {
    const { handle, sent, grant, run } = handler();
    handle({ type: "load", planes: new ArrayBuffer(1) });
    await tick();
    // another tab holds the lock: after a moment the page is told, and keeps its viewer
    expect(sent).toEqual([]);
    await new Promise((r) => setTimeout(r, 600));
    expect(sent).toEqual([{ type: "progress", progress: { stage: "wait", fraction: 0 } }]);
    grant();
    await tick();
    expect(sent.slice(1)).toEqual([{ type: "loaded" }]);
    expect(run).not.toHaveBeenCalled();
    handle({ type: "go" });
    await tick();
    expect(sent.slice(2)).toEqual([{ type: "progress", progress: { stage: "run", fraction: 0 } }, { type: "done", labels: null }]);
  });

  it("says nothing of waiting when the card is free", async () => {
    const { handle, sent, grant } = handler();
    grant();
    handle({ type: "load", planes: new ArrayBuffer(1) });
    await new Promise((r) => setTimeout(r, 600));
    expect(sent).toEqual([{ type: "loaded" }]);
  });

  it("answers a failure with its code", async () => {
    const { handle, sent } = handler(async () => Promise.reject(new Error("lobes_too_big")));
    handle({ type: "load", planes: new ArrayBuffer(1) });
    await tick();
    expect(sent).toEqual([{ type: "error", code: "lobes_too_big" }]);
  });
});
