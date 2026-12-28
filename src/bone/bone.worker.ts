/// <reference lib="webworker" />
import { serve } from "../cxr/serve";
import { boneMap, MODEL_ID, prepareBone, scoreBone } from "./image";

serve({ modelId: MODEL_ID, prepare: prepareBone, score: scoreBone, map: boneMap });
