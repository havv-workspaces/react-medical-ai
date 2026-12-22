import { TriangleAlert } from "lucide-react";
import type { CxrScore } from "../cxr/types";
import { findingName, formatScore, type Lang, type Translate } from "../i18n";

interface Props {
  t: Translate;
  lang: Lang;
  score: CxrScore;
  selected: boolean;
  onSelect: () => void;
}

/** Above the threshold is said with an icon and words, not colour alone. */
export function ScoreRow({ t, lang, score, selected, onSelect }: Props) {
  return (
    <li data-testid="score-row" data-id={score.id} data-score={score.score}>
      <button type="button" className="score" aria-pressed={selected} data-above={score.above} onClick={onSelect}>
        <span className="score__name">{findingName(score.id, lang)}</span>
        <span className="score__value">
          <span className="sr-only">{t("row.score")} </span>
          {formatScore(score.score, lang)}
        </span>
        <span className="score__flag">
          {score.above && (
            <>
              <TriangleAlert size={16} aria-hidden="true" /> {t("above")}
            </>
          )}
        </span>
      </button>
    </li>
  );
}
