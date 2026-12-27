// The page's side of the brain tumour regions: one worker per run, ended with every ending, which also gives its memory back.
import type { BrainProgress, BrainResult, WorkerRequest, WorkerResponse } from "./types";

interface Options {
  on(p: BrainProgress): void;
  /** Awaited after the download and before the worker makes its session: the page frees the graphics memory here. */
  beforeRun(): Promise<void>;
  signal: AbortSignal;
  spawn?: () => Worker;
}

const newWorker = () => new Worker(new URL("./brain.worker.ts", import.meta.url), { type: "module" });

export function findTumour(planes: ArrayBuffer[], { on, beforeRun, signal, spawn = newWorker }: Options): Promise<BrainResult> {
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
            () => failed("brain_failed"),
          );
      };
      worker.onerror = () => failed(spoke ? "brain_failed" : "brain_unavailable");
      // copies: the page keeps its planes for drawing again
      const copies = planes.map((p) => p.slice(0));
      send({ type: "load", planes: copies }, copies);
    } catch (e) {
      // copying the planes is the one large allocation here
      failed(e instanceof RangeError ? "brain_memory" : "brain_failed");
    }
  });
}
