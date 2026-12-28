export const CXR_ERROR_CODES = [
  "unsupported_type", "file_too_large", "too_many_pixels", "too_small", "bad_aspect", "not_grayscale", "wrong_kind",
  "transparent", "blank", "corrupt", "model_unavailable", "model_corrupt", "inference_failed",
  "dicom_not_xray", "dicom_raw", "dicom_lateral", "dicom_not_chest", "dicom_multi_frame", "dicom_compression", "decoder_unavailable",
] as const;
export type CxrErrorCode = (typeof CXR_ERROR_CODES)[number];

export interface CxrScore {
  id: string;
  /** Operating-point normalised model score: 0.5 is the threshold. Not a probability of disease. */
  score: number;
  above: boolean;
}

export interface CxrCrop {
  x: number;
  y: number;
  side: number;
}

export interface CxrResult {
  /** In model output order, as are `maps`. */
  scores: CxrScore[];
  maps: Float32Array[];
  crop: CxrCrop;
  width: number;
  height: number;
  backend: "webgpu" | "wasm";
  model: { id: string; sha256: string };
  at: string;
}

export type CxrProgress = { stage: "download"; loaded: number; total: number } | { stage: "open" | "prepare" | "infer" };

export interface AnalyseRequest {
  type?: "analyse";
  id: number;
  file: File;
  /** Test builds only: run on the CPU even where WebGPU exists. */
  forceWasm: boolean;
  /** Test builds only: score a made-up picture that is no film. */
  anyKind: boolean;
}

/** Fetch the runtime and the model ahead of the file. */
export interface WarmRequest {
  type: "warm";
  forceWasm: boolean;
  anyKind: boolean;
}

export type CxrRequest = AnalyseRequest | WarmRequest;

export type CxrResponse =
  | { type: "warm_failed" }
  | { id: number; type: "progress"; progress: CxrProgress }
  | { id: number; type: "done"; result: CxrResult }
  | { id: number; type: "error"; code: CxrErrorCode };
