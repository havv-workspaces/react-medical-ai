// The page's side of the inference worker. It refuses a wrong or oversized file before anything is decoded,
// and only ever delivers the newest job: an older one is rejected with AbortError.
import type { AnalyseRequest, CxrErrorCode, CxrProgress, CxrResponse, CxrResult, WarmRequest } from "./types";

/** Only the e2e build reads `?backend=wasm`; the production build drops the branch. */
export const forceWasm = () => import.meta.env.MODE === "e2e" && new URLSearchParams(location.search).get("backend") === "wasm";
/** Only the e2e build: its made-up pictures are no films (e2e/fixtures.ts sets it). */
export const anyKind = () => import.meta.env.MODE === "e2e" && localStorage.getItem("any-kind") === "1";

export const MAX_FILE_BYTES = 30 * 1024 * 1024;

interface Job {
  id: number;
  resolve: (r: CxrResult) => void;
  reject: (e: Error) => void;
  onProgress: (p: CxrProgress) => void;
}

/** PNG, JPEG or WebP by the first bytes; the file name is not trusted. */
export async function isSupportedImage(file: File): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const at = (offset: number, bytes: readonly number[]) => bytes.every((b, i) => head[offset + i] === b);
  const png = at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const jpeg = at(0, [0xff, 0xd8, 0xff]);
  const webp = at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50]);
  return png || jpeg || webp;
}

async function refusal(file: File, derived: boolean): Promise<CxrErrorCode | null> {
  // a PNG made from a DICOM file that passed the limit itself may well be larger
  if (!derived && file.size > MAX_FILE_BYTES) return "file_too_large";
  try {
    return (await isSupportedImage(file)) ? null : "unsupported_type";
  } catch {
    return "corrupt";
  }
}

export function createCxrClient(spawn: () => Worker, options: { forceWasm?: boolean; anyKind?: boolean } = {}) {
  let worker: Worker | null = null;
  let current: Job | null = null;
  let jobs = 0;
  /** The graphics card was given away: nothing is warmed until a film needs the model. */
  let released = false;

  const settle = (id: number): Job | null => {
    if (current?.id !== id) return null;
    const job = current;
    current = null;
    // the card was asked for while this film was being scored: give it up now
    if (released) stop();
    return job;
  };
  const stop = () => {
    worker?.terminate();
    worker = null;
  };
  const start = (): Worker => {
    const w = spawn();
    w.onmessage = ({ data }: MessageEvent<CxrResponse>) => {
      if (data.type === "warm_failed") {
        // a failed runtime import stays failed for the life of a worker; a waiting file reports for itself
        if (!current) stop();
      } else if (data.type === "progress") {
        if (current?.id === data.id) current.onProgress(data.progress);
      } else if (data.type === "done") settle(data.id)?.resolve(data.result);
      else {
        // a failed runtime import stays failed for the life of a worker: the next file gets a new one
        if (data.code === "model_unavailable" || data.code === "model_corrupt") stop();
        settle(data.id)?.reject(new Error(data.code));
      }
    };
    w.onerror = () => {
      stop();
      if (current) settle(current.id)?.reject(new Error("inference_failed"));
    };
    return w;
  };

  return {
    analyse(file: File, onProgress: (p: CxrProgress) => void, { derived = false }: { derived?: boolean } = {}): Promise<CxrResult> {
      released = false;
      current?.reject(new DOMException("superseded by a newer file", "AbortError"));
      const id = ++jobs;
      return new Promise((resolve, reject) => {
        current = { id, resolve, reject, onProgress };
        void refusal(file, derived).then((code) => {
          if (current?.id !== id) return;
          if (code) return settle(id)?.reject(new Error(code));
          try {
            worker ??= start();
            const request: AnalyseRequest = { id, file, forceWasm: options.forceWasm ?? false, anyKind: options.anyKind ?? false };
            worker.postMessage(request);
          } catch {
            stop();
            settle(id)?.reject(new Error("inference_failed"));
          }
        });
      });
    },
    /** The other model is done with the graphics card. */
    reclaim(): void {
      released = false;
    },
    /** Gets the model ready while the visitor still reads the question; says nothing either way. */
    warm(): void {
      if (released) return;
      try {
        worker ??= start();
        const request: WarmRequest = { type: "warm", forceWasm: options.forceWasm ?? false, anyKind: options.anyKind ?? false };
        worker.postMessage(request);
      } catch {
        stop();
      }
    },
    /** Gives the worker's graphics memory back, for another model; a film being scored keeps its worker. */
    release(): void {
      released = true;
      if (!current) stop();
    },
    dispose() {
      current?.reject(new DOMException("disposed", "AbortError"));
      current = null;
      stop();
    },
  };
}

export type CxrClient = ReturnType<typeof createCxrClient>;
