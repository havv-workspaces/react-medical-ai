import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { makeT } from "../i18n";
import { BrainPanel, type Ai } from "./BrainPanel";

const t = makeT("vi");
const nothing = () => undefined;
const render = (ai: Ai, over: Partial<Parameters<typeof BrainPanel>[0]> = {}) =>
  renderToStaticMarkup(<BrainPanel t={t} lang="vi" ai={ai} supported sample={false} parts={[true, true, true, true, true]} onFind={nothing} onAsk={nothing} onCancel={nothing} onParts={nothing} {...over} />);

describe("the brain tumour panel", () => {
  it("asks whether the scans are stripped and aligned before running a visitor's files", () => {
    expect(render({ phase: "off" })).toContain(t("brain.find"));
    const asked = render({ phase: "ask" });
    expect(asked).toContain(t("brain.ask"));
    expect(asked).toContain(t("brain.yes"));
    expect(asked).toContain(t("brain.no"));
    expect(render({ phase: "refused" })).toContain(t("brain.refused"));
  });

  it("shows the three regions with volumes and the cautions, and says no disease is named", () => {
    const html = render({ phase: "done", ml: { swelling: 18.2, core: 43.7, enhancing: 31.6 } });
    for (const text of ["18,2 mL", "43,7 mL", "31,6 mL", t("brain.swelling"), t("brain.core"), t("brain.enhancing"), t("brain.caution"), t("brain.terms")]) expect(html).toContain(text);
    expect(html).not.toMatch(/Bình thường|Không có bệnh|Bạn bị/);
  });

  it("credits the sample case, and only the sample", () => {
    expect(render({ phase: "off" }, { sample: true })).toContain("CC BY-SA 4.0");
    expect(render({ phase: "off" })).not.toContain("CC BY-SA 4.0");
  });

  it("says when the browser cannot run it", () => {
    expect(render({ phase: "off" }, { supported: false })).toContain(t("lobes.unsupported"));
  });
});
