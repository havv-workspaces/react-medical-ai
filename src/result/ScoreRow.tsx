import type { CxrScore } from "../cxr/types";
import { findingName, formatScore, type Lang, type Translate } from "../i18n";

interface Props {
  t: Translate;
  lang: Lang;
  score: CxrScore;
  selected: boolean;
  onSelect: () => void;
}

/** One finding on the 0..1 scale. Above the threshold is said by the group header, weight and hidden words, not colour alone. */
export function ScoreRow({ t, lang, score, selected, onSelect }: Props) {
  return (
    <li data-testid="score-row" data-id={score.id} data-score={score.score}>
      <button type="button" className="score" aria-pressed={selected} data-above={score.above} onClick={onSelect}>
        <span className="score__name">{findingName(score.id, lang)}</span>
        <span className="score__plot" aria-hidden="true">
          <span className="score__dot" style={{ left: `${Math.round(score.score * 1000) / 10}%` }} />
        </span>
        <span className="score__value num">
          <span className="sr-only">{t("row.score")} </span>
          {formatScore(score.score, lang)}
          {score.above && <span className="sr-only"> {t("above")}</span>}
        </span>
      </button>
    </li>
  );
}

/** The same row before an image is read: a name and a dash, nothing to press and nothing counted as a score. */
export function EmptyRow({ lang, id }: { lang: Lang; id: string }) {
  return (
    <li>
      <div className="score score--empty">
        <span className="score__name">{findingName(id, lang)}</span>
        <span className="score__plot" aria-hidden="true" />
        <span className="score__value num" aria-hidden="true">
          –
        </span>
      </div>
    </li>
  );
}
