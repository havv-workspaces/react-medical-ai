import { Button } from "@workspaces/shared";
import { ImageUp, TriangleAlert } from "lucide-react";
import type { CxrScore } from "../cxr/types";
import { findingName, formatScore, type Lang, type Translate } from "../i18n";

interface Props {
  t: Translate;
  lang: Lang;
  score: CxrScore;
  overlay: boolean;
  onOverlay: (on: boolean) => void;
  onPick: () => void;
}

/** The selected finding, right under the film: its score, another file, and the influence switch. */
export function ReadOut({ t, lang, score, overlay, onOverlay, onPick }: Props) {
  const name = findingName(score.id, lang);
  return (
    <div className="read">
      <div>
        <h2>{name}</h2>
        <p className="read__score">
          <span>{t("row.score")}</span>
          <b className="num">{formatScore(score.score, lang)}</b>
          {score.above && (
            <span className="read__mark">
              <TriangleAlert size={16} aria-hidden="true" />
              {t("above")}
            </span>
          )}
        </p>
      </div>
      <Button onClick={onPick}>
        <ImageUp size={18} aria-hidden="true" /> {t("drop.another")}
      </Button>
      <label className="sw">
        <input type="checkbox" checked={overlay} onChange={(e) => onOverlay(e.target.checked)} />
        <span>
          {t("overlay")}
          <span className="sr-only">: {name}</span>
        </span>
      </label>
    </div>
  );
}
