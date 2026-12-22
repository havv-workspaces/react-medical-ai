import { Button, Card } from "@workspaces/shared";
import { useState } from "react";
import type { CxrResult, CxrScore } from "../cxr/types";
import { findingName, type Lang, type Translate } from "../i18n";
import { ModelCard } from "./ModelCard";
import { ScoreRow } from "./ScoreRow";

const FIRST_ROWS = 6;

/** High to low; `index` is the model's output index, which picks the influence map. */
export function sortScores(scores: readonly CxrScore[]): (CxrScore & { index: number })[] {
  return scores.map((s, index) => ({ ...s, index })).sort((a, b) => b.score - a.score);
}

interface Props {
  t: Translate;
  lang: Lang;
  result: CxrResult;
  selected: number;
  onSelect: (index: number) => void;
  onAsk: (findingId: string) => void;
}

export function ResultPanel({ t, lang, result, selected, onSelect, onAsk }: Props) {
  const [all, setAll] = useState(false);
  const sorted = sortScores(result.scores);
  const chosen = result.scores[selected]?.id;
  return (
    <Card className="results">
      <h2 className="results__title">{t("result.title")}</h2>
      <p className="results__help">{t("score_help")}</p>
      {!sorted.some((s) => s.above) && <p className="results__none">{t("none_above")}</p>}
      <ul className="scores">
        {(all ? sorted : sorted.slice(0, FIRST_ROWS)).map((s) => (
          <ScoreRow key={s.id} t={t} lang={lang} score={s} selected={s.index === selected} onSelect={() => onSelect(s.index)} />
        ))}
      </ul>
      <button type="button" className="results__more" aria-expanded={all} onClick={() => setAll(!all)}>
        {t(all ? "result.less" : "result.all")}
      </button>
      <ModelCard t={t} lang={lang} result={result} />
      {chosen && <Button onClick={() => onAsk(chosen)}>{t("chat.ask_about", { name: findingName(chosen, lang) })}</Button>}
    </Card>
  );
}
