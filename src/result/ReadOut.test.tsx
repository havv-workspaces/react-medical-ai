import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { makeT } from "../i18n";
import { ReadOut } from "./ReadOut";

const t = makeT("vi");
const render = (above: boolean) =>
  renderToStaticMarkup(<ReadOut t={t} lang="vi" score={{ id: "pneumonia", score: above ? 0.724 : 0.2, above }} overlay onOverlay={() => undefined} onPick={() => undefined} />);

describe("ReadOut", () => {
  it("names the selected finding with its score, the overlay switch and another file", () => {
    const html = render(true);
    expect(html).toContain("<h2>Viêm phổi</h2>");
    expect(html).toContain("0,72");
    expect(html).toContain("cần xem lại");
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*checked/);
    expect(html).toContain(`${t("overlay")}<span class="sr-only">: Viêm phổi</span>`);
    expect(html).toContain(t("drop.another"));
  });

  it("says nothing about review below the threshold", () => {
    expect(render(false)).not.toContain("cần xem lại");
  });
});
