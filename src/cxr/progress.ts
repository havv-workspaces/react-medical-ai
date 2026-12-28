import type { Translate } from "../i18n";
import type { CxrProgress } from "./types";

export function progressText(t: Translate, progress: CxrProgress): string {
  if (progress.stage !== "download") return t(`progress.${progress.stage}`);
  return t("progress.download", { percent: progress.total ? Math.round((progress.loaded * 100) / progress.total) : 0 });
}
