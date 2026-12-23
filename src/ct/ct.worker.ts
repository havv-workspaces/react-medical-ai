/// <reference lib="webworker" />
// Unpacking and preparing off the page's thread. One job per worker: the page terminates it afterwards.
import { prepare } from "./nifti";
import { CT_ERROR_CODES, type CtWorkerRequest, type CtWorkerResponse } from "./types";
import { unzip } from "./unzip";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: CtWorkerResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

scope.onmessage = async ({ data }: MessageEvent<CtWorkerRequest>) => {
  try {
    if (data.type === "unzip") return post({ type: "files", files: await unzip(data.file) });
    const volume = await prepare(data.file, data.limits, data.kind);
    post({ type: "volume", volume }, [...new Set([volume.planes, volume.solid])]);
  } catch (e) {
    post({ type: "error", code: CT_ERROR_CODES.find((c) => e instanceof Error && e.message === c) ?? "ct_corrupt" });
  }
};
post({ type: "ready" });
