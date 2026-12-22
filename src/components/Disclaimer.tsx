import type { Translate } from "../i18n";

export function Disclaimer({ t }: { t: Translate }) {
  return <p className="disclaimer">{t("disclaimer")}</p>;
}
