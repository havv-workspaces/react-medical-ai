// The bone X-ray section: one film, one score. The worker protocol, the queue and the states are the chest page's.
import { Button } from "@workspaces/shared";
import { ImageUp, Monitor, RotateCcw, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { DropZone } from "../components/DropZone";
import { anyKind, createCxrClient, forceWasm } from "../cxr/client";
import { progressText } from "../cxr/progress";
import { codeOf } from "../cxr/run";
import type { CxrErrorCode } from "../cxr/types";
import type { Lang, Translate } from "../i18n";
import { COLOURS, InfluenceOverlay } from "../result/InfluenceOverlay";
import { ReadOut } from "../result/ReadOut";
import { initialState, reducer, retryable } from "../state";
import { CUT, region } from "../tumour/image";
import { BonePanel } from "./BonePanel";
import "../ct/ct.css";

interface Props {
  t: Translate;
  lang: Lang;
  onViewing(viewing: boolean): void;
  onNeedGpu(): void;
  onGpuFree(): void;
}

const failure = (code: CxrErrorCode) => (code === "bad_aspect" || code === "wrong_kind" || code === "unsupported_type" ? (`bone.${code}` as const) : (`error.${code}` as const));

export default function BonePage({ t, lang, onViewing, onNeedGpu, onGpuFree }: Props) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [image, setImage] = useState<{ file: File; url: string } | null>(null);
  const jobs = useRef(0);
  const picker = useRef<{ pick(): void; focus(): void }>(null);
  const client = useMemo(() => createCxrClient(() => new Worker(new URL("./bone.worker.ts", import.meta.url), { type: "module" }), { forceWasm: forceWasm(), anyKind: anyKind() }), []);

  useEffect(
    () => () => {
      client.dispose();
      onViewing(false);
      onGpuFree();
    },
    [client],
  );
  useEffect(() => () => void (image && URL.revokeObjectURL(image.url)), [image]);
  useEffect(() => onViewing(state.phase !== "idle"), [state.phase]);

  const analyse = (file: File) => {
    const job = ++jobs.current;
    // the button that was pressed is about to be replaced: keep the keyboard in the viewer
    picker.current?.focus();
    onNeedGpu();
    dispatch({ type: "start", job });
    client.analyse(file, (progress) => dispatch({ type: "progress", job, progress })).then(
      (result) => dispatch({ type: "done", job, result }),
      (e: unknown) => {
        if (!(e instanceof DOMException && e.name === "AbortError")) dispatch({ type: "failed", job, code: codeOf(e) });
      },
    );
  };
  const onFile = (file: File) => {
    setImage({ file, url: URL.createObjectURL(file) });
    analyse(file);
  };
  const pick = () => picker.current?.pick();

  const result = state.phase === "done" ? state.result : null;
  const percent = state.phase === "working" && state.progress.stage === "download" && state.progress.total ? Math.round((state.progress.loaded * 100) / state.progress.total) : 0;
  const frame = result ? { aspectRatio: `${result.width} / ${result.height}`, width: `min(100%, calc(var(--stage-h) * ${result.width / result.height}))`, height: "auto" } : undefined;
  return (
    <div className="bench" data-testid="bone">
      <div className="film">
        <DropZone t={t} onFile={onFile} ref={picker} title={t("bone.drop")} hint={t("bone.hint")} accept="image/png,image/jpeg,image/webp">
          {state.phase === "error" ? (
            <div className="fail">
              <p role="alert">
                <TriangleAlert size={24} aria-hidden="true" />
                <span>{t(failure(state.code))}</span>
              </p>
              <div>
                {retryable(state.code) && image && (
                  <Button variant="primary" onClick={() => analyse(image.file)}>
                    <RotateCcw size={18} aria-hidden="true" /> {t("retry")}
                  </Button>
                )}
                <Button variant={retryable(state.code) ? undefined : "primary"} onClick={pick}>
                  <ImageUp size={18} aria-hidden="true" /> {t("drop.another")}
                </Button>
              </div>
            </div>
          ) : state.phase !== "idle" ? (
            <>
              {image && (
                <div className="frame" style={frame}>
                  <img src={image.url} alt={t("image.alt")} />
                  {result && state.shown.length > 0 && (
                    <InfluenceOverlay id={result.scores[0]!.id} colour={COLOURS[0]!} map={result.maps[0]!} crop={result.crop} width={result.width} height={result.height} region={region} edge={CUT} />
                  )}
                </div>
              )}
              {state.phase === "working" && (
                <div className="prog">
                  <p aria-hidden="true">{progressText(t, state.progress)}</p>
                  <Button onClick={pick}>
                    <ImageUp size={18} aria-hidden="true" /> {t("drop.another")}
                  </Button>
                  <div className="bar" aria-hidden="true" data-busy={state.progress.stage !== "download"}>
                    <span style={state.progress.stage === "download" ? { width: `${percent}%` } : undefined} />
                  </div>
                </div>
              )}
            </>
          ) : undefined}
        </DropZone>
        <p className="sr-only" role="status">
          {state.phase === "working" && progressText(t, state.progress)}
        </p>
        {result && <ReadOut t={t} lang={lang} score={result.scores[0]!} overlay={state.shown.length > 0} onOverlay={(on) => dispatch({ type: "overlay", on })} onPick={pick} />}
        <p className="local">
          <Monitor size={20} aria-hidden="true" />
          <span>{t("local_only")}</span>
        </p>
      </div>
      <BonePanel t={t} lang={lang} result={result} />
    </div>
  );
}
