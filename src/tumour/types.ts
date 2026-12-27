export type TumourErrorCode = "unsupported_type" | "file_too_large" | "too_many_pixels" | "corrupt" | "not_grayscale" | "blank" | "model_unavailable" | "model_corrupt" | "inference_failed";

export interface TumourRequest {
  file: File;
}

export type TumourResponse =
  | { type: "done"; scores: number[]; maps: Float32Array[] }
  | { type: "error"; code: TumourErrorCode };
