// The page's side of finding the lobes: one worker per run, ended with every ending, which also gives its memory back.
import type { LobesProgress, LobesResult, WorkerRequest, WorkerResponse } from "./types";

interface Options {
  on(p: LobesProgress): void;
  /** Awaited after the download and before the worker makes its session: the page frees the graphics memory here. */
  beforeRun(): Promise<void>;
  signal: AbortSignal;
  spawn?: () => Worker;
}

/**
 * A terminated worker's memory, the graphics process's included, comes back only after a moment (measured: about two
 * seconds). Drawing a large scan again before that loses the 3D context. Small scans have the room to spare.
 */
const LARGE_PLANES = 64_000_000;
const SETTLE_MS = 2500;

const newWorker = () => new Worker(new URL("./lobes.worker.ts", import.meta.url), { type: "module" });

/** WebGPU with 16 bit floats, and the JSPI build of the runtime. Anything less would take minutes on the CPU. */
export async function lobesSupported(): Promise<boolean> {
  const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
  if (!gpu || !("Suspending" in WebAssembly)) return false;
  const adapter = await gpu.requestAdapter().catch(() => null);
  return !!adapter?.features.has("shader-f16");
}

export function findLobes(planes: ArrayBuffer, { on, beforeRun, signal, spawn = newWorker }: Options): Promise<LobesResult> {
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
    try {
      worker = spawn();
      signal.addEventListener("abort", cancel);
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (ended) return;
        if (data.type === "progress") on(data.progress);
        else if (data.type === "done") {
          worker.terminate();
          const answer = () => end(() => resolve(data.labels));
          if (planes.byteLength > LARGE_PLANES) setTimeout(answer, SETTLE_MS);
          else answer();
        }
        else if (data.type === "error") failed(data.code);
        else
          beforeRun().then(
            () => ended || send({ type: "go" }),
            () => failed("lobes_failed"),
          );
      };
      worker.onerror = () => failed("lobes_failed");
      // a copy: the page keeps its planes for drawing again
      const copy = planes.slice(0);
      send({ type: "load", planes: copy }, [copy]);
    } catch (e) {
      // copying the planes is the one large allocation here
      failed(e instanceof RangeError ? "lobes_memory" : "lobes_failed");
    }
  });
}
