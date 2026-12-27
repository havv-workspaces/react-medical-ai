// The brain MRI section. Its own chunk: the other sections never fetch it, the viewer or the converter.
import { Button, Segmented } from "@workspaces/shared";
import { FileUp, ImageUp, Monitor, RotateCcw, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CtControls } from "../ct/CtControls";
import "../ct/ct.css";
import { CtStage } from "../ct/CtStage";
import { createCtLoader } from "../ct/load";
import { max3dTexture } from "../ct/scene";
import { startControls, type Controls } from "../ct/state";
import { CT_ERROR_CODES, PLANES_COMPUTER, type CtErrorCode, type Volume } from "../ct/types";
import type { Lang, Translate } from "../i18n";
import { lobesSupported } from "../lobes/client";
import { rasView } from "../lobes/grid";
import { BrainPanel, failureText, type Ai } from "./BrainPanel";
import { findTumour } from "./client";
import { checkNotices, checkScans, SEQUENCES, type Sequence } from "./grid";
import { TumourSamples, type Sample } from "../tumour/TumourSamples";
import { TumourView } from "../tumour/TumourView";
import { codeOf } from "./run";
import { showing } from "./show";
import type { BrainError, BrainProgress, BrainResult } from "./types";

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

/** In the order a visitor knows them. */
const SLOTS: readonly Sequence[] = ["t1", "t1c", "t2", "flair"];

type State =
  | { phase: "empty"; error?: CtErrorCode | BrainError }
  | { phase: "reading" }
  /** `volumes` in the model's order. */
  | { phase: "ready"; volumes: Volume[]; sample: boolean };

interface Props {
  t: Translate;
  lang: Lang;
  onViewing(viewing: boolean): void;
  onNeedGpu(): void;
  onGpuFree(): void;
}

