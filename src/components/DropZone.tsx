import { ImageUp } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import type { Translate } from "../i18n";
import "./Stage.css";

interface Props {
  t: Translate;
  onFile: (file: File) => void;
  /** False while another section is shown: drops are still cancelled, nothing is taken. */
  active?: boolean;
  /** Lets a button outside the stage open the file picker, or hand the focus to the stage. */
  ref?: Ref<{ pick(): void; focus(): void }>;
  /** The invitation, where it is not the chest page's. */
  title?: string;
  hint?: string;
  accept?: string;
  /** What the stage shows once a file was chosen; without it, the invitation to choose one. */
  children?: ReactNode;
}

const ACCEPT = "image/png,image/jpeg,image/webp,.dcm,.dicom,application/dicom";
const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes("Files");

export function DropZone({ t, onFile, active = true, ref, title, hint, accept = ACCEPT, children }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const onFileRef = useRef(onFile);
  onFileRef.current = onFile;
  const activeRef = useRef(active);
  activeRef.current = active;
  useImperativeHandle(ref, () => ({ pick: () => input.current?.click(), focus: () => {
      // only to keep a place that exists: a mouse drop with nothing focused must not draw a ring
      if (document.activeElement !== document.body) stage.current?.focus({ preventScroll: true });
    } }), []);

  // Page-wide drop target: dropping anywhere analyses the file instead of navigating to it.
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setDragging(activeRef.current);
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
      if (file && activeRef.current) onFileRef.current(file);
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
    <div ref={stage} className="stage" tabIndex={-1} data-drag={dragging}>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        tabIndex={-1}
        data-testid="file-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
      {children ?? (
        <button type="button" className="drop" onClick={() => input.current?.click()}>
          <i />
          <i />
          <i />
          <i />
          <ImageUp size={32} aria-hidden="true" />
          <b>{title ?? t("drop.title")}</b>
          <span>{hint ?? t("drop.hint")}</span>
        </button>
      )}
      {dragging && <div className="dragmsg">{t("drop.active")}</div>}
    </div>
  );
}
