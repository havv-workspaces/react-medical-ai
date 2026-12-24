// The sliding window over the model grid. Pure: the worker hands in the model, the tests a fake one.
import type { Dims } from "../ct/types";
import { accumulate, argmax7, CLASSES, PATCH, tiles, toLabels, type Grid } from "./grid";
import { LOBES_ERROR_CODES, type LobesError, type LobesResult, type WorkerRequest, type WorkerResponse } from "./types";

/** Under this there is no lung in the scan, only stray voxels. */
const MIN_LUNG_ML = 100;

export async function segment(grid: Grid, infer: (patch: Float32Array) => Promise<Float32Array>, on: (fraction: number) => void): Promise<LobesResult> {
  const { data, shape } = grid;
  const [zs, ys, xs] = shape.map((n, i) => tiles(n, PATCH[i]!)) as [number[], number[], number[]];
  const patch = new Float32Array(PATCH[0] * PATCH[1] * PATCH[2]);
  const acc = new Float32Array(CLASSES * data.length);
  let done = 0;
  for (const z of zs)
    for (const y of ys)
      for (const x of xs) {
        for (let k = 0, to = 0; k < PATCH[0]; k++)
          for (let j = 0; j < PATCH[1]; j++, to += PATCH[2]) {
            const from = ((z + k) * shape[1] + y + j) * shape[2] + x;
            patch.set(data.subarray(from, from + PATCH[2]), to);
          }
        accumulate(acc, await infer(patch), [z, y, x] as Dims, shape);
        on(++done / (zs.length * ys.length * xs.length));
      }
  const { lungMl, ...labels } = toLabels(argmax7(acc), grid);
  return lungMl < MIN_LUNG_ML ? null : labels;
}

/** A code the page knows; the message of anything else may hold paths or names and is dropped. */
export function codeOf(e: unknown): LobesError {
  const message = e instanceof Error ? e.message : "";
  const known = LOBES_ERROR_CODES.find((code) => code === message);
  if (known) return known;
  // a page where the manifest should be: the model could not be had
  if (message === "ai_assets_missing") return "model_unavailable";
  return e instanceof RangeError || /out of memory|allocation failed|failed to allocate|bad_alloc|\bOOM\b/i.test(message) ? "lobes_memory" : "lobes_failed";
}

/** What differs between the two searches; the defaults are the lobes'. */
interface HandlerDeps<Result, Input, Reply> {
  post(message: Reply): void;
  load(input: Input): Promise<void>;
  /** `onWaiting`: the card is not free yet. */
  withLock(run: () => Promise<void>, onWaiting: () => void): Promise<void>;
  run(): Promise<Result>;
  /** What `load` gets of the page's request. */
  input?(request: { type: "load" }): Input;
  done?(result: Result): Reply;
  failed?(e: unknown): Reply;
}

/**
 * The worker's side of the handshake. The GPU lock is taken before "loaded": the page gives up its viewer on that word,
 * and must not do so while another tab still holds the card.
 */
export function createHandler<Result = LobesResult, Input = ArrayBuffer, Reply = WorkerResponse>({
  post,
  load,
  withLock,
  run,
  input = (request) => (request as unknown as { planes: Input }).planes,
  done = (labels) => ({ type: "done", labels }) as Reply,
  failed = (e) => ({ type: "error", code: codeOf(e) }) as Reply,
}: HandlerDeps<Result, Input, Reply>) {
  let go: () => void = () => undefined;
  const serve = async (request: { type: "load" }) => {
    await load(input(request));
    // the lock helper calls at once even when the card is free: only a wait that lasts is worth saying
    let waiting: ReturnType<typeof setTimeout> | undefined;
    await withLock(async () => {
      clearTimeout(waiting);
      waiting = 0 as never; // granted: a later call says nothing
      const started = new Promise<void>((resolve) => (go = resolve));
      post({ type: "loaded" } as Reply);
      await started;
      post({ type: "progress", progress: { stage: "run", fraction: 0 } } as Reply);
      post(done(await run()));
    }, () => (waiting ??= setTimeout(() => post({ type: "progress", progress: { stage: "wait", fraction: 0 } } as Reply), 500)));
  };
  return (request: { type: "load" } | { type: "go" } | WorkerRequest) => {
    if (request.type === "go") return go();
    serve(request).catch((e: unknown) => post(failed(e)));
  };
}
