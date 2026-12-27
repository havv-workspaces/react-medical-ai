import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { makeT } from "../i18n";
import { Layers } from "./Layers";

const t = makeT("vi");
const scores = [
  { id: "pneumonia", score: 0.72, above: true },
  { id: "nodule", score: 0.2, above: false },
  { id: "effusion", score: 0.51, above: true },
  { id: "mass", score: 0.1, above: false },
];
const render = (shown: number[], over = scores, selected = 0) => renderToStaticMarkup(<Layers t={t} lang="vi" scores={over} shown={shown} selected={selected} onToggle={() => undefined} />);

describe("the coloured regions' switches", () => {
  it("offers every finding above the threshold and every one drawn, high to low, and says what a region is", () => {
    const html = render([0, 1]);
    const names = [...html.matchAll(/class="layers__name">([^<]+)</g)].map((m) => m[1]);
    expect(names).toEqual(["Viêm phổi", "Tràn dịch màng phổi", "Nốt phổi"]);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(2);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(1);
    expect(html).toContain(t("overlay_help"));
  });

  it("keeps the switch of the selected finding when its region is turned off", () => {
    expect(render([0], scores, 1)).toContain("Nốt phổi");
  });

  it("is not there when there is nothing to switch", () => {
    expect(render([], [{ id: "mass", score: 0.1, above: false }])).toBe("");
  });
});
