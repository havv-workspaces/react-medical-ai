import type { CxrErrorCode } from "../cxr/types";

export interface FilmRequest {
  file: File;
}

export type FilmResponse =
  | { type: "done"; png: Blob; width: number; height: number; autoContrast: boolean }
  | { type: "error"; code: CxrErrorCode };
