/// <reference lib="webworker" />
// The chest X-ray model: preprocessing and scores come from the wasm package.
import init, { cxrMap, prepareCxr, scoreCxr } from "../../vendor/wasm/medical_ai_imgcore_wasm.js";
import { filmInput } from "../bone/image";
import { serve, type Film } from "./serve";
import type { CxrScore } from "./types";

serve({
  modelId: "cxr-densenet121",
  init,
  kind: "chest",
  kindInput: filmInput,
  prepare: (rgba, width, height) => prepareCxr(rgba as Uint8Array, width, height) as ReturnType<Film["prepare"]>,
  score: (output) => scoreCxr(output) as CxrScore[],
  map: (output, finding) => cxrMap(output, finding),
});
