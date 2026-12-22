import { ScanLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Translate } from "../i18n";

interface Props {
  t: Translate;
  /** A smaller zone once an image is on screen. */
  compact: boolean;
  onFile: (file: File) => void;
}

const ACCEPT = "image/png,image/jpeg,image/webp";
const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes("Files");

export function DropZone({ t, compact, onFile }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const onFileRef = useRef(onFile);
  onFileRef.current = onFile;

  // Page-wide drop target: dropping anywhere analyses the file instead of navigating to it.
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setDragging(true);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const file = e.dataTransfer?.files[0];
      if (file) onFileRef.current(file);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  return (
    <div className="drop" data-dragging={dragging} data-compact={compact}>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        tabIndex={-1}
        data-testid="file-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
      <button type="button" className="drop__btn" onClick={() => input.current?.click()}>
        <ScanLine size={28} aria-hidden="true" />
        <span className="drop__title">{t(dragging ? "drop.active" : compact ? "drop.another" : "drop.title")}</span>
        <span className="drop__hint">{t("drop.hint")}</span>
      </button>
      <p className="note">{t("local_only")}</p>
    </div>
  );
}
