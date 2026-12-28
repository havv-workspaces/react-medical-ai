// medical-ai's offline-shell values. Also read by vite.config.ts, so it must not have runtime imports.
import type { SwRules } from "@workspaces/shared/sw";
import type { PrecacheRules } from "@workspaces/shared/vite";

export const SW_CACHE_PREFIX = "medical-";
export const MEDICAL_RULES: SwRules = { assetPrefixes: ["/assets/", "/ort/"], ignorePaths: [] };
// ONNX Runtime is stored on first use; the model has its own verified cache (@workspaces/shared/ml); the DICOM
// decoder is fetched by visitors who open a DICOM file, and by nobody else; the CT viewer, its readers and the lobe finder only by those who open that section
export const MEDICAL_PRECACHE: PrecacheRules = { onDemandDirs: ["ort", "models"], optional: /medical_ai_film_wasm_bg|CtPage|BrainPage|BonePage|bone\.worker|\/grid-|brain\.worker|tumour\.worker|lobes\.worker|ct\.worker|dcm2niix|worker\.jpeg|niivue|\/(zstd|blosc|lz4)-/ };
