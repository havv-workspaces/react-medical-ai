/// <reference lib="webworker" />
// One slice off the page's thread: decode, prepare, the verified download, run. One worker per slice, ended by the page.
import { allowOwnOriginWorkerUrls, browserDeps, chooseRuntime, detectRuntimeEnv, loadModel, ortUrl, SessionCache, withGpuLock, type OrtLike } from "@workspaces/shared/ml";
import { readOutput, SIZE, toInput } from "./image";
import type { TumourErrorCode, TumourRequest, TumourResponse } from "./types";

const MODEL_ID = "brain-tumour-t1";
const MAX_PIXELS = 50_000_000;
const CODES: readonly TumourErrorCode[] = ["too_many_pixels", "corrupt", "not_grayscale", "blank", "model_unavailable", "model_corrupt", "inference_failed"];

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: TumourResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

async function prepare(file: File): Promise<Float32Array> {
  const bitmap = await createImageBitmap(file, { colorSpaceConversion: "none", premultiplyAlpha: "none" }).catch(() => {
    throw new Error("corrupt");
  });
  try {
    const { width, height } = bitmap;
    if (width * height > MAX_PIXELS) throw new Error("too_many_pixels");
    const ctx = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("corrupt");
    ctx.drawImage(bitmap, 0, 0);
    return toInput(ctx.getImageData(0, 0, width, height).data, width, height);
  } finally {
    bitmap.close();
  }
}

async function classify(file: File) {
  const input = await prepare(file);
  // ONNX Runtime starts its threads from same-origin script URLs
  allowOwnOriginWorkerUrls(self as never, self.location.origin);
  const env = detectRuntimeEnv(self as never);
  // navigator.gpu without an adapter would fall back to the processor inside ONNX Runtime
  const adapter = env.webgpu ? await (navigator as unknown as { gpu: { requestAdapter(): Promise<object | null> } }).gpu.requestAdapter().catch(() => null) : null;
  const runtime = chooseRuntime({ ...env, webgpu: adapter !== null });
  const ort = (await import(/* @vite-ignore */ ortUrl(runtime.bundle)).catch(() => {
    throw new Error("model_unavailable");
  })) as OrtLike;
  const sessions = new SessionCache(ort, runtime, (id) => loadModel(id, browserDeps()));
  await sessions.warm(MODEL_ID).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.message === "model_corrupt" ? "model_corrupt" : "model_unavailable");
  });
  return withGpuLock({ locks: navigator.locks, gpu: runtime.mode === "gpu", onWaiting: () => undefined }, async () =>
    readOutput((await sessions.run(MODEL_ID, input, [1, 1, SIZE, SIZE])).data),
  );
}

scope.onmessage = async ({ data }: MessageEvent<TumourRequest>) => {
  try {
    const { scores, maps } = await classify(data.file);
    post({ type: "done", scores, maps }, maps.map((m) => m.buffer as ArrayBuffer));
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    post({ type: "error", code: CODES.find((c) => c === message) ?? "inference_failed" });
  }
};
