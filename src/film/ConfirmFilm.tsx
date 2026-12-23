// Tags cannot prove that a film is a frontal chest film the right way round: the visitor says so before any score.
import { Button } from "@workspaces/shared";
import { TriangleAlert } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Translate } from "../i18n";

interface Props {
  t: Translate;
  /** The file's brightness was not usable and the page chose its own. */
  autoContrast: boolean;
  onYes(): void;
  onNo(): void;
}

export function ConfirmFilm({ t, autoContrast, onYes, onNo }: Props) {
  const ask = useRef<HTMLHeadingElement>(null);
  useEffect(() => ask.current?.focus(), []);
  return (
    <div className="confirm" role="group" aria-labelledby="confirm-ask">
      <h2 id="confirm-ask" tabIndex={-1} ref={ask}>
        {t("film.ask")}
      </h2>
      {autoContrast && (
        <p className="confirm__auto">
          <TriangleAlert size={18} aria-hidden="true" />
          <span>{t("film.auto")}</span>
        </p>
      )}
      <div className="confirm__go">
        <Button variant="primary" onClick={onYes}>
          {t("film.yes")}
        </Button>
        <Button onClick={onNo}>{t("film.no")}</Button>
      </div>
      <p className="confirm__printed">{t("film.printed")}</p>
    </div>
  );
}
