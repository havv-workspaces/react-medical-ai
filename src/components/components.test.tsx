import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { makeT } from "../i18n";
import { Disclaimer } from "./Disclaimer";
import { DropZone } from "./DropZone";
import { Header } from "./Header";

const t = makeT("vi");

describe("page parts", () => {
  it("the disclaimer is the fixed line with a decorative icon", () => {
    const html = renderToStaticMarkup(<Disclaimer t={t} />);
    expect(html).toContain(t("disclaimer"));
    // a landmark, so that jumping by landmarks does not skip it
    expect(html).toMatch(/^<aside class="notice">/);
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it("the empty stage takes one image", () => {
    const html = renderToStaticMarkup(<DropZone t={t} onFile={() => undefined} />);
    expect(html).toContain('accept="image/png,image/jpeg,image/webp,.dcm,.dicom,application/dicom"');
    expect(html).not.toContain("multiple");
    expect(html).toContain(t("drop.title"));
  });

  it("a stage with content keeps the file input but not the invitation", () => {
    const html = renderToStaticMarkup(
      <DropZone t={t} onFile={() => undefined}>
        <img src="x" alt="film" />
      </DropZone>,
    );
    expect(html).toContain('type="file"');
    expect(html).toContain('alt="film"');
    expect(html).not.toContain(t("drop.title"));
  });

  it("the header names the app and offers both languages", () => {
    const html = renderToStaticMarkup(<Header t={t} lang="vi" theme="light" onLang={() => undefined} onTheme={() => undefined} />);
    expect(html).toContain("Medical AI");
    // brand and tagline share one row
    expect(html).toMatch(/^<header class="wrap head">/);
    expect(html).toContain(`<h1>${t("app.tagline")}</h1>`);
    expect(html).toContain(">VI<");
    expect(html).toContain(">EN<");
  });
});
