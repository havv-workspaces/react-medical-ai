import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { makeT } from "../i18n";
import { TumourPanel, type TumourState } from "./TumourPanel";

const t = makeT("vi");
const render = (state: TumourState) => renderToStaticMarkup(<TumourPanel t={t} lang="vi" state={state} />);

describe("the tumour type panel", () => {
  it("shows the four scores, the named type, what the outline is and what the model cannot do", () => {
    const html = render({ phase: "done", scores: [0.02, 0.95, 0.02, 0.01] });
    for (const text of [t("tumour.glioma"), t("tumour.meningioma"), t("tumour.pituitary"), t("tumour.no_tumor"), "0,95", t("tumour.edge"), t("tumour.caution"), t("tumour.terms")]) expect(html).toContain(text);
    expect(html).toMatch(/data-top="meningioma"/);
    expect(html).not.toMatch(/Bình thường|Không có bệnh|Bạn bị/);
  });

  it("says nothing about an outline when none is drawn", () => {
    expect(render({ phase: "done", scores: [0.01, 0.01, 0.01, 0.97] })).not.toContain(t("tumour.edge"));
  });

  it("says why it did not run", () => {
    expect(render({ phase: "failed", code: "not_grayscale" })).toContain(t("tumour.colour"));
    expect(render({ phase: "failed", code: "model_unavailable" })).toContain(t("tumour.unavailable"));
    expect(render({ phase: "failed", code: "corrupt" })).toContain(t("tumour.unreadable"));
    expect(render({ phase: "busy" })).toContain(t("tumour.working"));
  });
});
