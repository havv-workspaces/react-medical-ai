/// <reference lib="webworker" />
// Off the page's thread: the model grid, the verified download, then on "go" the model on WebGPU. One run per worker;
// the page terminates it, which also lets go of the GPU lock and every buffer. Only fixed codes are posted.
import { allowOwnOriginWorkerUrls, browserDeps, loadModel, ortUrl, withGpuLock } from "@workspaces/shared/ml";
import { PATCH, toModelGrid, type Grid } from "./grid";
import { createHandler, segment } from "./run";
import type { LobesResult, WorkerRequest, WorkerResponse } from "./types";

const MODEL_ID = "lobes-totalseg-v2";

interface Session {
  run(feeds: Record<string, unknown>): Promise<Record<string, { getData(): Promise<Float32Array>; dispose(): void }>>;
}
interface Ort {
  env: { wasm: { wasmPaths: string; numThreads: number } };
  Tensor: new (type: "float32", data: Float32Array, dims: number[]) => { dispose(): void };
  InferenceSession: { create(bytes: Uint8Array, options: object): Promise<Session> };
}

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: WorkerResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

let grid: Grid;
let model: ArrayBuffer;

async function load(planes: ArrayBuffer): Promise<void> {
  grid = toModelGrid(planes);
  // the grid is made: the copy of the planes (up to 157 MB) is let go before the model takes its memory
  (planes as ArrayBuffer & { transfer?(length: number): ArrayBuffer }).transfer?.(0);
  model = await loadModel(MODEL_ID, browserDeps(), {
    keepPartial: true,
    onProgress: ({ loaded, total }) => post({ type: "progress", progress: { stage: "download", fraction: loaded / total } }),
  });
}

async function run(): Promise<LobesResult> {
  // ONNX Runtime starts its threads from same-origin script URLs
  allowOwnOriginWorkerUrls(self as never, self.location.origin);
  const ort = (await import(/* @vite-ignore */ ortUrl("jspi")).catch(() => {
    throw new Error("lobes_unavailable");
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
  return segment(
    grid,
    async (patch) => {
      const input = new ort.Tensor("float32", patch, [1, 1, d, h, w]);
      const output = (await session.run({ input })).output!;
      const data = await output.getData();
      output.dispose();
      input.dispose();
      return data;
    },
    (fraction) => post({ type: "progress", progress: { stage: "run", fraction } }),
  );
}

const handle = createHandler({
  post: (message) => {
    const labels = message.type === "done" ? message.labels : null;
    post(message, labels ? [labels.planes.buffer as ArrayBuffer, labels.solid] : []);
  },
  load,
  withLock: (work, onWaiting) => withGpuLock({ locks: navigator.locks, gpu: true, onWaiting }, work),
  run,
});

scope.onmessage = ({ data }: MessageEvent<WorkerRequest>) => handle(data);
