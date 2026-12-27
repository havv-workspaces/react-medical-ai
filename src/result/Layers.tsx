// One switch per region that can be drawn on the film, in the colour it is drawn with.
import type { CxrScore } from "../cxr/types";
import { findingName, formatScore, type Lang, type Translate } from "../i18n";
import { COLOURS } from "./InfluenceOverlay";
import { sortScores } from "./ResultPanel";

interface Props {
  t: Translate;
  lang: Lang;
  /** In model output order. */
  scores: readonly CxrScore[];
  shown: readonly number[];
  onToggle: (index: number) => void;
}

export function Layers({ t, lang, scores, shown, onToggle }: Props) {
  const offered = sortScores(scores).filter((s) => s.above || shown.includes(s.index));
  if (!offered.length) return null;
  return (
    <div className="layers">
      <ul>
        {offered.map((s) => (
          <li key={s.id}>
            <button type="button" aria-pressed={shown.includes(s.index)} style={{ "--c": `rgb(${COLOURS[s.index]!.join(",")})` } as React.CSSProperties} onClick={() => onToggle(s.index)}>
              <span className="layers__swatch" aria-hidden="true" />
              <span className="layers__name">{findingName(s.id, lang)}</span>
              <b className="num">{formatScore(s.score, lang)}</b>
            </button>
          </li>
        ))}
      </ul>
      <p>{t("overlay_help")}</p>
    </div>
  );
}
