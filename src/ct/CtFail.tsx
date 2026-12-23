import { Button } from "@workspaces/shared";
import { ImageUp, RotateCcw, TriangleAlert } from "lucide-react";
import type { Translate } from "../i18n";
import { retryable } from "./state";
import type { CtErrorCode } from "./types";

export function CtFail({ t, code, onRetry, onAnother }: { t: Translate; code: CtErrorCode; onRetry(): void; onAnother(): void }) {
  return (
    <div className="fail">
      <p role="alert">
        <TriangleAlert size={24} aria-hidden="true" />
        <span>{t(`error.${code}`)}</span>
      </p>
      <div>
        {retryable(code) && (
          <Button variant="primary" onClick={onRetry}>
            <RotateCcw size={18} aria-hidden="true" /> {t("retry")}
          </Button>
        )}
        <Button variant={retryable(code) ? undefined : "primary"} onClick={onAnother}>
          <ImageUp size={18} aria-hidden="true" /> {t("ct.another")}
        </Button>
      </div>
    </div>
  );
}
