import { describe, expect, it, vi } from "vitest";
import { PATCH, toModelGrid } from "./grid";
import { codeOf, segment } from "./run";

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
  });
});
