import { describe, expect, it } from "vitest";
import { layoutFor, lookMap, rangeOf, toFraction, toSlice, WINDOWS, zoomStep, PARTS, partsMap, type Look } from "./view";

const ANY = { level: 185, width: 370 };
/** Alpha and colour of a value, read off a map the way a lookup table is. */
function at(look: Exclude<Look, "lobes">, value: number, range = ANY) {
  const m = lookMap(look, range);
  const index = ((value - m.min) / (m.max - m.min)) * 255;
  const i = Math.max(1, m.I.findIndex((x) => x >= Math.min(255, Math.max(0, index))));
  const t = Math.min(1, Math.max(0, (index - m.I[i - 1]!) / (m.I[i]! - m.I[i - 1]!)));
  const mix = (c: number[]) => c[i - 1]! + (c[i]! - c[i - 1]!) * t;
  return { r: mix(m.R), g: mix(m.G), b: mix(m.B), a: mix(m.A) };
}

describe("windows and slices", () => {
  it("turns a window into its range", () => {
    expect(rangeOf(WINDOWS.lung)).toEqual([-1350, 150]);
    expect(rangeOf(WINDOWS.soft)).toEqual([-160, 240]);
    expect(rangeOf(WINDOWS.bone)).toEqual([-500, 1300]);
  });

  it("maps every slice to the middle of its voxel and back", () => {
    for (const count of [1, 8, 133, 1000]) for (let n = 1; n <= count; n++) expect(toSlice(toFraction(n, count), count)).toBe(n);
    expect(toFraction(1, 4)).toBe(0.125);
    expect([toSlice(-1, 10), toSlice(0, 10), toSlice(1, 10), toSlice(2, 10)]).toEqual([1, 1, 10, 10]);
  });
});

describe("layoutFor", () => {
  it("gives three quarters to the planes and leaves the last for 3D", () => {
    expect(layoutFor("all")).toEqual([
      { sliceType: 0, position: [0, 0, 0.5, 0.5] },
      { sliceType: 1, position: [0.5, 0, 0.5, 0.5] },
      { sliceType: 2, position: [0, 0.5, 0.5, 0.5] },
    ]);
    expect(layoutFor("axial")).toEqual([{ sliceType: 0, position: [0, 0, 1, 1] }]);
    expect(layoutFor("coronal")).toEqual([{ sliceType: 1, position: [0, 0, 1, 1] }]);
    expect(layoutFor("sagittal")).toEqual([{ sliceType: 2, position: [0, 0, 1, 1] }]);
    expect(layoutFor("solid")).toEqual([]);
  });
});

describe("lookMap", () => {
  it("has rising indices from 0 to 255 and four channels of the same length", () => {
    for (const look of ["lung", "bone", "surface"] as const) {
      const m = lookMap(look, ANY);
      expect([m.I[0], m.I.at(-1)]).toEqual([0, 255]);
      m.I.forEach((x, k) => k && expect(x, `${look} ${k}`).toBeGreaterThan(m.I[k - 1]!));
      for (const c of [m.R, m.G, m.B, m.A]) expect(c).toHaveLength(m.I.length);
    }
  });

  it("shows lungs and vessels, not the air around or the chest wall", () => {
    expect(at("lung", -1000).a).toBe(0);
    expect(at("lung", -950).a).toBeCloseTo(0, 0);
    expect(at("lung", -550).a).toBeCloseTo(30, -1);
    expect(at("lung", -350).a).toBeCloseTo(70, -1);
    expect(at("lung", 40).a).toBe(0);
    expect(at("lung", -600).g).toBeCloseTo(215, -1);
  });

  it("shows bone only", () => {
    expect(at("bone", 100).a).toBe(0);
    expect(at("bone", 300).a).toBeCloseTo(40, -1);
    expect(at("bone", 1500).a).toBeCloseTo(160, -1);
  });

  it("fits the MRI surface to the values of the volume", () => {
    const approved = lookMap("surface", ANY);
    expect(approved.min).toBeCloseTo(40, 0);
    expect(approved.max).toBeCloseTo(703, 0);
    const tiny = lookMap("surface", { level: 0.0015, width: 0.003 });
    expect(tiny.max).toBeLessThan(0.006);
    expect(tiny.min).toBeGreaterThan(0);
    expect(at("surface", 40).a).toBeCloseTo(0, 0);
    expect(at("surface", 703).a).toBe(220);
  });
});

describe("the wheel over the 3D view", () => {
  const wheel = (deltaY: number, deltaMode = 0, ctrlKey = false) => ({ deltaY, deltaMode, ctrlKey });

  it("zooms in upwards and back out downwards, by a tenth or so a notch", () => {
    const closer = zoomStep(1, wheel(-100));
    expect(closer).toBeCloseTo(1.1, 2);
    expect(zoomStep(closer, wheel(100))).toBeCloseTo(1, 6);
  });

  it("counts lines and a pinch for what they are", () => {
    expect(zoomStep(1, wheel(-3, 1))).toBeCloseTo(1.1, 2);
    expect(zoomStep(1, wheel(-10, 0, true))).toBeCloseTo(1.1, 2);
    expect(zoomStep(1, wheel(-2))).toBeLessThan(1.01);
  });

  it("jumps no further than two notches at once, and stays between half and four times", () => {
    expect(zoomStep(1, wheel(-1, 2))).toBeCloseTo(1.21, 2);
    expect(zoomStep(1, wheel(-100, 0, true))).toBeCloseTo(1.21, 2);
    expect(zoomStep(4, wheel(-100))).toBe(4);
    expect(zoomStep(0.5, wheel(100))).toBe(0.5);
  });
});

describe("partsMap", () => {
  it("colours the six parts, leaves everything else clear, and hides what is off", () => {
    const map = partsMap([true, false, true, true, true, true], false);
    expect([map.R, map.G, map.B, map.A, map.I].map((c) => c.length)).toEqual([8, 8, 8, 8, 8]);
    expect(map.I).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(map.A).toEqual([0, 255, 0, 255, 255, 255, 255, 0]);
    expect([map.R[1], map.G[1], map.B[1]]).toEqual(PARTS[0]!.rgb);
    expect(PARTS.map((p) => p.id)).toEqual(["lul", "lll", "rul", "rml", "rll", "trachea"]);
  });

  it("draws the tree as label 7, in a colour no other part has, only while there is one to show", () => {
    const map = partsMap([false, false, false, false, false, true], true);
    expect(map.A).toEqual([0, 0, 0, 0, 0, 0, 255, 255]);
    expect([map.R[7], map.G[7], map.B[7]]).toEqual([217, 70, 239]);
    // what is off, and the background, carry the tree's colour: the 3D view blends a thin branch with its neighbours
    for (const i of [0, 1, 2, 3, 4, 5]) expect([map.R[i], map.G[i], map.B[i]]).toEqual([217, 70, 239]);
    expect([map.R[6], map.G[6], map.B[6]]).toEqual(PARTS[5]!.rgb);
  });
});
