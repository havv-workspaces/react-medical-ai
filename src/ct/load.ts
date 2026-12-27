// The page's side of reading a scan: route the files, convert DICOM, prepare the volume; one job at a time.
// Only fixed codes are thrown, and nothing is logged: file names and tags go no further than this.
import { convert, listSeries, type ConvertResult, type SeriesListing } from "@niivue/dcm2niix";
import { browserDeps, loadModel, type LoadOptions } from "@workspaces/shared/ml";
import { CT_ERROR_CODES, MAX_SLICES, type CtErrorCode, type CtWorkerRequest, type CtWorkerResponse, type Limits, type SeriesChoice, type Step, type Volume } from "./types";

export type Opened = { type: "volume"; volume: Volume } | { type: "choose"; series: SeriesChoice[] };

export interface CtDeps {
  listSeries(files: File[], options: { signal: AbortSignal; timeoutMs: number }): Promise<SeriesListing[]>;
  convert(files: File[], options: { args: string[]; signal: AbortSignal; timeoutMs: number }): Promise<Pick<ConvertResult, "series" | "exitCode" | "log">>;
  loadModel(id: string, options: LoadOptions): Promise<ArrayBuffer>;
  spawn(): Worker;
}

const MAX_FILES = 5000;
const TIMEOUT_MS = 180_000;
// dcm2niix says "missing" about many harmless things; these are its words for absent or uneven slices
const INCOMPLETE = /interslice distance varies|slices not equidistant|missing images|missing dicom/i;

const defaults: CtDeps = {
  listSeries,
  convert,
  loadModel: (id, options) => loadModel(id, browserDeps(), options),
  spawn: () => new Worker(new URL("./ct.worker.ts", import.meta.url), { type: "module" }),
};

const fail = (code: CtErrorCode): never => {
  throw new Error(code);
};

/** What a converter's failure means; its message may name files and is dropped. */
function converterError(e: unknown): Error {
  const message = e instanceof Error ? e.message : "";
  if (message.includes("failed to load")) return new Error("ct_reader_unavailable");
  if ((e as { name?: string }).name === "TimeoutError" || /out of memory|\bOOM\b/i.test(message)) return new Error("ct_memory");
  return new Error(message.includes("(exit code 2)") ? "ct_no_images" : "ct_corrupt");
}

