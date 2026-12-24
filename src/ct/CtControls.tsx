import { Button, Segmented, Slider } from "@workspaces/shared";
import { ImageUp, TriangleAlert } from "lucide-react";
import type { Lang, Translate } from "../i18n";
import type { Sample } from "./samples";
import type { Controls } from "./state";
import type { Volume } from "./types";
import { WINDOWS, type Look, type Plane, type View } from "./view";

interface Props {
  t: Translate;
  lang: Lang;
  volume: Volume;
  controls: Controls;
  /** Under 800 px: one view at a time. */
  narrow: boolean;
  sample?: Sample | undefined;
  /** The lobes have been found: they are a 3D look too. */
  lobes?: boolean;
  onChange(patch: Partial<Controls>): void;
  onAnother(): void;
}

// the order they are read in: axial first
const ORDER: Plane[] = ["axial", "coronal", "sagittal"];

export function CtControls({ t, lang, volume, controls, narrow, sample, lobes = false, onChange, onAnother }: Props) {
  const ct = volume.kind === "ct";
  const { slices, win, view } = controls;
  const items = <T extends string>(values: readonly T[], label: (v: T) => string) => values.map((value) => ({ value, label: label(value), lang }));
  const views: View[] = narrow ? [...ORDER, "solid"] : ["all", ...ORDER, "solid"];
  const looks: Look[] = ct ? (lobes ? ["lung", "bone", "lobes"] : ["lung", "bone"]) : ["surface"];
  // MR values have no fixed unit: the sliders run over the volume's own range
  const { level, width } = volume.range;
  const levels = ct ? { min: -1200, max: 1200, step: 1 } : { min: level - width, max: level + width, step: width / 200 };
  const widths = ct ? { min: 1, max: 3000, step: 1 } : { min: width / 100, max: width * 3, step: width / 200 };
  const number = (v: number) => (ct ? String(Math.round(v)) : Number(v.toPrecision(3)).toString());
  return (
    <>
      <div className="ct-group">
        <Segmented items={items(views, (v) => t(`ct.view.${v}`))} value={view} onChange={(v) => onChange({ view: v })} label={t("ct.view.label")} />
        {slices &&
          ORDER.map((p) => (
            <Slider
              key={p}
              label={t("ct.slice", { plane: t(`ct.view.${p}`) })}
              value={slices[p].slice}
              min={1}
              max={slices[p].count}
              step={1}
              defaultValue={Math.ceil(slices[p].count / 2)}
              format={(v) => `${v} / ${slices[p].count}`}
              onChange={(slice) => onChange({ slices: { ...slices, [p]: { slice, count: slices[p].count } } })}
            />
          ))}
      </div>
      <div className="ct-group">
        <h3>{t("ct.window")}</h3>
        {ct && (
          <Segmented
            items={items(Object.keys(WINDOWS) as (keyof typeof WINDOWS)[], (v) => t(`ct.window.${v}`))}
            value={controls.preset as keyof typeof WINDOWS}
            onChange={(v) => onChange({ preset: v, win: WINDOWS[v], home: WINDOWS[v] })}
            label={t("ct.window")}
          />
        )}
        <Slider label={t("ct.level")} value={win.level} {...levels} defaultValue={controls.home.level} format={number} onChange={(v) => onChange({ preset: "custom", win: { ...win, level: v } })} />
        <Slider label={t("ct.width")} value={win.width} {...widths} defaultValue={controls.home.width} format={number} onChange={(v) => onChange({ preset: "custom", win: { ...win, width: v } })} />
      </div>
      <div className="ct-group">
        <h3>{t("ct.look")}</h3>
        <Segmented items={items(looks, (v) => t(`ct.look.${v}`))} value={controls.look} onChange={(v) => onChange({ look: v })} label={t("ct.look")} />
        <Slider label={t("ct.turn")} value={controls.turn} min={0} max={359} step={1} format={(v) => `${v}°`} onChange={(turn) => onChange({ turn })} />
        <Slider label={t("ct.cut")} value={controls.cut} min={0} max={90} step={1} format={(v) => `${v}%`} onChange={(cut) => onChange({ cut })} />
      </div>
      <p className="ct-note">{t("ct.sides")}</p>
      {volume.notices.map((n) => (
        <p key={n} className="ct-warn">
          <TriangleAlert size={18} aria-hidden="true" />
          <span>{t(`ct.notice.${n}`, { from: volume.original.join(" x "), to: volume.shown.join(" x ") })}</span>
        </p>
      ))}
      <Button onClick={onAnother}>
        <ImageUp size={18} aria-hidden="true" /> {t("ct.another")}
      </Button>
      {sample && (
        <p className="ct-credit">
          {sample.credit} ·{" "}
          <a href={sample.source} target="_blank" rel="noreferrer">
            {sample.licence}
          </a>{" "}
          · {t("ct.modified")}
        </p>
      )}
    </>
  );
}
