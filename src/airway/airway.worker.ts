/// <reference lib="webworker" />
// Off the page's thread: the box and the grid, the verified download, then on "go" the model on WebGPU. One run per
// worker; the page terminates it, which also lets go of the GPU lock and every buffer. Only fixed codes are posted.
import { allowOwnOriginWorkerUrls, browserDeps, loadModel, ortUrl, withGpuLock } from "@workspaces/shared/ml";
import { rasView, type RasView } from "../lobes/grid";
import { createHandler } from "../lobes/run";
import type { Dims } from "../ct/types";
import { boxOf, gridOf, PATCH, type Box } from "./grid";
import { codeOf, finish, segment } from "./run";
import type { AirwayResult, WorkerRequest, WorkerResponse } from "./types";

const MODEL_ID = "airway-totalseg-117";

interface Session {
  run(feeds: Record<string, unknown>): Promise<Record<string, { getData(): Promise<Float32Array>; dispose(): void }>>;
  release(): Promise<void>;
}
interface Ort {
  env: { wasm: { wasmPaths: string; numThreads: number } };
  Tensor: new (type: "float32", data: Float32Array, dims: number[]) => { dispose(): void };
  InferenceSession: { create(bytes: Uint8Array, options: object): Promise<Session> };
}

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: WorkerResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

let view: RasView;
let box: Box;
let shape: Dims;
let lobes: ArrayBuffer;
let model: ArrayBuffer;

async function load({ planes, solid }: { planes: ArrayBuffer; solid: ArrayBuffer }): Promise<void> {
  view = rasView(planes);
  lobes = solid;
  box = boxOf(solid);
  // a scan too large is refused before anything is downloaded
  shape = gridOf(view, box);
  model = await loadModel(MODEL_ID, browserDeps(), {
    keepPartial: true,
    onProgress: ({ loaded, total }) => post({ type: "progress", progress: { stage: "download", fraction: loaded / total } }),
  });
}

async function run(): Promise<AirwayResult> {
  // ONNX Runtime starts its threads from same-origin script URLs
  allowOwnOriginWorkerUrls(self as never, self.location.origin);
  const ort = (await import(/* @vite-ignore */ ortUrl("jspi")).catch(() => {
    throw new Error("airway_unavailable");
  })) as Ort;
  ort.env.wasm.wasmPaths = "/ort/";
  ort.env.wasm.numThreads = scope.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  const [d, h, w] = PATCH;
  const session = await ort.InferenceSession.create(new Uint8Array(model), {
    // "simple" holds the fewest GPU buffers; a fixed size lets the shapes be worked out once
    executionProviders: [{ name: "webgpu", storageBufferCacheMode: "simple" }],
    freeDimensionOverrides: { d, h, w },
    graphOptimizationLevel: "all",
  });
  model = new ArrayBuffer(0);
  const mask = await segment(
    view,
    box,
    shape,
    async (patch) => {
      const input = new ort.Tensor("float32", patch, [1, 1, d, h, w]);
      const output = (await session.run({ input })).margin!;
      const data = await output.getData();
      output.dispose();
      input.dispose();
      return data;
    },
    (fraction) => post({ type: "progress", progress: { stage: "run", fraction } }),
  );
  // the model's memory is given back before the pieces are sorted out
  await session.release();
  return finish(mask, shape, box, view, lobes);
}

const handle = createHandler<AirwayResult, { planes: ArrayBuffer; solid: ArrayBuffer }, WorkerResponse>({
  post: (message) => {
    const result = message.type === "done" ? message.result : null;
    post(message, result ? [result.planes.buffer as ArrayBuffer, result.solid] : []);
  },
  input: (request) => request as unknown as { planes: ArrayBuffer; solid: ArrayBuffer },
  done: (result) => ({ type: "done", result }),
  failed: (e) => ({ type: "error", code: codeOf(e) }),
  load,
  withLock: (work, onWaiting) => withGpuLock({ locks: navigator.locks, gpu: true, onWaiting }, work),
  run,
});

scope.onmessage = ({ data }: MessageEvent<WorkerRequest>) => handle(data);
