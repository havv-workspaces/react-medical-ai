// The page's side of the DICOM worker. One worker per file: it is terminated with the file's parsed tags in it.
import { MAX_FILE_BYTES } from "../cxr/client";
import type { FilmRequest, FilmResponse } from "./types";

export interface OpenedFilm {
  /** The picture as a PNG; always named film.png, so the DICOM file's name goes no further. */
  file: File;
  width: number;
  height: number;
  autoContrast: boolean;
}

/** A DICOM file by the "DICM" after its 128 byte preamble; the file name is not trusted. */
export async function isDicom(file: File): Promise<boolean> {
  try {
    const magic = new Uint8Array(await file.slice(128, 132).arrayBuffer());
    return magic.length === 4 && [0x44, 0x49, 0x43, 0x4d].every((b, i) => magic[i] === b);
  } catch {
    return false;
  }
}

/** `loadTimeoutMs` covers fetching the decoder on a slow line, `timeoutMs` the decoding itself. */
export function createFilmOpener(spawn: () => Worker, timeoutMs = 60_000, loadTimeoutMs = 300_000) {
  /** Ends the running job with this reason. */
  let cancel: ((reason: Error) => void) | null = null;
  const supersede = (why: string) => cancel?.(new DOMException(why, "AbortError"));

  return {
    open(file: File): Promise<OpenedFilm> {
      supersede("superseded by a newer file");
      if (file.size > MAX_FILE_BYTES) return Promise.reject(new Error("file_too_large"));
      return new Promise((resolve, reject) => {
        let worker: Worker | null = null;
        let ready = false;
        let timer: ReturnType<typeof setTimeout>;
        const end = () => {
          clearTimeout(timer);
          worker?.terminate();
          cancel = null;
        };
        const fail = (reason: Error) => {
          end();
          reject(reason);
        };
        const broken = () => fail(new Error(ready ? "corrupt" : "decoder_unavailable"));
        timer = setTimeout(broken, loadTimeoutMs);
        cancel = fail;
        try {
          worker = spawn();
          worker.onmessage = ({ data }: MessageEvent<FilmResponse>) => {
            if (data.type === "ready") {
              ready = true;
              clearTimeout(timer);
              timer = setTimeout(broken, timeoutMs);
              return;
            }
            if (data.type === "error") return fail(new Error(data.code));
            end();
            const { png, width, height, autoContrast } = data;
            resolve({ file: new File([png], "film.png", { type: "image/png" }), width, height, autoContrast });
          };
          worker.onerror = broken;
          const request: FilmRequest = { file };
          worker.postMessage(request);
        } catch {
          broken();
        }
      });
    },
    dispose() {
      supersede("disposed");
    },
  };
}
