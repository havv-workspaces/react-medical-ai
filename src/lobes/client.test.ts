import { describe, expect, it, vi } from "vitest";
import { findLobes } from "./client";
import type { LobesProgress, WorkerRequest, WorkerResponse } from "./types";

class FakeWorker {
  onmessage: ((e: { data: WorkerResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: WorkerRequest[] = [];
  terminated = false;
  postMessage(message: WorkerRequest) {
    this.sent.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  say(data: WorkerResponse) {
    this.onmessage!({ data });
  }
}
const tick = () => new Promise((r) => setTimeout(r));
function start(beforeRun: () => Promise<void> = async () => undefined) {
  const worker = new FakeWorker();
  const abort = new AbortController();
  const seen: LobesProgress[] = [];
  const planes = new ArrayBuffer(16);
  const result = findLobes(planes, { on: (p) => seen.push(p), beforeRun, signal: abort.signal, spawn: () => worker as unknown as Worker });
  return { worker, abort, seen, planes, result };
}
const done = { planes: new Uint8Array(1), full: [1, 1, 1] as [number, number, number], solid: new ArrayBuffer(1) };

describe("findLobes", () => {
  it("sends a copy, waits for the page before the run, and ends the worker", async () => {
    let free!: () => void;
    const { worker, seen, planes, result } = start(() => new Promise<void>((r) => (free = r)));
    expect(worker.sent).toHaveLength(1);
    expect(worker.sent[0]).toMatchObject({ type: "load" });
    expect((worker.sent[0] as { planes: ArrayBuffer }).planes).not.toBe(planes);
    worker.say({ type: "progress", progress: { stage: "download", fraction: 0.5 } });
    worker.say({ type: "loaded" });
    await tick();
    expect(worker.sent).toHaveLength(1); // no "go" until the page has freed the memory
    free();
    await tick();
    expect(worker.sent[1]).toEqual({ type: "go" });
    worker.say({ type: "progress", progress: { stage: "run", fraction: 1 } });
    worker.say({ type: "done", labels: done });
    expect(await result).toBe(done);
    expect(seen.map((p) => p.stage)).toEqual(["download", "run"]);
    expect(worker.terminated).toBe(true);
  });

  it("waits for the memory of a large scan to come back before answering", async () => {
    vi.useFakeTimers();
    try {
      for (const [bytes, wait] of [[1000, 0], [100_000_000, 2500]] as const) {
        const worker = new FakeWorker();
        const abort = new AbortController();
        let answered = false;
        const result = findLobes(new ArrayBuffer(bytes), { on: () => undefined, beforeRun: async () => undefined, signal: abort.signal, spawn: () => worker as unknown as Worker });
        void result.then(() => (answered = true));
        worker.say({ type: "done", labels: done });
        expect(worker.terminated).toBe(true); // at once: it is the worker that holds the memory
        await vi.advanceTimersByTimeAsync(Math.max(0, wait - 1));
        if (wait) expect(answered).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(answered).toBe(true);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("can still be cancelled while it waits", async () => {
    const worker = new FakeWorker();
    const abort = new AbortController();
    const result = findLobes(new ArrayBuffer(100_000_000), { on: () => undefined, beforeRun: async () => undefined, signal: abort.signal, spawn: () => worker as unknown as Worker });
    worker.say({ type: "done", labels: done });
    abort.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
  });

  it("gives null for a scan without lungs", async () => {
    const { worker, result } = start();
    worker.say({ type: "done", labels: null });
    expect(await result).toBeNull();
  });

  it("ends the worker when aborted, and never says go afterwards", async () => {
    let free!: () => void;
    const { worker, abort, result } = start(() => new Promise<void>((r) => (free = r)));
    worker.say({ type: "loaded" });
    abort.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.terminated).toBe(true);
    free();
    await tick();
    expect(worker.sent).toHaveLength(1);
  });

  it("does not start a worker for a signal that is already aborted", async () => {
    const spawn = vi.fn();
    await expect(findLobes(new ArrayBuffer(1), { on: () => undefined, beforeRun: async () => undefined, signal: AbortSignal.abort(), spawn })).rejects.toMatchObject({ name: "AbortError" });
    expect(spawn).not.toHaveBeenCalled();
  });

  it("maps a failed worker and its error answer", async () => {
    const a = start();
    a.worker.onerror!();
    await expect(a.result).rejects.toThrow("lobes_failed");
    const b = start();
    b.worker.say({ type: "error", code: "lobes_memory" });
    await expect(b.result).rejects.toThrow("lobes_memory");
    expect(b.worker.terminated).toBe(true);
  });
});
