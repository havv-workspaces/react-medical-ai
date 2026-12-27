// The slice on the stage with its outline, and the panel beside it.
import { Button } from "@workspaces/shared";
import { ImageUp, Monitor } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { isSupportedImage, MAX_FILE_BYTES } from "../cxr/client";
import type { Lang, Translate } from "../i18n";
import { outline } from "../result/InfluenceOverlay";
import { CUT, marked, region } from "./image";
import { CLASS_COLOURS, TumourPanel, type TumourState } from "./TumourPanel";
import { sampleUrl, type Sample } from "./TumourSamples";
import type { TumourResponse } from "./types";
import "./tumour.css";

/** The side of the drawn picture, in canvas pixels. */
const DRAWN = 448;

interface Props {
  t: Translate;
  lang: Lang;
  /** The visitor's own picture, or the name of a shipped sample. */
  source: File | Sample;
  onAnother(): void;
}

export function TumourView({ t, lang, source, onAnother }: Props) {
  const picture = useRef<HTMLCanvasElement>(null);
  const marks = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<TumourState>({ phase: "busy" });

  useEffect(() => {
    let gone = false;
    let worker: Worker | null = null;
    const fail = (code: (TumourState & { phase: "failed" })["code"]) => !gone && setState({ phase: "failed", code });
    setState({ phase: "busy" });
    for (const canvas of [picture.current, marks.current]) canvas?.getContext("2d")?.clearRect(0, 0, DRAWN, DRAWN);
    void (async () => {
      let file: File;
      if (typeof source === "string") {
        const answer = await fetch(sampleUrl(source));
        if (!answer.ok) return fail("corrupt");
        file = new File([await answer.blob()], `${source}.jpg`, { type: "image/jpeg" });
      } else file = source;
      if (file.size > MAX_FILE_BYTES) return fail("file_too_large");
      if (!(await isSupportedImage(file))) return fail("unsupported_type");
      const bitmap = await createImageBitmap(file);
      if (!gone) {
        // the same square the model sees: nothing cropped, black around
        const side = Math.max(bitmap.width, bitmap.height);
        const scale = DRAWN / side;
        picture.current?.getContext("2d")?.drawImage(bitmap, ((side - bitmap.width) / 2) * scale, ((side - bitmap.height) / 2) * scale, bitmap.width * scale, bitmap.height * scale);
      }
      bitmap.close();
      if (gone) return;
      worker = new Worker(new URL("./tumour.worker.ts", import.meta.url), { type: "module" });
      worker.onerror = () => fail("inference_failed");
      worker.onmessage = ({ data }: MessageEvent<TumourResponse>) => {
        worker?.terminate();
        if (gone) return;
        if (data.type === "error") return fail(data.code);
        const top = marked(data.scores);
        if (top !== null) marks.current?.getContext("2d")?.putImageData(new ImageData(outline(region(data.maps[top]!, DRAWN), DRAWN, CLASS_COLOURS[top]!, CUT), DRAWN, DRAWN), 0, 0);
        setState({ phase: "done", scores: data.scores });
      };
      worker.postMessage({ file });
    })().catch(() => fail("corrupt"));
    return () => {
      gone = true;
      worker?.terminate();
    };
  }, [source]);

  return (
    <div className="bench">
      <div className="film">
        <div className="stage ct-stage">
          <div className="tumour-slice">
            <canvas ref={picture} width={DRAWN} height={DRAWN} role="img" aria-label={t("tumour.title")} />
            <canvas ref={marks} width={DRAWN} height={DRAWN} data-testid="tumour-outline" aria-hidden="true" />
          </div>
        </div>
        <p className="local">
          <Monitor size={20} aria-hidden="true" />
          <span>{t("local_only")}</span>
        </p>
      </div>
      <section className="ct-side">
        <TumourPanel t={t} lang={lang} state={state} sample={typeof source === "string" ? source : undefined} />
        <Button onClick={onAnother}>
          <ImageUp size={18} aria-hidden="true" /> {t("drop.another")}
        </Button>
      </section>
    </div>
  );
}
