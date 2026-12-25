import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { makeT } from "../i18n";
import { CtControls } from "./CtControls";
import { CtEmpty } from "./CtEmpty";
import { CtFail } from "./CtFail";
import { LaaPanel } from "./LaaPanel";
import { LobesPanel } from "./LobesPanel";
import { SAMPLES } from "./samples";
import { SeriesPicker } from "./SeriesPicker";
import { AirwayPanel } from "./AirwayPanel";
import { startControls } from "./state";
import type { Volume } from "./types";

const t = makeT("vi");
const nothing = () => undefined;
const volume = (kind: "ct" | "mr", notices: Volume["notices"] = []): Volume => ({ planes: new ArrayBuffer(0), solid: new ArrayBuffer(0), kind, original: [512, 512, 480], shown: [512, 512, 240], notices, range: { level: 0.5, width: 1 } });
const controls = (v: Volume, over: { sample?: (typeof SAMPLES)[number]; narrow?: boolean } = {}) =>
  renderToStaticMarkup(<CtControls t={t} lang="vi" volume={v} controls={{ ...startControls(v, !!over.narrow), slices: { sagittal: { slice: 3, count: 64 }, coronal: { slice: 4, count: 64 }, axial: { slice: 5, count: 24 } } }} narrow={!!over.narrow} sample={over.sample} onChange={nothing} onAnother={nothing} />);

describe("the empty page", () => {
  it("on a computer takes a folder or files", () => {
    const html = renderToStaticMarkup(<CtEmpty t={t} phone={false} onFiles={nothing} onSample={nothing} />);
    expect(html.match(/type="file"/g)).toHaveLength(2);
    expect(html).toContain('webkitdirectory=""');
    expect(html).toContain('accept=".zip,.nii,.gz,.dcm"');
    expect(html).toContain(t("ct.drop"));
  });

  it("on a phone offers the two samples and no file input", () => {
    const html = renderToStaticMarkup(<CtEmpty t={t} phone onFiles={nothing} onSample={nothing} />);
    expect(html).not.toContain('type="file"');
    expect(html).toContain(t("ct.phone"));
    for (const sample of SAMPLES) expect(html).toContain(t(`ct.sample.${sample.id}`));
  });
});

describe("the controls", () => {
  it("of a CT offer two looks, three windows and the slices", () => {
    const html = controls(volume("ct"));
    for (const key of ["ct.look.lung", "ct.look.bone", "ct.window.lung", "ct.window.soft", "ct.window.bone", "ct.view.all", "ct.sides"] as const) expect(html).toContain(t(key));
    expect(html).not.toContain(t("ct.look.surface"));
    expect(html).toContain('max="24"');
    expect(html).toContain("5 / 24");
    expect(html).toMatch(/min="-1200" max="1200"/);
    expect(html).toMatch(/min="1" max="3000"/);
  });

  it("of a MRI offer the surface and its own values", () => {
    const html = controls(volume("mr"));
    expect(html).toContain(t("ct.look.surface"));
    expect(html).not.toContain(t("ct.window.soft"));
    expect(html).not.toContain(t("ct.look.bone"));
    expect(html).toContain(t("ct.level"));
    expect(html).not.toMatch(/max="3000"/);
  });

  it("do not offer all four on a narrow screen", () => {
    expect(controls(volume("ct"), { narrow: true })).not.toContain(t("ct.view.all"));
  });

  it("say what was done to the picture", () => {
    const html = controls(volume("ct", ["reduced", "no_orientation", "incomplete", "first_frame"]));
    expect(html).toContain("512 x 512 x 480");
    expect(html).toContain("512 x 512 x 240");
    for (const key of ["ct.notice.no_orientation", "ct.notice.incomplete", "ct.notice.first_frame"] as const) expect(html).toContain(t(key));
  });

  it("credit a sample, and only a sample", () => {
    const sample = SAMPLES[0]!;
    const html = controls(volume("ct"), { sample });
    expect(html).toContain(sample.credit);
    expect(html).toContain(`href="${sample.source}"`);
    expect(html).toContain(sample.licence);
    expect(html).toContain(t("ct.modified"));
    expect(controls(volume("ct"))).not.toContain(t("ct.modified"));
  });
});

