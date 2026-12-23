import { TriangleAlert } from "lucide-react";
import type { Translate } from "../i18n";

export function Disclaimer({ t }: { t: Translate }) {
  return (
    <aside className="notice">
      <p className="wrap">
        <TriangleAlert size={20} aria-hidden="true" />
        <span>{t("disclaimer")}</span>
      </p>
    </aside>
  );
}
