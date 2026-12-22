import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { makeT } from "../i18n";
import { Disclaimer } from "./Disclaimer";
import { DropZone } from "./DropZone";
import { Header } from "./Header";

const t = makeT("vi");

describe("page parts", () => {
  it("the disclaimer is the fixed line", () => {
    expect(renderToStaticMarkup(<Disclaimer t={t} />)).toContain(t("disclaimer"));
  });

  it("the drop zone takes one image and says it stays on the device", () => {
    const html = renderToStaticMarkup(<DropZone t={t} compact={false} onFile={() => undefined} />);
    expect(html).toContain('accept="image/png,image/jpeg,image/webp"');
    expect(html).not.toContain("multiple");
    expect(html).toContain(t("local_only"));
  });

  it("the header names the app and offers both languages", () => {
    const html = renderToStaticMarkup(<Header t={t} lang="vi" theme="light" onLang={() => undefined} onTheme={() => undefined} />);
    expect(html).toContain("Medical AI");
    expect(html).toContain(">VI<");
    expect(html).toContain(">EN<");
  });
});
