import { describe, expect, it } from "vitest";
import { rasView } from "../lobes/grid";
import { checkNotices, checkScans, createBlend, PATCH, toInput, toLabels } from "./grid";

/** An int16 NIfTI as the viewer writes it, `dims` x, y, z, `mm` the spacing. */
function nii([nx, ny, nz]: number[], value: (x: number, y: number, z: number) => number, mm = 1): ArrayBuffer {
  const buffer = new ArrayBuffer(352 + 2 * nx! * ny! * nz!);
  const v = new DataView(buffer);
  v.setInt32(0, 348, true);
  [3, nx!, ny!, nz!].forEach((n, i) => v.setInt16(40 + 2 * i, n, true));
  v.setInt16(70, 4, true);
  v.setFloat32(108, 352, true);
  v.setFloat32(112, 1, true);
  v.setInt16(254, 1, true);
  [0, 1, 2].forEach((r) => v.setFloat32(280 + 16 * r + 4 * r, mm, true));
  const data = new Int16Array(buffer, 352);
  for (let z = 0, p = 0; z < nz!; z++) for (let y = 0; y < ny!; y++) for (let x = 0; x < nx!; x++, p++) data[p] = value(x, y, z);
  return buffer;
}
const four = (dims: number[], value: (x: number, y: number, z: number) => number, mm = 1) => [0, 1, 2, 3].map(() => rasView(nii(dims, value, mm)));

describe("the four sequences", () => {
  it("must share one grid of about 1 mm", () => {
    const good = four([4, 5, 6], () => 1);
    expect(() => checkScans(good)).not.toThrow();
    expect(() => checkScans([...good.slice(0, 3), rasView(nii([4, 5, 7], () => 1))])).toThrow("brain_grid");
    expect(() => checkScans(four([4, 5, 6], () => 1, 2))).toThrow("brain_spacing");
    expect(() => checkScans(four([300, 300, 200], () => 0))).toThrow("brain_too_big");
  });

  it("go to the model x first, each set to mean 0 and spread 1 over its voxels that are not 0", () => {
    const { data, shape } = toInput(four([2, 2, 2], (x) => (x ? 30 : 10)));
    expect(shape).toEqual(PATCH);
    const n = shape[0] * shape[1] * shape[2];
    expect(data.length).toBe(4 * n);
    // x = 0 then x = 1 are a whole plane of the padded grid apart
    expect(data[0]).toBeCloseTo(-1);
    expect(data[shape[1] * shape[2]]).toBeCloseTo(1);
    expect(data[2]).toBe(0);
    expect(data[3 * n]).toBeCloseTo(-1);
  });

  it("refuses a file that does not say which way it lies, and one holding several volumes", () => {
    expect(() => checkNotices([{ notices: [] }, { notices: ["incomplete"] }])).not.toThrow();
    expect(() => checkNotices([{ notices: [] }, { notices: ["no_orientation"] }])).toThrow("brain_orientation");
    expect(() => checkNotices([{ notices: ["first_frame"] }])).toThrow("brain_4d");
  });

  it("takes a background that reads back as almost 0, after the viewer's rounding, as 0", () => {
    // as the viewer stores float voxels: step 0.01, and 0 comes back as 0.004
    const views = [0, 1, 2, 3].map(() => ({ ...rasView(nii([4, 1, 1], (x) => x)), slope: 0.01, inter: 0.004 }));
    const { data, shape } = toInput(views);
    const at = (x: number) => data[x * shape[1] * shape[2]]!;
    expect(at(0)).toBe(0);
    expect(at(1) + at(2) + at(3)).toBeCloseTo(0);
  });

  it("refuses a sequence with nothing in it", () => {
    expect(() => toInput(four([2, 2, 2], () => 0))).toThrow("brain_empty");
  });
});

describe("the marked regions", () => {
  it("is inside where the blended logit is above 0, one bit per map", () => {
    const blend = createBlend(PATCH);
    const out = new Float32Array(3 * PATCH[0] * PATCH[1] * PATCH[2]).fill(-1);
    const n = out.length / 3;
    out[0] = 2; // core, voxel 0
    out[n] = 2; // whole, voxel 0
    out[n + 1] = 2; // whole, voxel 1
    blend.add(out, [0, 0, 0]);
    const bits = blend.bits();
    expect([bits[0], bits[1], bits[2]]).toEqual([3, 2, 0]);
  });

  it("go back to the planes as enhancing 1, swelling 3, core 5, with their volumes", () => {
    const view = rasView(nii([4, 1, 1], () => 1));
    const shape: [number, number, number] = [4, 1, 1];
    // x = 0 enhancing, 1 core, 2 swelling, 3 nothing
    const out = toLabels(Uint8Array.from([7, 3, 2, 0]), shape, view);
    expect([...out.labels.planes]).toEqual([1, 5, 3, 0]);
    expect(out.labels.full).toEqual([1, 1, 4]);
    expect(out.ml).toEqual({ enhancing: 0.001, core: 0.001, swelling: 0.001 });
    expect(out.slice).toBe(1);
  });

  it("name no slice when nothing is marked", () => {
    const view = rasView(nii([4, 1, 1], () => 1));
    expect(toLabels(new Uint8Array(4), [4, 1, 1], view).slice).toBeNull();
  });
});
