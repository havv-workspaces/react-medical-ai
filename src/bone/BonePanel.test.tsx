import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CxrResult } from "../cxr/types";
import { makeT } from "../i18n";
import { BonePanel } from "./BonePanel";

const t = makeT("vi");
const result = (score: number): CxrResult => ({
  scores: [{ id: "bone-fracture", score, above: score >= 0.5 }], maps: [new Float32Array(196)], crop: { x: 0, y: 0, side: 300 }, width: 300, height: 300,
  backend: "webgpu", model: { id: "bone-fracture", sha256: "ab".repeat(32) }, at: "2026-12-28T00:00:00.000Z",
});
const render = (r: CxrResult | null) => renderToStaticMarkup(<BonePanel t={t} lang="vi" result={r} />);

describe("the bone panel", () => {
  it("shows the limits before any film", () => {
    const html = render(null);
    for (const key of ["bone.limits", "bone.not_evaluated", "bone.caution", "bone.test"] as const) expect(html).toContain(t(key));
    expect(html).not.toContain(t("none_above"));
  });

  it("does not rule out disease below the threshold", () => {
    expect(render(result(0.3))).toContain(t("none_above"));
    expect(render(result(0.3))).not.toContain(t("bone.edge"));
  });

  it("says what the outline is not, above it", () => {
    const html = render(result(0.72));
    expect(html).toContain(t("bone.edge"));
    expect(html).not.toContain(t("none_above"));
    expect(html).toContain("SHA-256 abababababab");
  });
});
