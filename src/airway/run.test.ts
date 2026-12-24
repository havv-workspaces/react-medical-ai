import { describe, expect, it, vi } from "vitest";
import type { Dims } from "../ct/types";
import { rasView } from "../lobes/grid";
import { boxOf, gridOf } from "./grid";
import { codeOf, finish, segment } from "./run";

/** 1.5 x 1.5 x 2 mm, 64 x 64 x 40 voxels: air, with a 400 HU rod along z at x, y 30..33, z 5..34. */
function planes(rod = true): ArrayBuffer {
  const [nx, ny, nz]: Dims = [64, 64, 40];
  const buffer = new ArrayBuffer(352 + 2 * nx * ny * nz);
  const v = new DataView(buffer);
  [nx, ny, nz].forEach((n, i) => v.setInt16(42 + 2 * i, n, true));
  v.setFloat32(112, 1, true);
  [1.5, 0, 0, 0, 0, 1.5, 0, 0, 0, 0, 2, 0].forEach((n, i) => v.setFloat32(280 + 4 * i, n, true));
  const voxels = new Int16Array(buffer, 352);
  voxels.fill(-1000);
  if (rod) for (let k = 5; k < 35; k++) for (let j = 30; j < 34; j++) for (let i = 30; i < 34; i++) voxels[(k * ny + j) * nx + i] = 400;
  return buffer;
}
/** The lobe search's file: 3 mm, all of the scan lung. */
function lobes(): ArrayBuffer {
  const [nx, ny, nz] = [32, 32, 27];
  const buffer = new ArrayBuffer(352 + nx * ny * nz);
  const v = new DataView(buffer);
  [nx, ny, nz].forEach((n, i) => v.setInt16(42 + 2 * i, n, true));
  [3, 0, 0, 0, 0, 3, 0, 0, 0, 0, 3, 0].forEach((n, i) => v.setFloat32(280 + 4 * i, n, true));
  new Uint8Array(buffer, 352).fill(1);
  return buffer;
}
/** A model that calls airway whatever is brighter than the training mean. */
const bright = async (patch: Float32Array) => Float32Array.from(patch);

async function search(file: ArrayBuffer, infer = bright, on: (f: number) => void = () => undefined) {
  const view = rasView(file);
  const box = boxOf(lobes());
  const shape = gridOf(view, box);
  const mask = await segment(view, box, shape, infer, on);
  return finish(mask, shape, box, view, lobes());
}

describe("segment and finish", () => {
  it("runs the windows one after another, reports the share done and draws what the model saw", async () => {
    let running = 0;
    const infer = vi.fn(async (patch: Float32Array) => {
      expect(++running).toBe(1);
      expect(patch.length).toBe(48 * 96 * 96);
      await Promise.resolve();
      running--;
      return Float32Array.from(patch);
    });
    const seen: number[] = [];
    const result = (await search(planes(), infer, (f) => seen.push(f)))!;
    expect(infer.mock.calls.length).toBeGreaterThan(1);
    expect(seen.at(-1)).toBe(1);
    expect(seen).toHaveLength(infer.mock.calls.length);
    expect(result.full).toEqual([40, 64, 64]);
    expect(result.thick).toBe(false);
    // the rod, give or take its surface, and nothing far from it
    expect(result.planes[(20 * 64 + 31) * 64 + 31]).toBe(1);
    expect(result.planes[(20 * 64 + 10) * 64 + 10]).toBe(0);
    const drawn = result.planes.reduce((n, v) => n + v, 0);
    expect(drawn).toBeGreaterThan(300);
    expect(drawn).toBeLessThan(700);
    expect(new Uint8Array(result.solid, 352).includes(7)).toBe(true);
  });

  it("gives null when no piece is left", async () => {
    expect(await search(planes(false))).toBeNull();
  });

  it("fails on an answer that is not a number, rather than finding nothing", async () => {
    await expect(search(planes(), async (p) => new Float32Array(p.length).fill(Number.NaN))).rejects.toThrow("airway_failed");
  });
});

describe("codeOf", () => {
  it("keeps the codes the page knows and never passes a message on", () => {
    expect(codeOf(new Error("model_corrupt"))).toBe("model_corrupt");
    expect(codeOf(new Error("airway_too_big"))).toBe("airway_too_big");
    expect(codeOf(new Error("lobes_failed"))).toBe("airway_failed");
    expect(codeOf(new RangeError("Array buffer allocation failed"))).toBe("airway_memory");
    expect(codeOf(new Error("failed to call OrtRun(). ERROR_MESSAGE: WebGPU error scope failed. Out of memory"))).toBe("airway_memory");
    expect(codeOf(new Error("something /secret/path"))).toBe("airway_failed");
    expect(codeOf(new Error("ai_assets_missing"))).toBe("model_unavailable");
  });
});
