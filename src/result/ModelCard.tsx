import type { CxrResult } from "../cxr/types";
import type { Lang, Translate } from "../i18n";

export function ModelCard({ t, lang, result }: { t: Translate; lang: Lang; result: CxrResult | null }) {
  return (
    <section className="model">
      <h3 className="model__title">{t("card.title")}</h3>
      <p className="note">{t("not_evaluated")}</p>
      <p className="note">{t("no_tb")}</p>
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
            <a href="/models/cxr-densenet121/LICENSE" target="_blank" rel="noopener">
              Apache-2.0
            </a>{" "}
            · TorchXRayVision densenet121-res224-all
          </dd>
        </dl>
      )}
    </section>
  );
}
