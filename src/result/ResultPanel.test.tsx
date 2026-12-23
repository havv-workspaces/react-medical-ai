import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CxrResult } from "../cxr/types";
import { makeT } from "../i18n";
import { ResultPanel, sortScores } from "./ResultPanel";

const ids = ["atelectasis", "consolidation", "infiltration", "pneumothorax", "edema", "emphysema", "fibrosis", "effusion", "pneumonia", "pleural-thickening", "cardiomegaly", "nodule", "mass", "hernia", "lung-lesion", "fracture", "lung-opacity", "enlarged-cardiomediastinum"];

function result(values: Record<string, number> = {}): CxrResult {
  return {
    scores: ids.map((id) => ({ id, score: values[id] ?? 0.1, above: (values[id] ?? 0.1) >= 0.5 })),
    maps: ids.map(() => new Float32Array(49)),
    crop: { x: 0, y: 0, side: 700 },
    width: 700,
    height: 700,
    backend: "wasm",
    model: { id: "cxr-densenet121", sha256: "226cd98910eb".padEnd(64, "0") },
    at: "2026-12-22T01:02:03.000Z",
  };
}

const render = (r: CxrResult | null, lang: "vi" | "en" = "vi") =>
  renderToStaticMarkup(<ResultPanel t={makeT(lang)} lang={lang} result={r} selected={0} onSelect={() => undefined} />);

describe("ResultPanel", () => {
  it("sorts scores high to low and keeps the model index of each", () => {
    const sorted = sortScores(result({ nodule: 0.3, hernia: 0.9 }).scores);
    expect(sorted.slice(0, 2).map((s) => [s.id, s.index])).toEqual([
      ["hernia", 13],
      ["nodule", 11],
    ]);
    expect(sorted).toHaveLength(18);
  });

  it("shows the first 6 rows and offers all 18", () => {
    const html = render(result());
    expect(html.match(/data-testid="score-row"/g)).toHaveLength(6);
    expect(html).toContain("Xem đủ 18 dấu hiệu");
    // the parity test reads the unrounded score of each finding
    expect(html).toContain('data-id="atelectasis" data-score="0.1"');
  });

  it("marks a row above the threshold with words, not colour alone", () => {
    const html = render(result({ cardiomegaly: 0.724 }));
    expect(html).toContain("Bóng tim to");
    expect(html).toContain("0,72");
    // once as the group's header, once for screen readers on the row itself
    expect(html.match(/cần xem lại/g)).toHaveLength(2);
    expect(html).toMatch(/<li class="grp">.*cần xem lại.*<span class="num">1<\/span>.*data-id="cardiomegaly".*<li class="grp"><span>Ngưỡng <span class="num">0,50<\/span>/);
    expect(html).toContain('style="left:72.4%"');
  });

  it("before any image: the findings with dashes, not counted as scores, and the model's limits", () => {
    const html = render(null);
    expect(html).not.toContain('data-testid="score-row"');
    expect(html).not.toContain("<button type=\"button\" class=\"score");
    expect(html.match(/>–</g)).toHaveLength(6);
    expect(html.indexOf("Xẹp phổi")).toBeLessThan(html.indexOf("Đông đặc phổi"));
    expect(html).toContain(makeT("vi")("not_evaluated"));
    expect(html).toContain(makeT("vi")("no_tb"));
    expect(html).not.toContain(makeT("vi")("none_above"));
  });

  it("none_above shows only when no score is above", () => {
    const none = makeT("vi")("none_above");
    expect(render(result())).toContain(none);
    expect(render(result({ mass: 0.5 }))).not.toContain(none);
    expect(render(result())).not.toContain('class="grp"');
  });

  it("the model card names the model, its hash, the backend and what was not checked", () => {
    const html = render(result(), "en");
    for (const text of ["cxr-densenet121", "226cd98910eb", "CPU (WebAssembly)", "Apache-2.0", "We have not evaluated this model independently.", "This model does not detect tuberculosis."]) {
      expect(html).toContain(text);
    }
  });
});
