/// <reference lib="webworker" />
// DICOM to PNG, off the main thread. Nothing is written to the console: a library's text may quote the file.
import init, { openFilm } from "../../vendor/film/medical_ai_film_wasm.js";
import { CXR_ERROR_CODES, type CxrErrorCode } from "../cxr/types";
import type { FilmRequest, FilmResponse } from "./types";

const post = (m: FilmResponse) => (self as unknown as Worker).postMessage(m);

/** Only fixed codes leave the worker. */
const codeOf = (e: unknown, otherwise: CxrErrorCode): CxrErrorCode => CXR_ERROR_CODES.find((code) => e instanceof Error && code === e.message) ?? otherwise;

async function png(grey: Uint8Array, width: number, height: number): Promise<Blob> {
  const image = new ImageData(width, height);
  const rgba = image.data;
  for (let i = 0, j = 0; i < grey.length; i++, j += 4) {
    rgba[j] = rgba[j + 1] = rgba[j + 2] = grey[i]!;
    rgba[j + 3] = 255;
  }
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext("2d")!.putImageData(image, 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

async function handle(file: File): Promise<void> {
  try {
    await init();
  } catch {
    return post({ type: "error", code: "decoder_unavailable" });
  }
  post({ type: "ready" });
  let film: { grey: Uint8Array; width: number; height: number; autoContrast: boolean };
  try {
    film = openFilm(new Uint8Array(await file.arrayBuffer())) as typeof film;
  } catch (e) {
    // a trap in the decoder is a broken file
    return post({ type: "error", code: codeOf(e, "corrupt") });
  }
  try {
    const { width, height, autoContrast } = film;
    post({ type: "done", png: await png(film.grey, width, height), width, height, autoContrast });
  } catch (e) {
    // the file was read: it is this device that could not draw it
    post({ type: "error", code: codeOf(e, "inference_failed") });
  }
}

self.onmessage = ({ data }: MessageEvent<FilmRequest>) => void handle(data.file);