describe("messages", () => {
  it("name a series by its kind and size only", () => {
    const html = renderToStaticMarkup(<SeriesPicker t={t} series={[{ crc: "987654", kind: "MR", images: 12, rows: 256, columns: 192 }]} onPick={nothing} onCancel={nothing} />);
    expect(html).toContain("MR, 12 ảnh, 192 x 256");
    expect(html).not.toContain("987654");
  });

  it("offer to try again only when a download failed", () => {
    const fail = (code: "ct_corrupt" | "ct_sample_unavailable") => renderToStaticMarkup(<CtFail t={t} code={code} onRetry={nothing} onAnother={nothing} />);
    expect(fail("ct_sample_unavailable")).toContain(t("retry"));
    expect(fail("ct_corrupt")).not.toContain(t("retry"));
    expect(fail("ct_corrupt")).toContain('role="alert"');
  });
});

describe("the lobe panel", () => {
  const all = [true, true, true, true, true, true];
  const panel = (over: Partial<Parameters<typeof LobesPanel>[0]> = {}) =>
    renderToStaticMarkup(<LobesPanel t={t} ai={{ phase: "off" }} parts={all} phone={false} supported oriented onFind={nothing} onCancel={nothing} onParts={nothing} {...over} />);
  const labels = { planes: new Uint8Array(1), full: [1, 1, 1] as [number, number, number], solid: new ArrayBuffer(1) };

  it("on a phone says it needs a computer and offers nothing", () => {
    const html = panel({ phone: true });
    expect(html).toContain(t("lobes.phone"));
    expect(html).not.toContain("<button");
  });

  it("offers the search, and says why where it cannot run", () => {
    expect(panel()).toContain(t("lobes.find"));
    expect(panel()).toContain(t("lobes.intro"));
    const no = panel({ supported: false });
    expect(no).toContain("disabled");
    expect(no).toContain(t("lobes.unsupported"));
  });

  it("has a switch for each of the six parts, and the caution", () => {
    const html = panel({ ai: { phase: "done", labels }, parts: [false, true, true, true, true, true] });
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(5);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(1);
    expect(html).toContain(t("lobes.show_all"));
    expect(html).toContain(t("lobes.caution"));
  });

  it("names no left or right for a file that does not say which way it lies", () => {
    const html = panel({ oriented: false });
    expect(html).toContain(t("lobes.no_orientation"));
    expect(html).not.toContain("<button");
    expect(panel({ oriented: false, ai: { phase: "done", labels } })).not.toContain(t("lobes.rul"));
  });

  it("does not blame memory when the AI's own code could not be loaded", () => {
    const html = panel({ ai: { phase: "failed", code: "lobes_unavailable" } });
    expect(html).toContain(t("lobes.unavailable"));
    expect(html).toContain(t("retry"));
  });

  it("keeps one live region, which says how the search ended", () => {
    for (const [ai, key] of [[{ phase: "done", labels }, "lobes.found"], [{ phase: "nolungs" }, "lobes.nolungs"], [{ phase: "failed", code: "lobes_memory" }, "lobes.failed"]] as const) {
      const html = panel({ ai });
      expect(html.match(/role="status"/g)).toHaveLength(1);
      expect(html).toContain(`role="status">${t(key)}</p>`);
    }
    expect(panel()).toContain('role="status"></p>');
    expect(panel({ ai: { phase: "busy", progress: { stage: "wait", fraction: 0 } } })).toContain(t("lobes.wait"));
  });

  it("names each failure in words of its own", () => {
    for (const [code, key] of [["lobes_too_big", "lobes.too_big"], ["model_unavailable", "lobes.download_failed"], ["lobes_memory", "lobes.failed"]] as const)
      expect(panel({ ai: { phase: "failed", code } })).toContain(t(key));
    expect(panel({ ai: { phase: "nolungs" } })).toContain(t("lobes.nolungs"));
  });
});

