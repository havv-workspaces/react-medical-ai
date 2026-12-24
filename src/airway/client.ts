// The page's side of the airway tree: one worker per run, ended with every ending, which also gives its memory back.
import type { AirwayProgress, AirwayResult, WorkerRequest, WorkerResponse } from "./types";

interface Options {
  on(p: AirwayProgress): void;
  /** Awaited after the download and before the worker makes its session: the page frees the graphics memory here. */
  beforeRun(): Promise<void>;
  signal: AbortSignal;
  spawn?: () => Worker;
}

const newWorker = () => new Worker(new URL("./airway.worker.ts", import.meta.url), { type: "module" });

export function findAirway(planes: ArrayBuffer, solid: ArrayBuffer, { on, beforeRun, signal, spawn = newWorker }: Options): Promise<AirwayResult> {
  return new Promise((resolve, reject) => {
    const aborted = () => new DOMException("cancelled", "AbortError");
    if (signal.aborted) return reject(aborted());
    let worker: Worker;
    let ended = false;
    const end = (settle: () => void) => {
      if (ended) return;
      ended = true;
      signal.removeEventListener("abort", cancel);
      worker?.terminate();
      settle();
    };
    const cancel = () => end(() => reject(aborted()));
    const failed = (code: string) => end(() => reject(new Error(code)));
    const send = (message: WorkerRequest, transfer: Transferable[] = []) => worker.postMessage(message, transfer);
    /** A worker that never spoke could not be loaded: a new deploy, or no network. */
    let spoke = false;
    try {
      worker = spawn();
      signal.addEventListener("abort", cancel);
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (ended) return;
        spoke = true;
        if (data.type === "progress") on(data.progress);
        else if (data.type === "done") end(() => resolve(data.result));
        else if (data.type === "error") failed(data.code);
        else
          beforeRun().then(
            () => ended || send({ type: "go" }),
            () => failed("airway_failed"),
          );
      };
      worker.onerror = () => failed(spoke ? "airway_failed" : "airway_unavailable");
      // copies: the page keeps its planes for drawing again, and the lobes for showing them
      const copy = planes.slice(0);
      const labels = solid.slice(0);
      send({ type: "load", planes: copy, solid: labels }, [copy, labels]);
    } catch (e) {
      // copying the planes is the one large allocation here
      failed(e instanceof RangeError ? "airway_memory" : "airway_failed");
    }
  });
}
