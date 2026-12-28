// The score of one bone film, and what the model can and cannot do: the limits show before any film is opened.
import { TriangleAlert } from "lucide-react";
import type { CxrResult } from "../cxr/types";
import type { Lang, Translate } from "../i18n";
import { ScoreRow } from "../result/ScoreRow";
import "./bone.css";

export function BonePanel({ t, lang, result }: { t: Translate; lang: Lang; result: CxrResult | null }) {
  const score = result?.scores[0];
  return (
    <section className="results" data-testid="bone-result">
      <div className="board bone-board">
        <h2 className="results__title">{t("result.title")}</h2>
        <p className="results__help">{t("score_help")}</p>
        {score && !score.above && <p className="results__none">{t("none_above")}</p>}
        {score && (
          <ul className="scores">
            <ScoreRow t={t} lang={lang} score={score} selected onSelect={() => undefined} />
          </ul>
        )}
        {score?.above && <p className="note">{t("bone.edge")}</p>}
        <p className="ct-warn">
          <TriangleAlert size={18} aria-hidden="true" />
          <span>{t("bone.caution")}</span>
        </p>
      </div>
      <section className="model">
        <h3 className="model__title">{t("card.title")}</h3>
        <p className="note">{t("bone.limits")}</p>
        <p className="note">{t("bone.test")}</p>
        <p className="note">{t("bone.not_evaluated")}</p>
        {result && (
          <dl className="model__facts">
            <dt>{t("card.model")}</dt>
            <dd>
              {result.model.id} · <span className="mono">SHA-256 {result.model.sha256.slice(0, 12)}</span>
            </dd>
            <dt>{t("card.time")}</dt>
            <dd>
              <time dateTime={result.at}>{new Date(result.at).toLocaleString(lang === "vi" ? "vi-VN" : "en-GB")}</time>
            </dd>
            <dt>{t("card.backend")}</dt>
            <dd>{result.backend === "webgpu" ? "GPU (WebGPU)" : "CPU (WebAssembly)"}</dd>
            <dt>{t("card.licence")}</dt>
            <dd>
              <a href="/models/bone-fracture/LICENSE" target="_blank" rel="noopener">
                Apache-2.0
              </a>{" "}
              · DenseNet121, FracAtlas (CC BY 4.0)
            </dd>
          </dl>
        )}
      </section>
    </section>
  );
}
