/// <reference lib="webworker" />
// Decode, preprocess, run the model and score, off the main thread. The logic is in run.ts; this file only wires
// the browser pieces: decoding, the self-hosted ONNX Runtime, the verified model download and the wasm package.
import { browserDeps, chooseRuntime, detectRuntimeEnv, loadModel, ortUrl, SessionCache, withGpuLock, type OrtLike, type Runtime } from "@workspaces/shared/ml";
import init, { cxrMap, prepareCxr, scoreCxr } from "../../vendor/wasm/medical_ai_imgcore_wasm.js";
import { analyseImage, codeOf, loadCodeOf } from "./run";
import type { AnalyseRequest, CxrProgress, CxrRequest, CxrResponse, CxrScore } from "./types";

const MODEL_ID = "cxr-densenet121";
const MAX_PIXELS = 50_000_000;

const post = (m: CxrResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

/** ONNX Runtime starts its threads from same-origin script URLs: allow exactly those under Trusted Types. */
function allowOwnOriginScripts(): void {
  const tt = (self as unknown as { trustedTypes?: { createPolicy(name: string, rules: object): unknown } }).trustedTypes;
  try {
    tt?.createPolicy("default", {
      createScriptURL(url: string) {
        const u = new URL(url, self.location.origin);
        if (u.origin === self.location.origin) return url;
        throw new TypeError("Blocked script URL by the Trusted Types policy");
      },
    });
  } catch {
    // a default policy already exists in this worker
  }
}

let report: (p: CxrProgress) => void = () => undefined;
let engine: Promise<{ runtime: Runtime; sessions: SessionCache }> | null = null;
let sha256 = "";

async function startEngine(forceWasm: boolean) {
  allowOwnOriginScripts();
  await init();
  const env = detectRuntimeEnv(self as never);
  // navigator.gpu without an adapter would fall back to the CPU inside ONNX Runtime while we report "webgpu"
  const adapter = env.webgpu ? await (navigator as unknown as { gpu: { requestAdapter(): Promise<object | null> } }).gpu.requestAdapter().catch(() => null) : null;
  const runtime = chooseRuntime({ ...env, webgpu: !forceWasm && adapter !== null });
  const ort = (await import(/* @vite-ignore */ ortUrl(runtime.bundle))) as unknown as OrtLike;
  const deps = browserDeps();
  const sessions = new SessionCache(ort, runtime, async (id) => {
    const bytes = await loadModel(id, deps, { onProgress: ({ loaded, total }) => report({ stage: "download", loaded, total }) });
    sha256 = await deps.digest(new Uint8Array(bytes));
    return bytes;
  });
  return { runtime, sessions };
}

async function decode(file: File) {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  } catch {
    throw new Error("corrupt");
  }
  try {
    const { width, height } = bitmap;
    if (width * height > MAX_PIXELS) throw new Error("too_many_pixels");
    const ctx = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("corrupt");
    ctx.drawImage(bitmap, 0, 0);
    return { rgba: ctx.getImageData(0, 0, width, height).data, width, height };
  } finally {
    bitmap.close();
  }
}

/** The newest file asked for, so that a download started by the warm-up shows under it. */
let latest: number | null = null;

async function loadEngine(forceWasm: boolean) {
  engine ??= startEngine(forceWasm);
  const loaded = await engine;
  await loaded.sessions.warm(MODEL_ID);
  return loaded;
}

async function warm(forceWasm: boolean): Promise<void> {
  report = (progress) => latest !== null && post({ id: latest, type: "progress", progress });
  try {
    await loadEngine(forceWasm);
  } catch {
    // the real analysis will try again and say what is wrong
    engine = null;
    post({ type: "warm_failed" });
  }
}

async function handle({ id, file, forceWasm }: AnalyseRequest): Promise<void> {
  report = (progress) => post({ id, type: "progress", progress });
  try {
    // download, verify and build the session before the image is decoded
    const { runtime, sessions } = await loadEngine(forceWasm).catch((e: unknown) => {
      throw new Error(loadCodeOf(e));
    });
    const result = await withGpuLock({ locks: navigator.locks, gpu: runtime.mode === "gpu", onWaiting: () => undefined }, () =>
      analyseImage(
        file,
        {
          decode,
          prepare: (rgba, width, height) => prepareCxr(rgba as Uint8Array, width, height) as ReturnType<Parameters<typeof analyseImage>[1]["prepare"]>,
          infer: (input) => sessions.run(MODEL_ID, input, [1, 1, 224, 224]).then((t) => t.data),
          score: (output) => scoreCxr(output) as CxrScore[],
          map: (output, finding) => cxrMap(output, finding),
          model: () => ({ id: MODEL_ID, sha256 }),
          backend: runtime.mode === "gpu" ? "webgpu" : "wasm",
          now: () => new Date(),
        },
        report,
      ),
    );
    post({ id, type: "done", result }, result.maps.map((m) => m.buffer as ArrayBuffer));
  } catch (e) {
    post({ id, type: "error", code: codeOf(e) });
  }
}

// one job at a time: a newer file waits for the running one, whose result the page then ignores
let queue: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<CxrRequest>) => {
  const request = e.data;
  if (request.type !== "warm") latest = request.id;
  queue = queue.then(() => (request.type === "warm" ? warm(request.forceWasm) : handle(request)));
};
