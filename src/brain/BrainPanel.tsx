// The brain tumour regions: the button, the question for a visitor's own files, progress, and a switch per region.
import { Button } from "@workspaces/shared";
import { TriangleAlert } from "lucide-react";
import type { Lang, Translate } from "../i18n";
import { PARTS } from "../ct/view";
import type { BrainError, BrainProgress, Volumes } from "./types";

/** "ask": whether the visitor's scans are stripped of the skull and aligned; "refused": they are not. */
export type Ai =
  | { phase: "off" }
  | { phase: "ask" }
  | { phase: "refused" }
  | { phase: "busy"; progress: BrainProgress }
  | { phase: "done"; ml: Volumes }
  | { phase: "failed"; code: BrainError };

/** `label`: the viewer's number for it, which also gives its colour. */
export const REGIONS = [
  { id: "swelling", label: 3 },
  { id: "core", label: 5 },
  { id: "enhancing", label: 1 },
] as const;

const FAILURE: Record<BrainError, Parameters<Translate>[0]> = {
  brain_grid: "brain.grid",
  brain_spacing: "brain.spacing",
  brain_too_big: "brain.too_big",
  brain_empty: "brain.empty",
  brain_orientation: "brain.orientation",
  brain_4d: "brain.four_d",
  brain_unsupported: "lobes.unsupported",
  brain_memory: "brain.memory",
  brain_unavailable: "lobes.unavailable",
  brain_failed: "lobes.failed",
  model_unavailable: "lobes.download_failed",
  model_corrupt: "lobes.download_failed",
};
export const failureText = (code: BrainError) => FAILURE[code];

interface Props {
  t: Translate;
  lang: Lang;
  ai: Ai;
  supported: boolean;
  /** The sample case: already stripped and aligned, and credited. */
  sample: boolean;
  /** The viewer's switches, one per label number from 1. */
  parts: boolean[];
  onFind(): void;
  onAsk(answer: "ask" | "yes" | "no"): void;
  onCancel(): void;
  onParts(parts: boolean[]): void;
}

export function BrainPanel({ t, lang, ai, supported, sample, parts, onFind, onAsk, onCancel, onParts }: Props) {
  const percent = ai.phase === "busy" ? Math.floor(ai.progress.fraction * 100) : 0;
  const ml = (n: number) => `${n.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mL`;
  const warn = (text: string) => (
    <p className="ct-warn">
      <TriangleAlert size={18} aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
  const body = () => {
    if (!supported)
      return (
        <>
          <Button disabled>{t("brain.find")}</Button>
          {warn(t("lobes.unsupported"))}
        </>
      );
    switch (ai.phase) {
      case "off":
        return (
          <>
            <Button variant="primary" onClick={sample ? onFind : () => onAsk("ask")}>
              {t("brain.find")}
            </Button>
            <p className="ct-note">{t("brain.intro")}</p>
          </>
        );
      case "ask":
        return (
          <>
            <b>{t("brain.ask")}</b>
            <Button variant="primary" onClick={() => onAsk("yes")}>
              {t("brain.yes")}
            </Button>
            <Button onClick={() => onAsk("no")}>{t("brain.no")}</Button>
          </>
        );
      case "refused":
        return (
          <>
            {warn(t("brain.refused"))}
            <Button onClick={() => onAsk("ask")}>{t("laa.again")}</Button>
          </>
        );
      case "busy":
        return (
          <>
            <b aria-hidden="true">{t(ai.progress.stage === "run" ? "lobes.run" : `lobes.${ai.progress.stage}`, { percent })}</b>
            <div className="bar" aria-hidden="true">
              <span style={{ width: `${percent}%` }} />
            </div>
            <Button onClick={onCancel}>{t("ct.cancel")}</Button>
          </>
        );
      case "done":
        return (
          <>
            {REGIONS.map((region) => (
              <div key={region.id} className="ct-parts brain-region">
                <button type="button" className="ct-part" aria-pressed={parts[region.label - 1]} onClick={() => onParts(parts.map((on, i) => (i === region.label - 1 ? !on : on)))}>
                  <span className="ct-swatch" aria-hidden="true" style={{ "--c": `rgb(${PARTS[region.label - 1]!.rgb.join(",")})` } as React.CSSProperties} />
                  {t(`brain.${region.id}`)}
                </button>
                <b className="num">{ml(ai.ml[region.id])}</b>
              </div>
            ))}
            <p className="ct-note">{t("brain.caution")}</p>
          </>
        );
      case "failed":
        return (
          <>
            {warn(t(failureText(ai.code)))}
            <Button onClick={onFind}>{t("retry")}</Button>
          </>
        );
    }
  };
  return (
    <div className="ct-group ct-ai">
      <h3>{t("brain.title")}</h3>
      {body()}
      <p className="ct-note">{t("brain.terms")}</p>
      {sample && <p className="ct-note">{t("brain.credit")}</p>}
      <p className="sr-only" role="status">
        {ai.phase === "done" ? t("brain.found") : ai.phase === "busy" ? t(ai.progress.stage === "run" ? "lobes.run" : `lobes.${ai.progress.stage}`, { percent: Math.floor(percent / 10) * 10 }) : ""}
      </p>
    </div>
  );
}
