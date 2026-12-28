import { describe, expect, it } from "vitest";
import { createCxrClient, MAX_FILE_BYTES } from "./client";
import type { AnalyseRequest, CxrRequest, CxrResponse, CxrResult } from "./types";

class FakeWorker {
  onmessage: ((e: MessageEvent<CxrResponse>) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: AnalyseRequest[] = [];
  terminated = false;
  warms: CxrRequest[] = [];
  postMessage(m: CxrRequest) {
    if (m.type === "warm") this.warms.push(m);
    else this.sent.push(m);
  }
  terminate() {
    this.terminated = true;
  }
  answer(m: CxrResponse) {
    this.onmessage?.({ data: m } as MessageEvent<CxrResponse>);
  }
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const file = (head: number[] | string, name = "x.png") => new File([typeof head === "string" ? head : new Uint8Array(head)], name);
const result = (at: string) => ({ at }) as CxrResult;
const tick = () => new Promise((r) => setTimeout(r, 0));

function client() {
  const workers: FakeWorker[] = [];
  const spawn = () => {
    const w = new FakeWorker();
    workers.push(w);
    return w as unknown as Worker;
  };
  return { cxr: createCxrClient(spawn), workers };
}

describe("createCxrClient", () => {
  it("starts a fresh worker after a failed download: a failed import stays failed in the old one", async () => {
    const { cxr, workers } = client();
    for (const code of ["model_unavailable", "model_corrupt"] as const) {
      const failed = cxr.analyse(file(PNG), () => undefined);
      await tick();
      const worker = workers.at(-1)!;
      worker.answer({ id: worker.sent.at(-1)!.id, type: "error", code });
      await expect(failed).rejects.toThrow(code);
      expect(worker.terminated).toBe(true);
    }
    void cxr.analyse(file(PNG), () => undefined).catch(() => undefined);
    await tick();
    expect(workers).toHaveLength(3);
  });

  it("checks_type_by_magic_bytes", async () => {
    const { cxr, workers } = client();
    await expect(cxr.analyse(file("%PDF-1.7 not an image", "scan.png"), () => undefined)).rejects.toThrow("unsupported_type");
    expect(workers).toHaveLength(0);
  });

  it("accepts PNG, JPEG and WebP by their first bytes, whatever the name says", async () => {
    const { cxr, workers } = client();
    for (const head of [PNG, [0xff, 0xd8, 0xff, 0xe0], [...Buffer.from("RIFF\0\0\0\0WEBPVP8 ")]]) {
      void cxr.analyse(file(head, "no-extension"), () => undefined).catch(() => undefined);
      await tick();
    }
    expect(workers[0]!.sent).toHaveLength(3);
  });

  it("rejects_over_30_mb before decoding", async () => {
    const { cxr, workers } = client();
    const big = new Uint8Array(MAX_FILE_BYTES + 1);
    big.set(PNG);
    await expect(cxr.analyse(new File([big], "big.png"), () => undefined)).rejects.toThrow("file_too_large");
    expect(MAX_FILE_BYTES).toBe(30 * 1024 * 1024);
    expect(workers).toHaveLength(0);
  });

  it("does not measure a PNG the page made itself against the file limit", async () => {
    const { cxr, workers } = client();
    const big = new Uint8Array(MAX_FILE_BYTES + 1);
    big.set(PNG);
    const png = new File([big], "film.png");
    void cxr.analyse(png, () => undefined, { derived: true }).catch(() => undefined);
    await tick();
    expect(workers[0]!.sent).toHaveLength(1);
    await expect(cxr.analyse(png, () => undefined)).rejects.toThrow("file_too_large");
  });

  it("warms a worker that the next file then uses", async () => {
    const { cxr, workers } = client();
    cxr.warm();
    expect(workers[0]!.warms).toEqual([{ type: "warm", forceWasm: false, anyKind: false }]);
    void cxr.analyse(file(PNG), () => undefined).catch(() => undefined);
    await tick();
    expect(workers).toHaveLength(1);
    expect(workers[0]!.sent).toHaveLength(1);
  });

  it("drops a worker whose warm-up failed, unless a file is already waiting on it", async () => {
    const { cxr, workers } = client();
    cxr.warm();
    workers[0]!.answer({ type: "warm_failed" });
    expect(workers[0]!.terminated).toBe(true);
    cxr.warm();
    void cxr.analyse(file(PNG), () => undefined).catch(() => undefined);
    await tick();
    workers[1]!.answer({ type: "warm_failed" });
    expect(workers[1]!.terminated).toBe(false);
  });

  it("drops_stale_result", async () => {
    const { cxr, workers } = client();
    const first = cxr.analyse(file(PNG), () => undefined);
    const firstOutcome = expect(first).rejects.toMatchObject({ name: "AbortError" });
    await tick();
    const seen: string[] = [];
    const second = cxr.analyse(file(PNG), (p) => seen.push(p.stage));
    await tick();
    await firstOutcome;
    const worker = workers[0]!;
    const [a, b] = worker.sent;
    worker.answer({ id: a!.id, type: "progress", progress: { stage: "infer" } });
    worker.answer({ id: a!.id, type: "done", result: result("first") });
    worker.answer({ id: b!.id, type: "progress", progress: { stage: "prepare" } });
    worker.answer({ id: b!.id, type: "done", result: result("second") });
    await expect(second).resolves.toMatchObject({ at: "second" });
    expect(seen).toEqual(["prepare"]);
  });

  it("rejects with the worker's code", async () => {
    const { cxr, workers } = client();
    const run = cxr.analyse(file(PNG), () => undefined);
    await tick();
    workers[0]!.answer({ id: workers[0]!.sent[0]!.id, type: "error", code: "not_grayscale" });
    await expect(run).rejects.toThrow("not_grayscale");
  });

  it("starts a new worker after one crashes", async () => {
    const { cxr, workers } = client();
    const run = cxr.analyse(file(PNG), () => undefined);
    await tick();
    workers[0]!.onerror?.();
    await expect(run).rejects.toThrow("inference_failed");
    expect(workers[0]!.terminated).toBe(true);
    void cxr.analyse(file(PNG), () => undefined).catch(() => undefined);
    await tick();
    expect(workers).toHaveLength(2);
    cxr.dispose();
    expect(workers[1]!.terminated).toBe(true);
  });
});

describe("release", () => {
  it("ends an idle worker, which gives its graphics memory back, and the next file starts another", async () => {
    const { cxr, workers } = client();
    cxr.warm();
    cxr.release();
    expect(workers[0]!.terminated).toBe(true);
    void cxr.analyse(file(PNG), () => undefined).catch(() => undefined);
    await tick();
    expect(workers).toHaveLength(2);
  });

  it("leaves a worker that is scoring a film alone", async () => {
    const { cxr, workers } = client();
    const scored = cxr.analyse(file(PNG), () => undefined);
    await tick();
    cxr.release();
    expect(workers[0]!.terminated).toBe(false);
    workers[0]!.answer({ id: workers[0]!.sent[0]!.id, type: "done", result: result("now") });
    await expect(scored).resolves.toMatchObject({ at: "now" });
  });
});

describe("reclaim", () => {
  it("lets the model be warmed again once the other one is done with the card", () => {
    const { cxr, workers } = client();
    cxr.release();
    cxr.reclaim();
    cxr.warm();
    expect(workers[0]!.warms).toHaveLength(1);
  });

  it("is not needed to free a worker that was scoring when the card was asked for", async () => {
    const { cxr, workers } = client();
    const scored = cxr.analyse(file(PNG), () => undefined);
    await tick();
    cxr.release();
    workers[0]!.answer({ id: workers[0]!.sent[0]!.id, type: "done", result: result("now") });
    await expect(scored).resolves.toMatchObject({ at: "now" });
    expect(workers[0]!.terminated).toBe(true);
  });
});

describe("release and warm", () => {
  it("warms nothing while the card is given away, until a film asks for it again", async () => {
    const { cxr, workers } = client();
    cxr.release();
    cxr.warm();
    expect(workers).toHaveLength(0);
    void cxr.analyse(file(PNG), () => undefined).catch(() => undefined);
    await tick();
    expect(workers).toHaveLength(1);
    cxr.warm();
    expect(workers[0]!.warms).toHaveLength(1);
  });
});
