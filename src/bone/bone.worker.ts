/// <reference lib="webworker" />
import { serve } from "../cxr/serve";
import { boneMap, MODEL_ID, prepareBone, scoreBone } from "./image";

serve({ modelId: MODEL_ID, kind: "bone", kindInput: (_rgba, _width, _height, input) => input, prepare: prepareBone, score: scoreBone, map: boneMap });
