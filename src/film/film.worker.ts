/// <reference lib="webworker" />
// DICOM to PNG, off the main thread. Nothing is written to the console: a library's text may quote the file.
import init, { openFilm } from "../../vendor/film/medical_ai_film_wasm.js";
import { CXR_ERROR_CODES, type CxrErrorCode } from "../cxr/types";
import type { FilmRequest, FilmResponse } from "./types";

const post = (m: FilmResponse) => (self as unknown as Worker).postMessage(m);

/** Only fixed codes leave the worker; a trap in the decoder is a broken file. */
const codeOf = (e: unknown): CxrErrorCode => CXR_ERROR_CODES.find((code) => e instanceof Error && code === e.message) ?? "corrupt";

async function png(grey: Uint8Array, width: number, height: number): Promise<Blob> {
  const image = new ImageData(width, height);
  for (let i = 0; i < grey.length; i++) image.data.set([grey[i]!, grey[i]!, grey[i]!, 255], i * 4);
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext("2d")!.putImageData(image, 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

self.onmessage = async ({ data }: MessageEvent<FilmRequest>) => {
  try {
    await init().catch(() => {
      throw new Error("decoder_unavailable");
    });
    const film = openFilm(new Uint8Array(await data.file.arrayBuffer())) as { grey: Uint8Array; width: number; height: number; autoContrast: boolean };
    post({ type: "done", png: await png(film.grey, film.width, film.height), width: film.width, height: film.height, autoContrast: film.autoContrast });
  } catch (e) {
    post({ type: "error", code: codeOf(e) });
  }
};
