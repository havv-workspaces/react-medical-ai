/// <reference lib="webworker" />
// Off the page's thread: the model's input, the verified download, then on "go" the model on WebGPU. One run per worker;
// the page terminates it, which also lets go of the GPU lock and every buffer. Only fixed codes are posted.
import { allowOwnOriginWorkerUrls, browserDeps, loadModel, ortUrl, withGpuLock } from "@workspaces/shared/ml";
import type { Dims } from "../ct/types";
import { rasView, type RasView } from "../lobes/grid";
import { createHandler } from "../lobes/run";
import { PATCH, SEQUENCES, toInput } from "./grid";
import { codeOf, segment } from "./run";
import type { BrainResult, WorkerRequest, WorkerResponse } from "./types";

const MODEL_ID = "brain-brats18";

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

let data: Float32Array;
let shape: Dims;
let view: RasView;
let model: ArrayBuffer;

async function load(planes: ArrayBuffer[]): Promise<void> {
  const views = planes.map(rasView);
  ({ data, shape } = toInput(views));
  // of the scans only the grid's numbers are needed from here on
  view = { ...views[0]!, voxels: new Int16Array() };
  for (const p of planes) (p as ArrayBuffer & { transfer?(length: number): ArrayBuffer }).transfer?.(0);
  model = await loadModel(MODEL_ID, browserDeps(), {
    keepPartial: true,
    onProgress: ({ loaded, total }) => post({ type: "progress", progress: { stage: "download", fraction: loaded / total } }),
  });
}

async function run(): Promise<BrainResult> {
  // ONNX Runtime starts its threads from same-origin script URLs
  allowOwnOriginWorkerUrls(self as never, self.location.origin);
  const ort = (await import(/* @vite-ignore */ ortUrl("jspi")).catch(() => {
    throw new Error("brain_unavailable");
  })) as Ort;
  ort.env.wasm.wasmPaths = "/ort/";
  ort.env.wasm.numThreads = scope.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  // the model's names for the three sides; here they are x, y, z
  const [d, h, w] = PATCH;
  const session = await ort.InferenceSession.create(new Uint8Array(model), {
    executionProviders: [{ name: "webgpu", storageBufferCacheMode: "simple" }],
    freeDimensionOverrides: { d, h, w },
    graphOptimizationLevel: "all",
  });
  model = new ArrayBuffer(0);
  const result = await segment(
    data,
    shape,
    view,
    async (patch) => {
      const input = new ort.Tensor("float32", patch, [1, SEQUENCES.length, d, h, w]);
      const output = (await session.run({ input })).output!;
      const answer = await output.getData();
      output.dispose();
      input.dispose();
      return answer;
    },
    (fraction) => post({ type: "progress", progress: { stage: "run", fraction } }),
  );
  await session.release();
  return result;
}

const handle = createHandler<BrainResult, ArrayBuffer[], WorkerResponse>({
  post: (message) => post(message, message.type === "done" ? [message.result.labels.planes.buffer as ArrayBuffer, message.result.labels.solid] : []),
  load,
  withLock: (work, onWaiting) => withGpuLock({ locks: navigator.locks, gpu: true, onWaiting }, work),
  run,
  input: (request) => (request as unknown as { planes: ArrayBuffer[] }).planes,
  done: (result) => ({ type: "done", result }),
  failed: (e) => ({ type: "error", code: codeOf(e) }),
});

scope.onmessage = ({ data: request }: MessageEvent<WorkerRequest>) => handle(request);