describe("the airway panel", () => {
  const panel = (over: Partial<Parameters<typeof AirwayPanel>[0]> = {}) =>
    renderToStaticMarkup(<AirwayPanel t={t} tree={{ phase: "off" }} lobes phone={false} thick={false} onFind={nothing} onCancel={nothing} onShown={nothing} {...over} />);
  const result = { planes: new Uint8Array(1), full: [1, 1, 1] as [number, number, number], solid: new ArrayBuffer(1), thick: false };

  it("is not there before the lobes are found, nor on a phone", () => {
    expect(panel({ lobes: false })).toBe("");
    expect(panel({ phone: true })).toBe("");
  });

  it("offers the search, with the warning only for thick slices", () => {
    expect(panel()).toContain(t("airway.find"));
    expect(panel()).toContain(t("airway.intro"));
    expect(panel()).not.toContain(t("airway.thick"));
    expect(panel({ thick: true })).toContain(t("airway.thick"));
  });

  it("shows progress and a way out while it works", () => {
    const html = panel({ tree: { phase: "busy", progress: { stage: "run", fraction: 0.6 } } });
    expect(html).toContain(t("airway.run", { percent: 60 }));
    expect(html).toContain(t("ct.cancel"));
  });

  it("has one switch and the caution when found, and the warning again on thick slices", () => {
    const html = panel({ tree: { phase: "done", result, shown: true } });
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toContain(t("airway.caution"));
    expect(html).not.toContain(t("airway.thick"));
    expect(panel({ tree: { phase: "done", result: { ...result, thick: true }, shown: false } })).toContain(t("airway.thick"));
  });

  it("names each ending in words of its own, and offers again only where it can help", () => {
    expect(panel({ tree: { phase: "none" } })).toContain(t("airway.none"));
    for (const [code, key, again] of [["airway_memory", "airway.memory", true], ["airway_too_big", "airway.too_big", false], ["model_unavailable", "lobes.download_failed", true], ["airway_unavailable", "lobes.unavailable", true], ["airway_unsupported", "lobes.unsupported", false], ["airway_failed", "lobes.failed", true]] as const) {
      const html = panel({ tree: { phase: "failed", code } });
      expect(html).toContain(t(key));
      expect(html.includes(t("retry"))).toBe(again);
    }
  });

  it("keeps one live region, which says how the search ended", () => {
    const html = panel({ tree: { phase: "done", result, shown: true } });
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).toContain(`role="status">${t("airway.found")}</p>`);
    expect(panel()).toContain('role="status"></p>');
  });
});

describe("the low density measurement", () => {
  const result = { lobes: [4.2, 2.34, 2.4, 3.8, null], all: 2.86 };
  const panel = (over: Partial<Parameters<typeof LaaPanel>[0]> = {}) =>
    renderToStaticMarkup(<LaaPanel t={t} lang="vi" step="off" thick={false} reduced={false} result={null} onStep={nothing} {...over} />);

  it("is offered with its conditions, and asks about contrast before it measures", () => {
    expect(panel()).toContain(t("laa.find"));
    const asked = panel({ step: "ask" });
    for (const key of ["laa.ask", "laa.plain", "laa.contrast", "laa.unknown"] as const) expect(asked).toContain(t(key));
    expect(asked).not.toContain("<table");
  });

  it("shows each lobe and both lungs, with the caution, and no name of a disease", () => {
    const html = panel({ step: "plain", result });
    for (const text of ["4,2%", "2,3%", "2,4%", "3,8%", "–", "2,9%", t("laa.caution"), t("lobes.lul"), t("laa.all")]) expect(html).toContain(text);
    expect(html).not.toMatch(/khí phế|COPD|Bình thường/i);
  });

  it("does not measure with contrast or without knowing", () => {
    const html = panel({ step: "refused" });
    expect(html).toContain(t("laa.refused"));
    expect(html).not.toContain("<table");
  });

  it("does not measure thick slices, whatever was answered", () => {
    const html = panel({ step: "plain", thick: true, result });
    expect(html).toContain(t("laa.thick"));
    expect(html).not.toContain("<table");
    expect(html).not.toContain(t("laa.find"));
  });

  it("does not measure a scan that was shrunk to fit", () => {
    const html = panel({ step: "plain", reduced: true, result });
    expect(html).toContain(t("laa.reduced"));
    expect(html).not.toContain("<table");
    expect(html).not.toContain(t("laa.find"));
  });

  it("says the other two diseases are not located", () => {
    expect(panel()).toContain(t("laa.other"));
  });
});
