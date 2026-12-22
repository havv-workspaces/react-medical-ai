// medical-ai's offline-shell values. Also read by vite.config.ts, so it must not have runtime imports.
import type { SwRules } from "@workspaces/shared/sw";
import type { PrecacheRules } from "@workspaces/shared/vite";

export const SW_CACHE_PREFIX = "medical-";
export const MEDICAL_RULES: SwRules = { assetPrefixes: ["/assets/", "/ort/"], ignorePaths: [] };
// ONNX Runtime is stored on first use; the model has its own verified cache (@workspaces/shared/ml)
export const MEDICAL_PRECACHE: PrecacheRules = { onDemandDirs: ["ort", "models"] };
