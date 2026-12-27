import { Button, Segmented, useTheme, useToast } from "@workspaces/shared";
import { registerServiceWorker } from "@workspaces/shared/sw";
import { Monitor, RotateCcw, ImageUp, TriangleAlert } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ComponentType } from "react";
import { Disclaimer } from "./components/Disclaimer";
import { DropZone } from "./components/DropZone";
import { Header } from "./components/Header";
import { createCxrClient, type CxrClient } from "./cxr/client";
import { codeOf } from "./cxr/run";
import type { CxrErrorCode, CxrProgress } from "./cxr/types";
import { ConfirmFilm } from "./film/ConfirmFilm";
import { createFilmOpener, isDicom } from "./film/open";
import { detectLang, findingName, makeT, saveLang, type Lang, type Translate } from "./i18n";
import { COLOURS, InfluenceOverlay } from "./result/InfluenceOverlay";
import { Layers } from "./result/Layers";
import { ReadOut } from "./result/ReadOut";
import { ResultPanel } from "./result/ResultPanel";
import { initialState, reducer, retryable } from "./state";

// its own chunk: the first paint does not wait for the chat
const ChatPanel = lazy(() => import("./chat/ChatPanel").then((m) => ({ default: m.ChatPanel })));

export type Mode = "xray" | "ct" | "brain";

/** The section is in the address (#ct, #brain), so that a reload and Back keep it. */
function useMode(): [Mode, (mode: Mode) => void] {
  const mode = useSyncExternalStore(
    (changed) => {
      addEventListener("hashchange", changed);
      return () => removeEventListener("hashchange", changed);
    },
    (): Mode => (location.hash === "#ct" ? "ct" : location.hash === "#brain" ? "brain" : "xray"),
    (): Mode => "xray",
  );
  return [mode, (next) => void (location.hash = next === "xray" ? "" : next)];
}

type CtPage = ComponentType<{ t: Translate; lang: Lang; onViewing(viewing: boolean): void; onNeedGpu(): void; onGpuFree(): void }>;

// On its own line: Vite wraps an import() together with a .then() written on it, and a stylesheet that fails to
// load would then reject past the handler
const loadCtPage = () => import("./ct/CtPage");
const loadBrainPage = () => import("./brain/BrainPage");

/** A section's code, fetched when the section is first opened. */
function useSection(load: () => Promise<{ default: CtPage }>, wanted: boolean) {
  const [page, setPage] = useState<CtPage | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!wanted || page) return;
    load().then(
      (m) => setPage(() => m.default),
      () => setFailed(true),
    );
  }, [wanted, page]);
  return { Page: page, failed };
}

const releaseGpu = () => client?.release();
const reclaimGpu = () => client?.reclaim();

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

/** A file the X-ray page refused that the CT section may open. */
const isScan = (code: CxrErrorCode, file: File | null) => code === "dicom_not_xray" || (code === "unsupported_type" && /\.(zip|nii|nii\.gz)$/i.test(file?.name ?? ""));

export default function App() {
  const [lang, setLang] = useState<Lang>(detectLang);
  const [theme, setTheme] = useTheme();
  const [state, dispatch] = useReducer(reducer, initialState);
  const [mode, setMode] = useMode();
  const ct = useSection(loadCtPage, mode === "ct");
  const brain = useSection(loadBrainPage, mode === "brain");
  const section = mode === "brain" ? brain : ct;
  const [viewing, setViewing] = useState(false);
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
      <Header t={t} lang={lang} mode={mode} theme={theme} onLang={onLang} onTheme={setTheme} />
      <Disclaimer t={t} />
      <main className="wrap">
        <div className="mode">
          <Segmented items={(["xray", "ct", "brain"] as const).map((value) => ({ value, label: t(`mode.${value}`), lang }))} value={mode} onChange={setMode} label={t("mode.label")} />
        </div>
        {mode !== "xray" &&
          (section.Page ? (
            <section.Page key={mode} t={t} lang={lang} onViewing={setViewing} onNeedGpu={releaseGpu} onGpuFree={reclaimGpu} />
          ) : !section.failed ? (
            <div className="bench">
              <div className="stage">
                <p className="note" role="status">
                  {t("ct.loading")}
                </p>
              </div>
            </div>
          ) : (
              <div className="bench">
                <div className="stage">
                  <div className="fail">
                    <p role="alert">
                      <TriangleAlert size={24} aria-hidden="true" />
                      <span>{t("error.ct_viewer_unavailable")}</span>
                    </p>
                    <div>
                      {/* a failed import stays failed in this document, and after a deploy the file names have changed */}
                      <Button variant="primary" onClick={() => location.reload()}>
                        <RotateCcw size={18} aria-hidden="true" /> {t("retry")}
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
          ))}
        {/* kept while the other section is shown, so that a result is still there on coming back */}
        <div className="bench" hidden={mode !== "xray"}>
          <div className="film">
            <DropZone t={t} onFile={onFile} active={mode === "xray"} ref={picker}>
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
                    {isScan(state.code, chosen) && (
                      <Button
                        onClick={() => {
                          // this button is about to be hidden with its section: the keyboard goes to the switch
                          document.querySelector<HTMLElement>(".mode button:nth-child(2)")?.focus();
                          setMode("ct");
                        }}
                      >
                        {t("ct.open_ct")}
                      </Button>
                    )}
                  </div>
                </div>
              ) : state.phase !== "idle" ? (
                <>
                  {image && (
                    <div className="frame" style={frame}>
                      <img src={image.url} alt={t("image.alt")} />
                      {result && state.shown.map((i) => <InfluenceOverlay key={i} id={result.scores[i]!.id} colour={COLOURS[i]!} map={result.maps[i]!} crop={result.crop} width={result.width} height={result.height} />)}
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
            {result && <ReadOut t={t} lang={lang} score={result.scores[state.selected]!} overlay={state.shown.includes(state.selected)} onOverlay={(on) => dispatch({ type: "overlay", on })} onPick={pick} />}
            {result && <Layers t={t} lang={lang} scores={result.scores} shown={state.shown} selected={state.selected} onToggle={(index) => dispatch({ type: "toggle", index })} />}
            <p className="local">
              <Monitor size={20} aria-hidden="true" />
              <span>{t("local_only")}</span>
            </p>
          </div>
          <ResultPanel t={t} lang={lang} result={result} selected={state.selected} onSelect={(index) => dispatch({ type: "select", index })} />
        </div>
        <Suspense fallback={null}>
          {mode !== "xray" ? (
            // Mun treats a scan on screen like a film being checked: no floating line over it
            <ChatPanel t={t} lang={lang} phase={viewing ? "confirm" : "idle"} findingId={undefined} ct={viewing ? "viewing" : mode === "brain" ? "brain" : "waiting"} />
          ) : (
            <ChatPanel t={t} lang={lang} phase={state.phase} errorCode={state.phase === "error" ? state.code : undefined} findingId={result?.scores[state.selected]?.id} />
          )}
        </Suspense>
      </main>
    </div>
  );
}
