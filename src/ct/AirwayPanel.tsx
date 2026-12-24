// The airway tree: offered once the lobes are found. Its button, its progress, and one switch for what it drew.
import { Button } from "@workspaces/shared";
import { TriangleAlert } from "lucide-react";
import type { AirwayError } from "../airway/types";
import type { Translate } from "../i18n";
import type { Tree } from "./state";
import { AIRWAY_RGB } from "./view";

interface Props {
  t: Translate;
  tree: Tree;
  /** The lobes are found: their labels say where to look. */
  lobes: boolean;
  /** A touch device: the models are for computers. */
  phone: boolean;
  /** Slices so thick that many branches are lost. */
  thick: boolean;
  onFind(): void;
  onCancel(): void;
  onShown(shown: boolean): void;
}

const FAILURE: Record<AirwayError, Parameters<Translate>[0]> = {
  airway_memory: "airway.memory",
  airway_too_big: "airway.too_big",
  airway_failed: "lobes.failed",
  airway_unavailable: "lobes.unavailable",
  airway_unsupported: "lobes.unsupported",
  model_unavailable: "lobes.download_failed",
  model_corrupt: "lobes.download_failed",
};

export function AirwayPanel({ t, tree, lobes, phone, thick, onFind, onCancel, onShown }: Props) {
  if (!lobes || phone) return null;
  const percent = tree.phase === "busy" ? Math.floor(tree.progress.fraction * 100) : 0;
  const step = (stage: "download" | "wait" | "run", p: number) => t(stage === "run" ? "airway.run" : `lobes.${stage}`, { percent: p });
  const warn = (text: string) => (
    <p className="ct-warn">
      <TriangleAlert size={18} aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
  /** What a screen reader hears, from one region that is always there: every tenth of the progress, and the end. */
  const news = () => {
    if (tree.phase === "busy") return step(tree.progress.stage, Math.floor(percent / 10) * 10);
    if (tree.phase === "done") return t("airway.found");
    if (tree.phase === "none") return t("airway.none");
    return tree.phase === "failed" ? t(FAILURE[tree.code]) : "";
  };
  const body = () => {
    switch (tree.phase) {
      case "off":
        return (
          <>
            <Button variant="primary" onClick={onFind}>
              {t("airway.find")}
            </Button>
            <p className="ct-note">{t("airway.intro")}</p>
            {thick && warn(t("airway.thick"))}
          </>
        );
      case "busy":
        return (
          <>
            <b aria-hidden="true">{step(tree.progress.stage, percent)}</b>
            <div className="bar" aria-hidden="true">
              <span style={{ width: `${percent}%` }} />
            </div>
            <Button onClick={onCancel}>{t("ct.cancel")}</Button>
          </>
        );
      case "done":
        return (
          <>
            <div className="ct-parts">
              <button type="button" className="ct-part" aria-pressed={tree.shown} onClick={() => onShown(!tree.shown)}>
                <span className="ct-swatch ct-swatch--pale" aria-hidden="true" style={{ "--c": `rgb(${AIRWAY_RGB.join(",")})` } as React.CSSProperties} />
                {t("airway.title")}
              </button>
            </div>
            <p className="ct-note">{t("airway.caution")}</p>
            {tree.result.thick && warn(t("airway.thick"))}
          </>
        );
      case "none":
        return warn(t("airway.none"));
      case "failed": {
        // trying again cannot make a scan smaller or a graphics card newer
        const again = tree.code !== "airway_too_big" && tree.code !== "airway_unsupported";
        return (
          <>
            {warn(t(FAILURE[tree.code]))}
            {again && <Button onClick={onFind}>{t("retry")}</Button>}
          </>
        );
      }
    }
  };
  return (
    <div className="ct-group ct-ai">
      <h3>{t("airway.title")}</h3>
      {body()}
      <p className="sr-only" role="status">
        {news()}
      </p>
    </div>
  );
}
