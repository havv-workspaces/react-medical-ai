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
  useEffect(() => {
    // someone typing to Mun while the file opened keeps their place
    if (!document.activeElement?.matches("input, textarea, [contenteditable]")) ask.current?.focus();
  }, []);
  // focus passes the note by, so it is read with the question and with "yes"
  const note = autoContrast ? "confirm-auto" : undefined;
  return (
    <div className="confirm" role="group" aria-labelledby="confirm-ask" aria-describedby={note}>
      <h2 id="confirm-ask" tabIndex={-1} ref={ask}>
        {t("film.ask")}
      </h2>
      {autoContrast && (
        <p className="confirm__auto" id="confirm-auto">
          <TriangleAlert size={18} aria-hidden="true" />
          <span>{t("film.auto")}</span>
        </p>
      )}
      <div className="confirm__go">
        <Button variant="primary" onClick={onYes} aria-describedby={note}>
          {t("film.yes")}
        </Button>
        <Button onClick={onNo}>{t("film.no")}</Button>
      </div>
      <p className="confirm__printed">{t("film.printed")}</p>
    </div>
  );
}
