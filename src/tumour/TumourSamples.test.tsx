import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { makeT } from "../i18n";
import { SAMPLES, TumourSamples } from "./TumourSamples";

const t = makeT("vi");

describe("the sample slices", () => {
  it("offers one of each tumour kind, by name", () => {
    const html = renderToStaticMarkup(<TumourSamples t={t} onPick={() => undefined} />);
    for (const text of [t("tumour.try"), t("tumour.glioma"), t("tumour.meningioma"), t("tumour.pituitary")]) expect(html).toContain(text);
    expect(html.match(/<button/g)).toHaveLength(3);
  });

  // the first test slice of each kind by name, approved as they are; none picked for how the model does on it
  it("ships the approved files unchanged", () => {
    const sha = SAMPLES.map((name) => createHash("sha256").update(readFileSync(`public/samples/tumour/${name}.jpg`)).digest("hex"));
    expect(sha).toEqual([
      "b513a83f68e486f45159b004d356782e782840145321511f99dd38399251b6d7",
      "39cabdc25d698ca1fbb4db79efa72184c0f92d854c553ee098d74ccbcfa38fef",
      "97a04c2e1d1994e8a0bd27662e357f3fa3ec7fd847e0f0773f7ef013abe7e167",
    ]);
  });
});
