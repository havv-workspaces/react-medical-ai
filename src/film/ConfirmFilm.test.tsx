import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { makeT } from "../i18n";
import { ConfirmFilm } from "./ConfirmFilm";

const t = makeT("vi");
const html = (autoContrast: boolean) => renderToStaticMarkup(<ConfirmFilm t={t} autoContrast={autoContrast} onYes={() => undefined} onNo={() => undefined} />);

describe("ConfirmFilm", () => {
  it("is a group named by its question, with both answers and the note on printed names", () => {
    const out = html(false);
    expect(out).toContain('role="group" aria-labelledby="confirm-ask"');
    expect(out).toContain('<h2 id="confirm-ask" tabindex="-1">' + t("film.ask"));
    for (const key of ["film.yes", "film.no", "film.printed"] as const) expect(out).toContain(t(key));
  });

  it("reads the brightness note with the question and with 'yes'", () => {
    expect(html(true)).toContain('id="confirm-auto"');
    expect(html(true).match(/aria-describedby="confirm-auto"/g)).toHaveLength(2);
    expect(html(false)).not.toContain("aria-describedby");
  });

  it("says when the brightness was set by the page, and only then", () => {
    expect(html(true)).toContain(t("film.auto"));
    expect(html(false)).not.toContain(t("film.auto"));
  });
});
