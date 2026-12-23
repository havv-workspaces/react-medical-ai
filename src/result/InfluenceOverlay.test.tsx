import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { heatmap, influence, InfluenceOverlay } from "./InfluenceOverlay";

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

  it("is one amber colour, clear where the model looked at nothing and never hiding the image", () => {
    const rgba = heatmap(new Float32Array([0, 1]));
    expect(rgba[3]).toBe(0);
    expect([...rgba.slice(4)]).toEqual([251, 191, 36, 158]);
  });

  it("is drawn only inside the crop the model saw", () => {
    const html = renderToStaticMarkup(<InfluenceOverlay map={new Float32Array(49)} crop={{ x: 150, y: 0, side: 700 }} width={1000} height={700} />);
    for (const style of ["left:15%", "top:0%", "width:70%", "height:100%"]) expect(html).toContain(style);
  });
});
