import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Header } from "../components/Header";
import { startControls } from "../ct/state";
import type { Volume } from "../ct/types";
import { makeT } from "../i18n";
import { MunBubble } from "../mun/Mun";
import { showing } from "./show";

const t = makeT("vi");
const volume = (level: number, width: number): Volume => ({ planes: new ArrayBuffer(0), solid: new ArrayBuffer(0), kind: "mr", original: [1, 1, 1], shown: [1, 1, 1], notices: [], range: { level, width } });

describe("another sequence", () => {
  it("is shown in its own range, with the view and the slices kept", () => {
    const before = { ...startControls(volume(2000, 4000), false), view: "axial" as const, win: { level: 1, width: 2 } };
    const after = showing(before, volume(200, 400));
    expect(after.win).toEqual({ level: 200, width: 400 });
    expect(after.home).toEqual({ level: 200, width: 400 });
    expect(after.view).toBe("axial");
    expect(after.slices).toBe(before.slices);
  });
});

describe("around the brain section", () => {
  it("is titled as brain MRI, not as chest films", () => {
    const html = renderToStaticMarkup(<Header t={t} lang="vi" mode="brain" theme="light" onLang={() => undefined} onTheme={() => undefined} />);
    expect(html).toContain(t("app.tagline_brain"));
    expect(html).not.toContain(t("app.tagline"));
  });

  it("does not have Mun offer the CT samples", () => {
    const view = { state: "wait", bubble: true, modelFailed: false } as Parameters<typeof MunBubble>[0]["view"];
    const html = renderToStaticMarkup(<MunBubble t={t} view={view} ct="brain" />);
    expect(html).toContain(t("mun.wait_brain"));
    expect(html).not.toContain(t("mun.wait_ct"));
  });
});
