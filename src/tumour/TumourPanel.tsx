// What the model said about one slice, with what it cannot say.
import { TriangleAlert } from "lucide-react";
import { COLOURS } from "../result/InfluenceOverlay";
import { formatScore, type Lang, type Translate } from "../i18n";
import { CLASSES, marked } from "./image";
import type { Sample } from "./TumourSamples";
import type { TumourErrorCode } from "./types";

export type TumourState = { phase: "busy" } | { phase: "done"; scores: number[] } | { phase: "failed"; code: TumourErrorCode };

/** One colour per disease, taken from the chest page's set. */
export const CLASS_COLOURS = [COLOURS[0]!, COLOURS[1]!, COLOURS[6]!];

const failure = (code: TumourErrorCode) =>
  code === "not_grayscale"
    ? "tumour.colour"
    : code === "model_unavailable" || code === "model_corrupt"
      ? "tumour.unavailable"
      : code === "inference_failed"
        ? "tumour.failed"
        : "tumour.unreadable";

export function TumourPanel({ t, lang, state, sample }: { t: Translate; lang: Lang; state: TumourState; sample?: Sample }) {
  if (state.phase === "busy") return <p role="status">{t("tumour.working")}</p>;
  if (state.phase === "failed")
    return (
      <p className="ct-warn" role="alert">
        <TriangleAlert size={18} aria-hidden="true" />
        <span>{t(failure(state.code))}</span>
      </p>
    );
  const { scores } = state;
  const top = CLASSES[scores.indexOf(Math.max(...scores))]!;
  const outlined = marked(scores);
  return (
    <div className="ct-group" data-testid="tumour-result" data-top={top}>
      {sample && <p className="ct-note">{t("tumour.sample_label", { name: t(`tumour.${sample}`) })}</p>}
      <h3>{t("tumour.title")}</h3>
      {CLASSES.map((name, i) => (
        <p className="brain-region" key={name}>
          <span>
            {i < CLASS_COLOURS.length && <span className="tumour-swatch" style={{ background: `rgb(${CLASS_COLOURS[i]!.join(",")})` }} aria-hidden="true" />}
            {t(`tumour.${name}`)}
          </span>
          {name === top ? <b>{formatScore(scores[i]!, lang)}</b> : <span>{formatScore(scores[i]!, lang)}</span>}
        </p>
      ))}
      <p>{t("tumour.score")}</p>
      {outlined !== null && <p>{t("tumour.edge")}</p>}
      <p className="ct-warn">
        <TriangleAlert size={18} aria-hidden="true" />
        <span>{t("tumour.caution")}</span>
      </p>
      <p>{t("tumour.terms")}</p>
      {sample && <p className="ct-credit">{t("tumour.sample_credit")}</p>}
    </div>
  );
}
