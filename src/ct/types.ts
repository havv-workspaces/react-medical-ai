// What the CT and MRI viewer passes around, and its limits.
export const CT_ERROR_CODES = [
  "ct_no_images", "ct_xray", "ct_not_ct_mr", "ct_few_slices", "ct_many_slices", "ct_too_large", "ct_many_files", "ct_many_nifti",
  "ct_zip_locked", "ct_colour", "ct_corrupt", "ct_memory", "ct_no_webgl", "ct_viewer_unavailable", "ct_reader_unavailable", "ct_sample_unavailable",
] as const;
export type CtErrorCode = (typeof CT_ERROR_CODES)[number];
export type CtNotice = "reduced" | "first_frame" | "no_orientation" | "incomplete";
export type Dims = [number, number, number];

export interface Limits {
  voxels: number;
  /** MAX_3D_TEXTURE_SIZE: no side of a volume may be longer. */
  axis: number;
}

export interface Volume {
  /** Complete NIfTI-1 files, int16, uncompressed. `solid` is the smaller copy for the 3D view. */
  planes: ArrayBuffer;
  solid: ArrayBuffer;
  kind: "ct" | "mr";
  original: Dims;
  shown: Dims;
  notices: CtNotice[];
  /** From the 2nd to the 98th percentile of the values. */
  range: { level: number; width: number };
}

export const MAX_SLICES = 1000;
export const MIN_SLICES = 8;
export const MAX_RAW = 600_000_000;
export const PLANES_COMPUTER = 512 * 512 * 300;
export const SMALL = 256 ** 3;

export interface SeriesChoice {
  crc: string;
  kind: "CT" | "MR";
  images: number;
  rows: number;
  columns: number;
}
export type Step = { step: "download" | "unzip" | "list" | "convert" | "prepare"; fraction?: number };

export type CtWorkerRequest = { type: "unzip"; file: Blob } | { type: "prepare"; file: Blob; limits: Limits; kind?: "ct" | "mr" | undefined };
export type CtWorkerResponse = { type: "ready" } | { type: "files"; files: File[] } | { type: "volume"; volume: Volume } | { type: "error"; code: CtErrorCode };
