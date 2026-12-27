import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { COLOURS, influence, InfluenceOverlay, outline } from "./InfluenceOverlay";

describe("influence overlay", () => {
  it("spreads the map smoothly: the peak is 1, far away is clear", () => {
    const map = new Float32Array(49);
    map[24] = 1; // centre of the 7x7 grid
    const out = influence(map, 7, 56);
    expect(out).toHaveLength(56 * 56);
    expect(Math.max(...out)).toBeCloseTo(1);
    for (const corner of [0, 55, 56 * 55, 56 * 56 - 1]) expect(out[corner]).toBe(0);
    expect(out.every((v) => v >= 0 && v <= 1)).toBe(true);
  });

  it("an empty map stays empty, not NaN", () => {
    expect([...influence(new Float32Array(4), 2, 8)].every((v) => v === 0)).toBe(true);
  });

  it("draws the edge of the region in its colour, and leaves the inside and the outside clear", () => {
    const n = 20;
    const values = new Float32Array(n * n);
    for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) values[y * n + x] = 1;
    const rgba = outline(values, n, [1, 2, 3]);
    const at = (x: number, y: number) => [...rgba.slice((y * n + x) * 4, (y * n + x) * 4 + 4)];
    expect(at(5, 10)).toEqual([1, 2, 3, 255]);
    expect(at(14, 14)).toEqual([1, 2, 3, 255]);
    expect(at(10, 10)[3]).toBe(0);
    expect(at(2, 10)[3]).toBe(0);
  });

  it("closes a region that runs off the picture", () => {
    const rgba = outline(new Float32Array(100).fill(1), 10, [1, 2, 3]);
    expect(rgba[3]).toBe(255);
    expect(rgba[(5 * 10 + 5) * 4 + 3]).toBe(0);
  });

  it("has a colour of its own for each of the 18 outputs", () => {
    expect(new Set(COLOURS.map((c) => c.join())).size).toBe(18);
  });

  it("is drawn only inside the crop the model saw", () => {
    const html = renderToStaticMarkup(<InfluenceOverlay id="nodule" colour={[1, 2, 3]} map={new Float32Array(49)} crop={{ x: 150, y: 0, side: 700 }} width={1000} height={700} />);
    for (const style of ["left:15%", "top:0%", "width:70%", "height:100%"]) expect(html).toContain(style);
  });
});

describe("the cut of an outline", () => {
  it("can be set higher for a map that is measured at another cut", () => {
    const field = new Float32Array(100).fill(0.6);
    expect(outline(field, 10, [1, 2, 3]).some((v) => v > 0)).toBe(true);
    expect(outline(field, 10, [1, 2, 3], 0.7).every((v) => v === 0)).toBe(true);
  });
});