export function createCtLoader(given: Partial<CtDeps> = {}) {
  const deps = { ...defaults, ...given };
  let current: AbortController | null = null;
  /** The files last opened and their series, for picking one. */
  let files: File[] = [];
  let series: SeriesChoice[] = [];

  /** Lets the memory of the scan before go. */
  const forget = () => {
    files = [];
    series = [];
  };

  /** Ends the job before, then runs this one; it rejects with AbortError when ended in turn. */
  function job<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    current?.abort();
    const controller = (current = new AbortController());
    const { signal } = controller;
    return new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("superseded", "AbortError")), { once: true });
      work(signal).then(resolve, (e: unknown) => {
        const code = CT_ERROR_CODES.find((c) => e instanceof Error && e.message === c);
        reject(new Error(code ?? "ct_corrupt"));
      });
    });
  }

  /** One request to a new worker, which is terminated with the answer, or when the job ends. */
  function inWorker(request: CtWorkerRequest, signal: AbortSignal): Promise<CtWorkerResponse> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      let worker: Worker;
      try {
        worker = deps.spawn();
      } catch {
        return reject(new Error("ct_reader_unavailable"));
      }
      let ready = false;
      const end = () => {
        signal.removeEventListener("abort", end);
        worker.terminate();
      };
      signal.addEventListener("abort", end);
      worker.onmessage = ({ data }: MessageEvent<CtWorkerResponse>) => {
        if (data.type === "ready") return void (ready = true);
        end();
        if (data.type === "error") reject(new Error(data.code));
        else resolve(data);
      };
      worker.onerror = () => {
        end();
        reject(new Error(ready ? "ct_corrupt" : "ct_reader_unavailable"));
      };
      worker.postMessage(request);
    });
  }

  async function prepared(file: Blob, limits: Limits, kind: "ct" | "mr" | undefined, signal: AbortSignal, on: (s: Step) => void): Promise<Volume> {
    signal.throwIfAborted();
    on({ step: "prepare" });
    const answer = await inWorker({ type: "prepare", file, limits, kind }, signal);
    return answer.type === "volume" ? answer.volume : fail("ct_corrupt");
  }

  async function converted(choice: SeriesChoice, limits: Limits, signal: AbortSignal, on: (s: Step) => void): Promise<Volume> {
    if (choice.images > MAX_SLICES) fail("ct_many_slices");
    on({ step: "convert" });
    signal.throwIfAborted();
    const args = ["-n", choice.crc, "-z", "n", "-ba", "y", "-b", "n", "-f", "v"];
    const result = await deps.convert(files, { args, signal, timeoutMs: TIMEOUT_MS }).catch((e) => Promise.reject(converterError(e)));
    // the resampled output of an uneven or tilted series is the one to show
    const images = result.series.map((s) => s.image).sort((a, b) => b.size - a.size);
    const image = images.find((f) => /_(Eq|Tilt)/.test(f.name)) ?? images[0] ?? fail(result.exitCode === 2 ? "ct_no_images" : "ct_corrupt");
    const volume = await prepared(image, limits, choice.kind === "CT" ? "ct" : "mr", signal, on);
    // nothing asks for them again, and a ZIP unpacks to as much as a gigabyte
    forget();
    const incomplete = result.exitCode === 8 || result.exitCode === 10 || result.log.some((line) => INCOMPLETE.test(line));
    return incomplete ? { ...volume, notices: [...volume.notices, "incomplete"] } : volume;
  }

  return {
    open(chosen: File[], limits: Limits, on: (s: Step) => void): Promise<Opened> {
      forget();
      return job(async (signal): Promise<Opened> => {
        if (chosen.length > MAX_FILES) fail("ct_many_files");
        let list = chosen;
        if (list.length === 1 && /\.zip$/i.test(list[0]!.name)) {
          on({ step: "unzip" });
          const answer = await inWorker({ type: "unzip", file: list[0]! }, signal);
          list = answer.type === "files" ? answer.files : fail("ct_corrupt");
        }
        const nifti = list.filter((f) => /\.nii(\.gz)?$/i.test(f.name));
        if (nifti.length > 1) fail("ct_many_nifti");
        if (nifti.length === 1) return { type: "volume", volume: await prepared(nifti[0]!, limits, undefined, signal, on) };
        if (list.length === 0) fail("ct_no_images");
        on({ step: "list" });
        signal.throwIfAborted();
        const listed = await deps.listSeries(list, { signal, timeoutMs: TIMEOUT_MS }).catch((e) => Promise.reject(converterError(e)));
        signal.throwIfAborted();
        if (listed.length === 0) fail("ct_no_images");
        const found = listed.flatMap((s) =>
          s.Modality === "CT" || s.Modality === "MR" ? [{ crc: String(s.CRC), kind: s.Modality, images: s.Files, rows: s.Rows, columns: s.Columns } satisfies SeriesChoice] : [],
        );
        if (found.length === 0) fail(listed.some((s) => ["CR", "DX", "MG"].includes(s.Modality ?? "")) ? "ct_xray" : "ct_not_ct_mr");
        files = list;
        series = found.sort((a, b) => b.images - a.images);
        if (series.length > 1) return { type: "choose", series };
        return { type: "volume", volume: await converted(series[0]!, limits, signal, on) };
      });
    },

    /** One of the series of the files last opened. */
    pick(crc: string, limits: Limits, on: (s: Step) => void): Promise<Volume> {
      return job((signal) => converted(series.find((s) => s.crc === crc) ?? fail("ct_no_images"), limits, signal, on));
    },

    sample(asset: string, limits: Limits, on: (s: Step) => void, kind: "ct" | "mr" = "ct"): Promise<Volume> {
      forget();
      return job(async (signal) => {
        on({ step: "download" });
        const bytes = await deps
          .loadModel(asset, { signal, keepPartial: true, onProgress: ({ loaded, total }) => signal.aborted || on({ step: "download", fraction: total ? loaded / total : 0 }) })
          .catch(() => fail("ct_sample_unavailable"));
        return prepared(new Blob([bytes]), limits, kind, signal, on);
      });
    },

    cancel(): void {
      forget();
      current?.abort();
      current = null;
    },
  };
}
