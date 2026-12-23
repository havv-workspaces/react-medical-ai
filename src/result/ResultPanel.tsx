import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import findings from "../../vendor/wasm/findings.json";
import type { CxrResult, CxrScore } from "../cxr/types";
import { formatScore, type Lang, type Translate } from "../i18n";
import { ModelCard } from "./ModelCard";
import { EmptyRow, ScoreRow } from "./ScoreRow";

const FIRST_ROWS = 6;
const THRESHOLD = 0.5;

/** High to low; `index` is the model's output index, which picks the influence map. */
export function sortScores(scores: readonly CxrScore[]): (CxrScore & { index: number })[] {
  return scores.map((s, index) => ({ ...s, index })).sort((a, b) => b.score - a.score);
}

interface Props {
  t: Translate;
  lang: Lang;
  /** Null until an image has been read: the list of findings and the limits show from the start. */
  result: CxrResult | null;
  selected: number;
  onSelect: (index: number) => void;
}

export function ResultPanel({ t, lang, result, selected, onSelect }: Props) {
  const [all, setAll] = useState(false);
  const sorted = result ? sortScores(result.scores) : [];
  const above = sorted.filter((s) => s.above).length;
  const half = formatScore(THRESHOLD, lang);
  const shown = <T,>(rows: readonly T[]) => (all ? rows : rows.slice(0, FIRST_ROWS));
  return (
    <section className="results">
      <div className="board">
        <h2 className="results__title">{t("result.title")}</h2>
        <p className="results__help">{t("score_help")}</p>
        {result && !above && <p className="results__none">{t("none_above")}</p>}
        <div className="axis" aria-hidden="true">
          <span />
          <span className="axis__t num">
            <span>0</span>
            <span>{half}</span>
            <span>1</span>
          </span>
          <span />
        </div>
        <ul className="scores">
          {!result && shown(findings).map((f) => <EmptyRow key={f.id} lang={lang} id={f.id} />)}
          {shown(sorted).map((s, i) => [
            above > 0 && i === 0 && (
              <li key="above" className="grp">
                <b>
                  <TriangleAlert size={16} aria-hidden="true" />
                  <span>{t("above")}</span>
                </b>
                <span className="score__plot" aria-hidden="true" />
                <span className="num">{above}</span>
              </li>
            ),
            above > 0 && i === above && (
              <li key="rest" className="grp">
                <span>
                  {t("row.threshold")} <span className="num">{half}</span>
                </span>
                <span className="score__plot" aria-hidden="true" />
                <span />
              </li>
            ),
            <ScoreRow key={s.id} t={t} lang={lang} score={s} selected={s.index === selected} onSelect={() => onSelect(s.index)} />,
          ])}
        </ul>
        <button type="button" className="results__more" aria-expanded={all} onClick={() => setAll(!all)}>
          {t(all ? "result.less" : "result.all")}
        </button>
      </div>
      <ModelCard t={t} lang={lang} result={result} />
    </section>
  );
}
