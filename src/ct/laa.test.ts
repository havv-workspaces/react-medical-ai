import { describe, expect, it } from "vitest";
import { rasView } from "../lobes/grid";
import { measureLaa, tooThick } from "./laa";

/** An int16 NIfTI as the viewer writes it, `dims` x, y, z, `mm` the spacing. */
function nii([nx, ny, nz]: number[], mm: number[], value: (i: number) => number, inter = 0): ArrayBuffer {
  const buffer = new ArrayBuffer(352 + 2 * nx! * ny! * nz!);
  const v = new DataView(buffer);
  v.setInt32(0, 348, true);
  [3, nx!, ny!, nz!].forEach((n, i) => v.setInt16(40 + 2 * i, n, true));
  v.setInt16(70, 4, true);
  v.setFloat32(108, 352, true);
  v.setFloat32(112, 1, true);
  v.setFloat32(116, inter, true);
  v.setInt16(254, 1, true);
  [0, 1, 2].forEach((r) => v.setFloat32(280 + 16 * r + 4 * r, mm[r]!, true));
  new Int16Array(buffer, 352).forEach((_, i, all) => (all[i] = value(i)));
  return buffer;
}

describe("the low density share", () => {
  it("counts, per lobe and for all five, the voxels strictly under -950 HU", () => {
    // lobe 1: -1000, -950, -900, -960; lobe 2: -970, -800, -800, -800; then the trachea and the outside
    const hu = [-1000, -950, -900, -960, -970, -800, -800, -800, -1000, -1000];
    const labels = Uint8Array.from([1, 1, 1, 1, 2, 2, 2, 2, 6, 0]);
    const view = rasView(nii([10, 1, 1], [1, 1, 1], (i) => hu[i]! + 1024, -1024));
    expect(measureLaa(view, labels)).toEqual({ lobes: [50, 25, null, null, null], all: 37.5 });
  });

  it("is not measured on slices or pixels over 1.5 mm", () => {
    const of = (mm: number[]) => tooThick(rasView(nii([2, 2, 2], mm, () => 0)));
    expect(of([0.7, 0.7, 1.5])).toBe(false);
    expect(of([0.7, 0.7, 2])).toBe(true);
    expect(of([1.6, 1.6, 1])).toBe(true);
  });
});
