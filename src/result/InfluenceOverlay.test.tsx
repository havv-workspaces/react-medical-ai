import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { heatmap, InfluenceOverlay, upscale } from "./InfluenceOverlay";

describe("influence overlay", () => {
  it("upscales bilinearly: corners keep their value, the middle is in between", () => {
    const out = upscale(new Float32Array([0, 1, 0, 1]), 2, 8);
    expect(out).toHaveLength(64);
    expect(out[0]).toBe(0);
    expect(out[7]).toBe(1);
    expect(out[3]).toBeGreaterThan(0.2);
    expect(out[3]).toBeLessThan(out[4]!);
    expect(out[4]).toBeLessThan(0.8);
  });

  it("is clear where the model looked at nothing and never fully hides the image", () => {
    const rgba = heatmap(new Float32Array([0, 1]));
    expect(rgba[3]).toBe(0);
    expect(rgba[7]).toBeGreaterThan(100);
    expect(rgba[7]).toBeLessThan(200);
  });

  it("is drawn only inside the crop the model saw", () => {
    const html = renderToStaticMarkup(<InfluenceOverlay map={new Float32Array(49)} crop={{ x: 150, y: 0, side: 700 }} width={1000} height={700} />);
    for (const style of ["left:15%", "top:0%", "width:70%", "height:100%"]) expect(html).toContain(style);
  });
});