export default function BrainPage({ t, lang, onViewing, onNeedGpu, onGpuFree }: Props) {
  const phone = useMedia("(pointer: coarse)");
  const narrow = useMedia("(max-width: 799px)");
  const [loader] = useState(() => createCtLoader());
  const texture = useMemo(max3dTexture, []);
  const [state, setState] = useState<State>({ phase: "empty" });
  const [files, setFiles] = useState<Partial<Record<Sequence, File>>>({});
  const [ai, setAi] = useState<Ai>({ phase: "off" });
  const [result, setResult] = useState<BrainResult | null>(null);
  const [controls, setControls] = useState<Controls | null>(null);
  const [channel, setChannel] = useState<Sequence>("t1c");
  const [parts, setParts] = useState([true, true, true, true, true, true]);
  const [supported, setSupported] = useState(true);
  /** One T1 slice, asked for its tumour type: its own view, in place of the four scans. */
  const [slice, setSlice] = useState<File | Sample | null>(null);
  const [lost, setLost] = useState(false);
  /** The viewer stays closed a moment after a run: the card's memory comes back late. */
  const [settling, setSettling] = useState(false);
  const jobs = useRef(0);
  const search = useRef<AbortController | null>(null);

  useEffect(() => void lobesSupported().then(setSupported), []);
  useEffect(
    () => () => {
      jobs.current++;
      search.current?.abort();
      loader.cancel();
    },
    [loader],
  );
  // a file dropped on the page must not be opened by the browser in its place
  useEffect(() => {
    const stay = (e: DragEvent) => e.dataTransfer?.types.includes("Files") && e.preventDefault();
    addEventListener("dragover", stay);
    addEventListener("drop", stay);
    return () => {
      removeEventListener("dragover", stay);
      removeEventListener("drop", stay);
    };
  }, []);
  useEffect(() => {
    onViewing(state.phase === "ready");
    return () => onViewing(false);
  }, [state.phase, onViewing]);
  useEffect(() => {
    if (!settling) return;
    const timer = setTimeout(() => setSettling(false), 2500);
    return () => clearTimeout(timer);
  }, [settling]);

  const clear = () => {
    search.current?.abort();
    loader.cancel();
    setAi({ phase: "off" });
    setResult(null);
    setLost(false);
    setSettling(false);
    setParts([true, true, true, true, true, true]);
  };
  const reset = () => {
    jobs.current++;
    clear();
    setFiles({});
    setState({ phase: "empty" });
  };

  /** One scan after another: the loader takes one job at a time. */
  async function read(sample: boolean, get: (sequence: Sequence) => Promise<Volume>) {
    clear();
    const job = ++jobs.current;
    setState({ phase: "reading" });
    try {
      if (texture === null) throw new Error("ct_no_webgl");
      const volumes: Volume[] = [];
      for (const sequence of SEQUENCES) {
        volumes.push(await get(sequence));
        if (job !== jobs.current) return;
      }
      checkNotices(volumes);
      checkScans(volumes.map((v) => rasView(v.planes)));
      setChannel("t1c");
      setControls({ ...startControls(volumes[0]!, narrow), view: "axial" });
      setState({ phase: "ready", volumes, sample });
    } catch (e) {
      if (job !== jobs.current || (e instanceof DOMException && e.name === "AbortError")) return;
      const code = CT_ERROR_CODES.find((c) => e instanceof Error && e.message === c);
      setState({ phase: "empty", error: code ?? codeOf(e) });
    }
  }
  const limits = { voxels: PLANES_COMPUTER, axis: texture ?? 0 };
  const openSample = () => read(true, (sequence) => loader.sample(`brain-${sequence}`, limits, () => undefined, "mr"));
  const openFiles = (chosen: Record<Sequence, File>) =>
    read(false, async (sequence) => {
      const opened = await loader.open([chosen[sequence]], limits, () => undefined);
      if (opened.type !== "volume") throw new Error("ct_corrupt");
      return opened.volume;
    });
  const choose = (sequence: Sequence, file: File | undefined) => {
    if (!file) return;
    const next = { ...files, [sequence]: file };
    setFiles(next);
    if (SLOTS.every((s) => next[s])) void openFiles(next as Record<Sequence, File>);
  };

  function find() {
    if (state.phase !== "ready") return;
    search.current?.abort();
    const controller = (search.current = new AbortController());
    const job = jobs.current;
    let shown = "";
    let ran = false;
    const on = (progress: BrainProgress) => {
      const key = `${progress.stage} ${Math.floor(progress.fraction * 100)}`;
      if (key === shown || controller.signal.aborted) return;
      shown = key;
      setAi({ phase: "busy", progress });
    };
    setResult(null);
    on({ stage: "download", fraction: 0 });
    findTumour(
      state.volumes.map((v) => v.planes),
      {
        on,
        signal: controller.signal,
        beforeRun: async () => {
          ran = true;
          onNeedGpu();
          on({ stage: "run", fraction: 0 });
          await new Promise((done) => setTimeout(done, 2500));
        },
      },
    )
      .then(
        (found) => {
          if (controller.signal.aborted || job !== jobs.current) return;
          setResult(found);
          setAi({ phase: "done", ml: found.ml });
          // open on the slice with the most marked
          const { slice } = found;
          if (slice !== null) setControls((c) => c && (c.slices ? { ...c, slices: { ...c.slices, axial: { ...c.slices.axial, slice } } } : c));
        },
        (e: unknown) => {
          if (controller.signal.aborted || job !== jobs.current) return;
          setAi({ phase: "failed", code: codeOf(e) });
        },
      )
      .finally(() => {
        if (ran) setSettling(true);
        onGpuFree();
      });
  }
  const stop = () => {
    search.current?.abort();
    setAi({ phase: "off" });
  };

  const show = (next: Sequence) => {
    if (state.phase !== "ready") return;
    setChannel(next);
    setControls((c) => c && showing(c, state.volumes[SEQUENCES.indexOf(next)]!));
  };

  const running = ai.phase === "busy" && ai.progress.stage === "run";
  const volume = state.phase === "ready" ? state.volumes[SEQUENCES.indexOf(channel)]! : null;
  const patch = (change: Partial<Controls>) => setControls((c) => c && { ...c, ...change });

  if (slice) return <TumourView t={t} lang={lang} source={slice} onAnother={() => setSlice(null)} />;

  return (
    <div className="bench">
      <div className="film">
        <div className="stage ct-stage" tabIndex={-1}>
          {state.phase === "empty" && (
            <div className="ct-center">
              {state.error && (
                <p className="ct-warn" role="alert">
                  <TriangleAlert size={18} aria-hidden="true" />
                  <span>{state.error.startsWith("ct_") ? t(`error.${state.error as CtErrorCode}`) : t(failureText(state.error as BrainError))}</span>
                </p>
              )}
              {phone ? (
                <p>{t("brain.phone")}</p>
              ) : (
                <>
                  <Button variant="primary" onClick={openSample}>
                    {t("brain.sample")}
                  </Button>
                  <b>{t("brain.open")}</b>
                  <p>{t("brain.files")}</p>
                  <div className="ct-row">
                    {SLOTS.map((sequence) => (
                      <label key={sequence} className="brain-slot" data-chosen={!!files[sequence]}>
                        <FileUp size={18} aria-hidden="true" /> {t(`brain.${sequence}`)}
                        <input type="file" accept=".nii,.gz" className="sr-only" data-testid={`brain-${sequence}`} onChange={(e) => choose(sequence, e.target.files?.[0])} />
                      </label>
                    ))}
                  </div>
                  {SLOTS.some((s) => files[s]) && <p>{t("brain.missing", { names: SLOTS.filter((s) => !files[s]).map((s) => t(`brain.${s}`)).join(", ") })}</p>}
                  <b>{t("tumour.title")}</b>
                  <p>{t("tumour.files")}</p>
                  <TumourSamples t={t} onPick={setSlice} />
                  <label className="brain-slot">
                    <FileUp size={18} aria-hidden="true" /> {t("tumour.open")}
                    <input type="file" accept="image/png,image/jpeg" className="sr-only" data-testid="tumour-file" onChange={(e) => setSlice(e.target.files?.[0] ?? null)} />
                  </label>
                </>
              )}
            </div>
          )}
          {state.phase === "reading" && (
            <div className="ct-center">
              <b role="status">{t("brain.reading")}</b>
              <Button onClick={reset}>{t("ct.cancel")}</Button>
            </div>
          )}
          {(running || settling) && (
            <div className="ct-center">
              <b>{t(running ? "brain.cover" : "lobes.reopen")}</b>
              {running && <p>{t("lobes.cover_note")}</p>}
            </div>
          )}
          {lost && (
            <div className="fail">
              <p role="alert">
                <TriangleAlert size={24} aria-hidden="true" />
                <span>{t("ct.lost")}</span>
              </p>
              <Button variant="primary" onClick={() => setLost(false)}>
                <RotateCcw size={18} aria-hidden="true" /> {t("ct.redraw")}
              </Button>
            </div>
          )}
          {volume && controls && !running && !settling && !lost && (
            <CtStage
              t={t}
              volume={volume}
              view={controls.view}
              win={controls.win}
              look={controls.look}
              turn={controls.turn}
              cut={controls.cut}
              slices={controls.slices}
              labels={result?.labels ?? null}
              parts={parts}
              airway={null}
              onAirwayFailed={() => undefined}
              onLabelsFailed={() => setAi({ phase: "failed", code: "brain_failed" })}
              onSlices={(slices) => patch({ slices })}
              onTurn={(turn) => patch({ turn })}
              onLost={() => setLost(true)}
            />
          )}
        </div>
        <p className="local">
          <Monitor size={20} aria-hidden="true" />
          <span>{t("local_only")}</span>
        </p>
      </div>
      <section className="ct-side">
        {state.phase === "ready" && volume && controls ? (
          <>
            <BrainPanel
              t={t}
              lang={lang}
              ai={ai}
              supported={supported}
              sample={state.sample}
              parts={parts}
              onFind={find}
              onAsk={(answer) => (answer === "yes" ? find() : setAi({ phase: answer === "no" ? "refused" : "ask" }))}
              onCancel={stop}
              onParts={setParts}
            />
            <div className="ct-group">
              <h3>{t("brain.shown")}</h3>
              <Segmented items={SLOTS.map((value) => ({ value, label: t(`brain.${value}`), lang }))} value={channel} onChange={show} label={t("brain.shown")} />
            </div>
            <CtControls t={t} lang={lang} lobes={false} volume={volume} controls={controls} narrow={narrow} sample={undefined} onChange={patch} onAnother={reset} />
          </>
        ) : (
          <Button onClick={reset} disabled={state.phase === "empty"}>
            <ImageUp size={18} aria-hidden="true" /> {t("drop.another")}
          </Button>
        )}
      </section>
    </div>
  );
}
