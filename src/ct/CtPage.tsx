// The CT and MRI section. Its own chunk: an X-ray visit never fetches it, the viewer or the converter.
import { filesFromDataTransfer } from "@niivue/dcm2niix";
import { Button } from "@workspaces/shared";
import { ImageUp, Monitor, RotateCcw, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { Lang, Translate } from "../i18n";
import { findAirway } from "../airway/client";
import { isThick } from "../airway/grid";
import { codeOf as airwayCodeOf } from "../airway/run";
import type { AirwayProgress } from "../airway/types";
import { findLobes, lobesSupported } from "../lobes/client";
import { rasView } from "../lobes/grid";
import { codeOf } from "../lobes/run";
import type { Labels } from "../lobes/grid";
import type { LobesProgress } from "../lobes/types";
import "./ct.css";
import { AirwayPanel } from "./AirwayPanel";
import { CtControls } from "./CtControls";
import { CtEmpty, Samples } from "./CtEmpty";
import { CtFail } from "./CtFail";
import { CtStage } from "./CtStage";
import { measureLaa, tooThick } from "./laa";
import { LaaPanel, type LaaStep } from "./LaaPanel";
import { LobesPanel } from "./LobesPanel";
import { createCtLoader } from "./load";
import type { Sample } from "./samples";
import { max3dTexture } from "./scene";
import { SeriesPicker } from "./SeriesPicker";
import { initialCt, reducer, type Ai, type Tree } from "./state";
import { CT_ERROR_CODES, PLANES_COMPUTER, SMALL, type CtErrorCode, type Limits, type SeriesChoice, type Step, type Volume } from "./types";

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = matchMedia(query);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => matchMedia(query).matches,
    () => false,
  );
}

type Result = { type: "choose"; series: SeriesChoice[] } | { type: "volume"; volume: Volume; sample?: Sample };

interface Props {
  t: Translate;
  lang: Lang;
  /** A scan is on screen, or no longer: Mun keeps quiet over it. */
  onViewing(viewing: boolean): void;
  /** The lobe model is about to take the graphics card: whoever else holds it lets go. */
  onNeedGpu(): void;
  /** The lobe search is over, however it ended. */
  onGpuFree(): void;
}

