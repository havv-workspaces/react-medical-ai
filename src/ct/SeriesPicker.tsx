import { Button } from "@workspaces/shared";
import type { Translate } from "../i18n";
import type { SeriesChoice } from "./types";

/** Kind and size only: a series description is a tag, and tags are not shown. */
export function SeriesPicker({ t, series, onPick, onCancel }: { t: Translate; series: SeriesChoice[]; onPick(crc: string): void; onCancel(): void }) {
  return (
    <div className="ct-center">
      <b>{t("ct.choose")}</b>
      <div className="ct-series">
        {series.map((s, i) => (
          <Button key={s.crc} variant={i === 0 ? "primary" : undefined} onClick={() => onPick(s.crc)}>
            {t("ct.series", { kind: s.kind, images: s.images, columns: s.columns, rows: s.rows })}
          </Button>
        ))}
      </div>
      <Button onClick={onCancel}>{t("ct.cancel")}</Button>
    </div>
  );
}
