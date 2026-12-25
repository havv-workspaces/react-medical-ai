// The low density share: offered once the lobes are found, asked about contrast first, then one number per lobe.
import { Button } from "@workspaces/shared";
import { TriangleAlert } from "lucide-react";
import type { Lang, Translate } from "../i18n";
import type { Laa } from "./laa";
import { PARTS } from "./view";

/** "plain": the visitor says the scan was made without contrast. "refused": with it, or not known. */
export type LaaStep = "off" | "ask" | "plain" | "refused";

interface Props {
  t: Translate;
  lang: Lang;
  step: LaaStep;
  /** Slices or pixels too coarse to measure. */
  thick: boolean;
  /** The app averaged voxels to make the scan fit, which lowers the share. */
  reduced: boolean;
  result: Laa | null;
  onStep(step: LaaStep): void;
}

export function LaaPanel({ t, lang, step, thick, reduced, result, onStep }: Props) {
  const percent = (n: number | null) => (n === null ? "–" : `${n.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);
  const warn = (text: string) => (
    <p className="ct-warn">
      <TriangleAlert size={18} aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
  const body = () => {
    if (thick) return warn(t("laa.thick"));
    if (reduced) return warn(t("laa.reduced"));
    if (step === "ask")
      return (
        <>
          <b>{t("laa.ask")}</b>
          <Button variant="primary" onClick={() => onStep("plain")}>
            {t("laa.plain")}
          </Button>
          <Button onClick={() => onStep("refused")}>{t("laa.contrast")}</Button>
          <Button onClick={() => onStep("refused")}>{t("laa.unknown")}</Button>
          <p className="ct-note">{t("laa.where")}</p>
        </>
      );
    if (step === "refused")
      return (
        <>
          {warn(t("laa.refused"))}
          <Button onClick={() => onStep("ask")}>{t("laa.again")}</Button>
        </>
      );
    if (step === "plain" && result)
      return (
        <>
          <table className="ct-laa">
            <tbody>
              {result.lobes.map((n, i) => (
                <tr key={PARTS[i]!.id}>
                  <th scope="row">{t(`lobes.${PARTS[i]!.id}`)}</th>
                  <td>{percent(n)}</td>
                </tr>
              ))}
              <tr className="ct-laa-all">
                <th scope="row">{t("laa.all")}</th>
                <td>{percent(result.all)}</td>
              </tr>
            </tbody>
          </table>
          <p className="ct-note">{t("laa.caution")}</p>
        </>
      );
    return (
      <>
        <Button variant="primary" onClick={() => onStep("ask")}>
          {t("laa.find")}
        </Button>
        <p className="ct-note">{t("laa.intro")}</p>
      </>
    );
  };
  return (
    <>
      <div className="ct-group ct-ai">
        <h3>{t("laa.title")}</h3>
        {body()}
      </div>
      <div className="ct-group ct-ai">
        <h3>{t("laa.other_title")}</h3>
        <p className="ct-note">{t("laa.other")}</p>
      </div>
    </>
  );
}
