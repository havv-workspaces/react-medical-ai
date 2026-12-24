// The one AI of this section: the button, its progress, and a switch for each part it found.
import { Button } from "@workspaces/shared";
import { TriangleAlert } from "lucide-react";
import type { Translate } from "../i18n";
import type { LobesError } from "../lobes/types";
import type { Ai } from "./state";
import { PARTS } from "./view";

interface Props {
  t: Translate;
  ai: Ai;
  parts: boolean[];
  /** A touch device: said, not offered (the model is for computers). */
  phone: boolean;
  /** False where the browser cannot run it. */
  supported: boolean;
  /** False where the file does not say which way it lies: left and right would be a guess. */
  oriented: boolean;
  onFind(): void;
  onCancel(): void;
  onParts(parts: boolean[]): void;
}

export function LobesPanel({ t, ai, parts, phone, supported, oriented, onFind, onCancel, onParts }: Props) {
  const percent = ai.phase === "busy" ? Math.floor(ai.progress.fraction * 100) : 0;
  const warn = (text: string) => (
    <p className="ct-warn">
      <TriangleAlert size={18} aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
  const failure = (code: LobesError) => (code === "lobes_too_big" ? "lobes.too_big" : code === "lobes_unsupported" ? "lobes.unsupported" : code.startsWith("model_") ? "lobes.download_failed" : code === "lobes_unavailable" ? "lobes.unavailable" : "lobes.failed");
  /** What a screen reader hears, from one region that is always there: every tenth of the progress, and the end. */
  const news = () => {
    if (phone || !supported) return "";
    if (!oriented) return t("lobes.no_orientation");
    if (ai.phase === "busy") return t(`lobes.${ai.progress.stage}`, { percent: Math.floor(percent / 10) * 10 });
    if (ai.phase === "done") return t("lobes.found");
    if (ai.phase === "nolungs") return t("lobes.nolungs");
    return ai.phase === "failed" ? t(failure(ai.code)) : "";
  };
  const body = () => {
    if (phone) return <p className="ct-note">{t("lobes.phone")}</p>;
    if (!oriented) return warn(t("lobes.no_orientation"));
    if (!supported)
      return (
        <>
          <Button disabled>{t("lobes.find")}</Button>
          {warn(t("lobes.unsupported"))}
        </>
      );
    switch (ai.phase) {
      case "off":
        return (
          <>
            <Button variant="primary" onClick={onFind}>
              {t("lobes.find")}
            </Button>
            <p className="ct-note">{t("lobes.intro")}</p>
          </>
        );
      case "busy":
        return (
          <>
            <b aria-hidden="true">{t(`lobes.${ai.progress.stage}`, { percent })}</b>
            <div className="bar" aria-hidden="true">
              <span style={{ width: `${percent}%` }} />
            </div>
            <Button onClick={onCancel}>{t("ct.cancel")}</Button>
          </>
        );
      case "done": {
        const every = parts.every(Boolean);
        return (
          <>
            <div className="ct-parts">
              {PARTS.map((part, i) => (
                <button key={part.id} type="button" className="ct-part" aria-pressed={parts[i]} onClick={() => onParts(parts.map((on, j) => (j === i ? !on : on)))}>
                  <span className="ct-swatch" aria-hidden="true" style={{ "--c": `rgb(${part.rgb.join(",")})` } as React.CSSProperties} />
                  {t(`lobes.${part.id}`)}
                </button>
              ))}
            </div>
            <Button onClick={() => onParts(parts.map(() => !every))}>{t(every ? "lobes.hide_all" : "lobes.show_all")}</Button>
            <p className="ct-note">{t("lobes.caution")}</p>
          </>
        );
      }
      case "nolungs":
        return warn(t("lobes.nolungs"));
      case "failed": {
        // trying again cannot make a scan smaller or a graphics card newer
        const again = ai.code !== "lobes_too_big" && ai.code !== "lobes_unsupported";
        return (
          <>
            {warn(t(failure(ai.code)))}
            {again && <Button onClick={onFind}>{t("retry")}</Button>}
          </>
        );
      }
    }
  };
  return (
    <div className="ct-group ct-ai">
      <h3>{t("lobes.title")}</h3>
      {body()}
      <p className="sr-only" role="status">
        {news()}
      </p>
    </div>
  );
}
