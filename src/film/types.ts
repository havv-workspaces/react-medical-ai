import type { CxrErrorCode } from "../cxr/types";

export interface FilmRequest {
  file: File;
}

export type FilmResponse =
  /** The decoder is loaded: from here on a failure is the file's or the device's. */
  | { type: "ready" }
  | { type: "done"; png: Blob; width: number; height: number; autoContrast: boolean }
  | { type: "error"; code: CxrErrorCode };
