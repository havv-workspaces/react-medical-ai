import { Button } from "@workspaces/shared";
import { FolderOpen, FileUp } from "lucide-react";
import { useRef } from "react";
import type { Translate } from "../i18n";
import { SAMPLES, type Sample } from "./samples";

export function Samples({ t, onSample, primary = false }: { t: Translate; onSample(s: Sample): void; primary?: boolean }) {
  return (
    <div className="ct-row">
      {SAMPLES.map((s, i) => (
        <Button key={s.id} variant={primary && i === 0 ? "primary" : undefined} onClick={() => onSample(s)}>
          {t(`ct.sample.${s.id}`)}
        </Button>
      ))}
    </div>
  );
}

interface Props {
  t: Translate;
  /** A touch device: the samples only, no files of the visitor's own. */
  phone: boolean;
  onFiles(files: File[]): void;
  onSample(s: Sample): void;
}

/** The invitation in the stage. */
export function CtEmpty({ t, phone, onFiles, onSample }: Props) {
  const folder = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  if (phone)
    return (
      <div className="ct-center">
        <b>{t("ct.samples")}</b>
        <Samples t={t} onSample={onSample} primary />
        <p>{t("ct.phone")}</p>
      </div>
    );
  const chosen = (e: { target: HTMLInputElement }) => {
    const list = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (list.length) onFiles(list);
  };
  return (
    <div className="ct-center">
      <b>{t("ct.drop")}</b>
      <p>{t("ct.hint")}</p>
      <div className="ct-row">
        <Button variant="primary" onClick={() => folder.current?.click()}>
          <FolderOpen size={18} aria-hidden="true" /> {t("ct.folder")}
        </Button>
        <Button onClick={() => files.current?.click()}>
          <FileUp size={18} aria-hidden="true" /> {t("ct.file")}
        </Button>
      </div>
      {/* not in React's types: a folder picker */}
      <input ref={folder} type="file" hidden tabIndex={-1} data-testid="ct-folder" onChange={chosen} {...{ webkitdirectory: "" }} />
      <input ref={files} type="file" multiple accept=".zip,.nii,.gz,.dcm" hidden tabIndex={-1} data-testid="ct-files" onChange={chosen} />
    </div>
  );
}
