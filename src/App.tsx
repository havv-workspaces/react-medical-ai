import { Button, useTheme, useToast } from "@workspaces/shared";
import { registerServiceWorker } from "@workspaces/shared/sw";
import { Monitor, RotateCcw, ImageUp, TriangleAlert } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Disclaimer } from "./components/Disclaimer";
import { DropZone } from "./components/DropZone";
import { Header } from "./components/Header";
import { createCxrClient, type CxrClient } from "./cxr/client";
import { codeOf } from "./cxr/run";
import type { CxrProgress } from "./cxr/types";
import { ConfirmFilm } from "./film/ConfirmFilm";
import { createFilmOpener, isDicom } from "./film/open";
import { detectLang, findingName, makeT, saveLang, type Lang, type Translate } from "./i18n";
import { InfluenceOverlay } from "./result/InfluenceOverlay";
import { ReadOut } from "./result/ReadOut";
import { ResultPanel } from "./result/ResultPanel";
import { initialState, reducer, retryable } from "./state";

// its own chunk: the first paint does not wait for the chat
const ChatPanel = lazy(() => import("./chat/ChatPanel").then((m) => ({ default: m.ChatPanel })));

// one worker for the page's life (module level: StrictMode's double effects must not close it)
let client: CxrClient | undefined;
const cxr = () => (client ??= createCxrClient(spawn, { forceWasm: forceWasm() }));

/** Only the e2e build reads `?backend=wasm`; the production build drops the branch. */
const forceWasm = () => import.meta.env.MODE === "e2e" && new URLSearchParams(location.search).get("backend") === "wasm";

const spawn = () => new Worker(new URL("./cxr/cxr.worker.ts", import.meta.url), { type: "module" });

const films = createFilmOpener(() => new Worker(new URL("./film/film.worker.ts", import.meta.url), { type: "module" }));

function progressText(t: Translate, progress: CxrProgress): string {
  if (progress.stage !== "download") return t(`progress.${progress.stage}`);
  return t("progress.download", { percent: progress.total ? Math.round((progress.loaded * 100) / progress.total) : 0 });
}

export default function App() {
  const [lang, setLang] = useState<Lang>(detectLang);
  const [theme, setTheme] = useTheme();
  const [state, dispatch] = useReducer(reducer, initialState);
  /** What the stage shows and the model reads; `derived`: the PNG this page made from a DICOM file. */
  const [image, setImage] = useState<{ file: File; url: string; derived: boolean } | null>(null);
  /** The file the visitor chose, for opening it again. */
  const [chosen, setChosen] = useState<File | null>(null);
  const toast = useToast();
  const jobs = useRef(0);
  const picker = useRef<{ pick(): void; focus(): void }>(null);
  const t = useMemo(() => makeT(lang), [lang]);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => registerServiceWorker(() => toast.show(tRef.current("pwa.updated")), import.meta.env.PROD), [toast]);
  useEffect(() => () => void (image && URL.revokeObjectURL(image.url)), [image]);

  const onLang = (next: Lang) => {
    saveLang(next);
    setLang(next);
  };
  // a new job: news of any earlier file is ignored from here on
  const begin = () => {
    // the button that was pressed is about to be replaced: keep the keyboard in the viewer
    picker.current?.focus();
    return ++jobs.current;
  };
  const failed = (job: number) => (e: unknown) => {
    if (e instanceof DOMException && e.name === "AbortError") return;
    dispatch({ type: "failed", job, code: codeOf(e) });
  };
  const show = (file: File, derived: boolean) => setImage({ file, url: URL.createObjectURL(file), derived });
  const analyse = (job: number, file: File, derived: boolean) => {
    dispatch({ type: "start", job });
    cxr()
      .analyse(file, (progress) => dispatch({ type: "progress", job, progress }), { derived })
      .then((result) => dispatch({ type: "done", job, result }), failed(job));
  };
  const open = (job: number, file: File) => {
    setImage(null);
    dispatch({ type: "start", job });
    dispatch({ type: "progress", job, progress: { stage: "open" } });
    films.open(file).then((film) => {
      if (job !== jobs.current) return;
      show(film.file, true);
      dispatch({ type: "opened", job, autoContrast: film.autoContrast });
      cxr().warm();
    }, failed(job));
  };
  const onFile = (file: File) => {
    const job = begin();
    films.dispose();
    // at once, before the file is read: the old question must not be answerable any more
    setImage(null);
    dispatch({ type: "start", job });
    void isDicom(file).then((dicom) => {
      if (job !== jobs.current) return;
      setChosen(file);
      if (dicom) return open(job, file);
      show(file, false);
      analyse(job, file, false);
    });
  };
  const retry = () => {
    if (state.phase !== "error" || !chosen) return;
    if (state.code === "decoder_unavailable") open(begin(), chosen);
    else if (image) analyse(begin(), image.file, image.derived);
  };

  const result = state.phase === "done" ? state.result : null;
  const percent = state.phase === "working" && state.progress.stage === "download" && state.progress.total ? Math.round((state.progress.loaded * 100) / state.progress.total) : 0;
  const pick = () => picker.current?.pick();
  const frame = result ? { aspectRatio: `${result.width} / ${result.height}`, width: `min(100%, calc(var(--stage-h) * ${result.width / result.height}))`, height: "auto" } : undefined;
  return (
    <div className="app">
      <Header t={t} lang={lang} theme={theme} onLang={onLang} onTheme={setTheme} />
      <Disclaimer t={t} />
      <main className="wrap">
        <div className="bench">
          <div className="film">
            <DropZone t={t} onFile={onFile} ref={picker}>
              {state.phase === "error" ? (
                <div className="fail">
                  <p role="alert">
                    <TriangleAlert size={24} aria-hidden="true" />
                    <span>{t(`error.${state.code}`)}</span>
                  </p>
                  <div>
                    {retryable(state.code) && (
                      <Button variant="primary" onClick={retry}>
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
                      {result && state.overlay && <InfluenceOverlay map={result.maps[state.selected]!} crop={result.crop} width={result.width} height={result.height} />}
                    </div>
                  )}
                  {state.phase === "working" && (
                    <div className="prog">
                      {/* the status line below says the same to screen readers */}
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
            {state.phase === "confirm" && image && <ConfirmFilm key={image.url} t={t} autoContrast={state.autoContrast} onYes={() => analyse(begin(), image.file, true)} onNo={pick} />}
            <p className="sr-only" role="status">
              {state.phase === "working" && progressText(t, state.progress)}
            </p>
            {result && <ReadOut t={t} lang={lang} score={result.scores[state.selected]!} overlay={state.overlay} onOverlay={(on) => dispatch({ type: "overlay", on })} onPick={pick} />}
            <p className="local">
              <Monitor size={20} aria-hidden="true" />
              <span>{t("local_only")}</span>
            </p>
          </div>
          <ResultPanel t={t} lang={lang} result={result} selected={state.selected} onSelect={(index) => dispatch({ type: "select", index })} />
        </div>
        <Suspense fallback={null}>
          <ChatPanel t={t} lang={lang} phase={state.phase} errorCode={state.phase === "error" ? state.code : undefined} findingId={result?.scores[state.selected]?.id} />
        </Suspense>
      </main>
    </div>
  );
}