export default function CtPage({ t, lang, onViewing, onNeedGpu, onGpuFree }: Props) {
  /** A touch device opens the samples only: no files of the visitor's own. */
  const phone = useMedia("(pointer: coarse)");
  const narrow = useMedia("(max-width: 799px)");
  const [state, dispatch] = useReducer(reducer, initialCt);
  const [loader] = useState(() => createCtLoader());
  const texture = useMemo(max3dTexture, []);
  const jobs = useRef(0);
  /** The last thing asked for, to try again. */
  const again = useRef<() => void>(() => undefined);
  const stage = useRef<HTMLDivElement>(null);
  /** The DICOM reader was already tried again once. */
  const retried = useRef(false);
  const [dragging, setDragging] = useState(false);
  /** The lobe search in hand. */
  const search = useRef<AbortController | null>(null);
  const [canFind, setCanFind] = useState(true);
  /** The airway search in hand. */
  const airway = useRef<AbortController | null>(null);
  const stopWork = () => {
    search.current?.abort();
    airway.current?.abort();
  };
  useEffect(() => void lobesSupported().then(setCanFind), []);
  // leaving the section ends the work in hand, a folder still being walked included
  useEffect(
    () => () => {
      jobs.current++;
      search.current?.abort();
      airway.current?.abort();
      loader.cancel();
    },
    [loader],
  );

  function begin(first: Step["step"], repeat: () => void, work: (limits: Limits, on: (s: Step) => void) => Promise<Result>) {
    again.current = repeat;
    stopWork();
    const job = ++jobs.current;
    dispatch({ type: "start", job, step: first });
    // the button that was pressed is about to be replaced: keep the keyboard in the viewer
    if (document.activeElement !== document.body) stage.current?.focus({ preventScroll: true });
    if (texture === null) return dispatch({ type: "failed", job, code: "ct_no_webgl" });
    const limits: Limits = { voxels: phone ? SMALL : PLANES_COMPUTER, axis: texture };
    work(limits, (step) => dispatch({ type: "step", job, step })).then(
      (result) => {
        if (result.type === "choose") dispatch({ type: "choose", job, series: result.series });
        else dispatch({ type: "ready", job, volume: result.volume, sample: result.sample, narrow });
      },
      (e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        dispatch({ type: "failed", job, code: CT_ERROR_CODES.find((c) => e instanceof Error && e.message === c) ?? "ct_corrupt" });
      },
    );
  }

  const openFiles = (files: File[]) => begin("list", () => openFiles(files), (limits, on) => loader.open(files, limits, on));
  const pick = (crc: string) => begin("convert", () => pick(crc), async (limits, on) => ({ type: "volume", volume: await loader.pick(crc, limits, on) }));
  const openSample = (sample: Sample) =>
    begin(
      "download",
      () => openSample(sample),
      async (limits, on) => ({ type: "volume", volume: await loader.sample(phone ? sample.asset.phone : sample.asset.computer, limits, on), sample }),
    );
  const retry = (code: CtErrorCode) => {
    // its workers are files with the build's names: after a deploy they are gone, and only a reload finds the new
    if (code === "ct_reader_unavailable") {
      if (retried.current) return location.reload();
      retried.current = true;
    }
    again.current();
  };
  const reset = () => {
    stopWork();
    loader.cancel();
    dispatch({ type: "reset", job: ++jobs.current });
    stage.current?.focus({ preventScroll: true });
  };

  /** A dropped folder takes a while to walk: it is a job from the drop on, so that a later choice wins. */
  function openDropped(items: DataTransferItemList, plain: File[]) {
    stopWork();
    loader.cancel();
    const job = ++jobs.current;
    dispatch({ type: "start", job, step: "list" });
    filesFromDataTransfer(items).then(
      (walked) => {
        if (job !== jobs.current) return;
        const list = walked.length ? walked : plain;
        if (list.length) openFiles(list);
        else dispatch({ type: "failed", job, code: "ct_no_images" });
      },
      () => job === jobs.current && dispatch({ type: "failed", job, code: "ct_corrupt" }),
    );
  }
  const dropped = useRef(openDropped);
  dropped.current = openDropped;
  // a drop anywhere on the page, folders included
  useEffect(() => {
    let depth = 0;
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      depth++;
      if (!phone) setDragging(true);
    };
    const over = (e: DragEvent) => files(e) && e.preventDefault();
    const leave = (e: DragEvent) => {
      if (files(e) && (depth = Math.max(0, depth - 1)) === 0) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      if (phone) return;
      // both must be read now, while the event is being handled
      dropped.current(e.dataTransfer!.items, Array.from(e.dataTransfer!.files));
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
  }, [phone]);

  const volume = state.phase === "ready" ? state.volume : null;
  // the e2e build only: lets a test run the lobe model on the planes on screen
  useEffect(() => {
    if (import.meta.env.MODE !== "e2e" || !volume) return;
    (window as { __lobes?: unknown }).__lobes = { find: findLobes, planes: volume.planes };
    return () => void delete (window as { __lobes?: unknown }).__lobes;
  }, [volume]);
  useEffect(() => {
    onViewing(volume !== null);
    return () => onViewing(false);
  }, [volume, onViewing]);
  useEffect(() => {
    // only for someone still at the viewer: not while they type to Mun
    const at = document.activeElement;
    if (volume && (!at || at === document.body || stage.current?.contains(at))) stage.current?.querySelector<HTMLElement>(".ct-host")?.focus({ preventScroll: true });
  }, [volume]);

  /** The button that was pressed is about to be replaced: keep the keyboard in the viewer. */
  function keepFocus() {
    if (document.activeElement !== document.body) stage.current?.focus({ preventScroll: true });
  }
  /** A file that does not say which way it lies would have its left and right guessed: no lobes are named for it. */
  const oriented = !volume?.notices.includes("no_orientation");
  function find() {
    if (!volume || !oriented) return;
    stopWork();
    const controller = (search.current = new AbortController());
    const job = jobs.current;
    let shown = "";
    const on = (progress: LobesProgress) => {
      // a download reports every chunk: only a new whole percent is news
      const key = `${progress.stage} ${Math.floor(progress.fraction * 100)}`;
      if (key === shown || controller.signal.aborted) return;
      shown = key;
      dispatch({ type: "ai", job, ai: { phase: "busy", progress } });
    };
    keepFocus();
    on({ stage: "download", fraction: 0 });
    const ended = (ai: Ai) => {
      if (controller.signal.aborted) return;
      // Cancel goes away with the run: a keyboard on it stays in the viewer
      if (document.activeElement?.closest(".ct-ai")) stage.current?.focus({ preventScroll: true });
      dispatch({ type: "ai", job, ai });
    };
    findLobes(volume.planes, {
      on,
      signal: controller.signal,
      // the viewer is not drawn while the model runs: the two together do not fit
      beforeRun: async () => {
        onNeedGpu();
        on({ stage: "run", fraction: 0 });
        await new Promise((done) => setTimeout(done, 100));
      },
    })
      .then(
        (labels) => ended(labels ? { phase: "done", labels } : { phase: "nolungs" }),
        (e: unknown) => ended({ phase: "failed", code: codeOf(e) }),
      )
      .finally(onGpuFree);
  }
  const stopSearch = () => {
    keepFocus();
    search.current?.abort();
    dispatch({ type: "ai", job: jobs.current, ai: { phase: "off" } });
  };
  const ai = state.phase === "ready" ? state.ai : null;
  const running = ai?.phase === "busy" && ai.progress.stage === "run";
  const tree = state.phase === "ready" ? state.tree : null;
  const drawing = tree?.phase === "busy" && tree.progress.stage === "run";
  const thick = useMemo(() => {
    try {
      return !!volume && volume.kind === "ct" && isThick(rasView(volume.planes));
    } catch {
      return false; // the search itself will say what is wrong with the file
    }
  }, [volume]);
  function findTree() {
    if (state.phase !== "ready" || state.ai.phase !== "done") return;
    airway.current?.abort();
    const controller = (airway.current = new AbortController());
    const job = jobs.current;
    let shown = "";
    const say = (next: Tree) => dispatch({ type: "tree", job, tree: next });
    const on = (progress: AirwayProgress) => {
      const key = `${progress.stage} ${Math.floor(progress.fraction * 100)}`;
      if (key === shown || controller.signal.aborted) return;
      shown = key;
      say({ phase: "busy", progress });
    };
    keepFocus();
    on({ stage: "download", fraction: 0 });
    const ended = (next: Tree) => {
      if (controller.signal.aborted) return;
      // Cancel goes away with the run: a keyboard on it stays in the viewer. The lobe switches stay, and so does it there
      if (document.activeElement?.closest(".ct-tree")) stage.current?.focus({ preventScroll: true });
      say(next);
    };
    findAirway(state.volume.planes, state.ai.labels.solid, {
      on,
      signal: controller.signal,
      // the viewer is closed first, and its memory is back only after a moment
      beforeRun: async () => {
        onNeedGpu();
        on({ stage: "run", fraction: 0 });
        await new Promise((done) => setTimeout(done, 2500));
      },
    })
      .then(
        (result) => ended(result ? { phase: "done", result, shown: true } : { phase: "none" }),
        (e: unknown) => ended({ phase: "failed", code: airwayCodeOf(e) }),
      )
      .finally(onGpuFree);
  }
  const stopTree = () => {
    keepFocus();
    airway.current?.abort();
    dispatch({ type: "tree", job: jobs.current, tree: { phase: "off" } });
  };
  /** The answer about contrast holds for the lobes it was given over: another scan or search asks again. */
  const [asked, setAsked] = useState<{ labels: Labels; step: LaaStep }>();
  const found = state.phase === "ready" && state.ai.phase === "done" ? state.ai.labels : null;
  const laaStep: LaaStep = found && asked?.labels === found ? asked.step : "off";
  const coarse = useMemo(() => !!volume && !!found && tooThick(rasView(volume.planes)), [volume, found]);
  const reduced = !!volume?.notices.includes("reduced");
  const laa = useMemo(() => (volume && found && !coarse && !reduced && laaStep === "plain" ? measureLaa(rasView(volume.planes), found.planes) : null), [volume, found, coarse, reduced, laaStep]);
  const settling = state.phase === "ready" ? state.settling : 0;
  useEffect(() => {
    if (!settling) return;
    const timer = setTimeout(() => dispatch({ type: "settled", job: jobs.current }), 2500);
    return () => clearTimeout(timer);
  }, [settling]);

  const progress = (step: Step) => t(`ct.step.${step.step}`) + (step.fraction === undefined ? "" : ` ${Math.floor(step.fraction * 100)}%`);
  // for screen readers: every tenth is enough
  const spoken = (step: Step) => t(`ct.step.${step.step}`) + (step.fraction === undefined ? "" : ` ${Math.floor(step.fraction * 10) * 10}%`);
  // a window narrowed while "all four" was chosen
  const controls = state.phase === "ready" ? { ...state.controls, view: narrow && state.controls.view === "all" ? ("axial" as const) : state.controls.view } : null;

  return (
    <div className="bench">
      <div className="film">
        <div ref={stage} className="stage ct-stage" tabIndex={-1} data-drag={dragging}>
          {state.phase === "idle" && <CtEmpty t={t} phone={phone} onFiles={openFiles} onSample={openSample} />}
          {state.phase === "loading" && (
            <div className="ct-center">
              {/* the status line below says the same to screen readers */}
              <b aria-hidden="true">{progress(state.step)}</b>
              <div className="bar" aria-hidden="true" data-busy={state.step.fraction === undefined}>
                <span style={state.step.fraction === undefined ? undefined : { width: `${state.step.fraction * 100}%` }} />
              </div>
              <Button onClick={reset}>{t("ct.cancel")}</Button>
            </div>
          )}
          {state.phase === "choose" && <SeriesPicker t={t} series={state.series} onPick={pick} onCancel={reset} />}
          {state.phase === "error" && <CtFail t={t} code={state.code} onRetry={() => retry(state.code)} onAnother={reset} />}
          {state.phase === "lost" && (
            <div className="fail">
              <p role="alert">
                <TriangleAlert size={24} aria-hidden="true" />
                <span>{t("ct.lost")}</span>
              </p>
              <div>
                <Button variant="primary" onClick={() => dispatch({ type: "redraw" })}>
                  <RotateCcw size={18} aria-hidden="true" /> {t("ct.redraw")}
                </Button>
                {/* a scan too big for the graphics memory is lost again at every redraw */}
                <Button onClick={reset}>
                  <ImageUp size={18} aria-hidden="true" /> {t("ct.another")}
                </Button>
              </div>
            </div>
          )}
          {(running || drawing || settling > 0) && (
            <div className="ct-center">
              <b>{t(running ? "lobes.cover" : drawing ? "airway.cover" : "lobes.reopen")}</b>
              {(running || drawing) && <p>{t("lobes.cover_note")}</p>}
            </div>
          )}
          {state.phase === "ready" && controls && !running && !drawing && !settling && (
            <CtStage
              labels={state.ai.phase === "done" ? state.ai.labels : null}
              parts={state.parts}
              airway={state.tree.phase === "done" && state.tree.shown ? state.tree.result : null}
              onAirwayFailed={() => dispatch({ type: "tree", job: state.job, tree: { phase: "failed", code: "airway_failed" } })}
              onLabelsFailed={() => dispatch({ type: "ai", job: state.job, ai: { phase: "failed", code: "lobes_failed" } })}
              t={t}
              volume={state.volume}
              view={controls.view}
              win={controls.win}
              look={controls.look}
              turn={controls.turn}
              cut={controls.cut}
              slices={controls.slices}
              onSlices={(slices) => dispatch({ type: "set", patch: { slices } })}
              onTurn={(turn) => dispatch({ type: "set", patch: { turn } })}
              onLost={() => dispatch({ type: "lost" })}
            />
          )}
          {dragging && <div className="dragmsg">{t("ct.drop_active")}</div>}
        </div>
        <p className="sr-only" role="status">
          {state.phase === "loading" && spoken(state.step)}
        </p>
        <p className="local">
          <Monitor size={20} aria-hidden="true" />
          <span>{t("local_only")}</span>
        </p>
      </div>
      <section className="ct-side">
        {state.phase === "ready" && controls ? (
          <>
          {state.volume.kind === "ct" && (
            <>
              <LobesPanel t={t} ai={state.ai} parts={state.parts} phone={phone} supported={canFind} oriented={oriented} onFind={find} onCancel={stopSearch} onParts={(parts) => dispatch({ type: "parts", parts })} />
              {found && !phone && <LaaPanel t={t} lang={lang} step={laaStep} thick={coarse} reduced={reduced} result={laa} onStep={(step) => setAsked({ labels: found, step })} />}
              <AirwayPanel
                t={t}
                tree={state.tree}
                lobes={state.ai.phase === "done"}
                phone={phone}
                thick={thick}
                onFind={findTree}
                onCancel={stopTree}
                onShown={(shown) => state.tree.phase === "done" && dispatch({ type: "tree", job: state.job, tree: { ...state.tree, shown } })}
              />
            </>
          )}
          <CtControls
            lobes={state.ai.phase === "done"}
            t={t}
            lang={lang}
            volume={state.volume}
            controls={controls}
            narrow={narrow}
            sample={state.sample}
            onChange={(patch) => dispatch({ type: "set", patch })}
            onAnother={reset}
          />
          </>
        ) : (
          <>
            {state.phase === "idle" && !phone && (
              <>
                <h2>{t("ct.samples")}</h2>
                <Samples t={t} onSample={openSample} />
              </>
            )}
            <p className="ct-note">{t("ct.no_ai")}</p>
          </>
        )}
      </section>
    </div>
  );
}
