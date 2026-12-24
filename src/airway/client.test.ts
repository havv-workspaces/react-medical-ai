import { describe, expect, it, vi } from "vitest";
import { findAirway } from "./client";
import type { AirwayProgress, WorkerRequest, WorkerResponse } from "./types";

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
  const seen: AirwayProgress[] = [];
  const planes = new ArrayBuffer(16);
  const solid = new ArrayBuffer(8);
  const result = findAirway(planes, solid, { on: (p) => seen.push(p), beforeRun, signal: abort.signal, spawn: () => worker as unknown as Worker });
  return { worker, abort, seen, planes, solid, result };
}
const done = { planes: new Uint8Array(1), full: [1, 1, 1] as [number, number, number], solid: new ArrayBuffer(1), thick: false };

describe("findAirway", () => {
  it("sends a copy, waits for the page before the run, and ends the worker", async () => {
    let free!: () => void;
    const { worker, seen, planes, solid, result } = start(() => new Promise<void>((r) => (free = r)));
    expect(worker.sent).toHaveLength(1);
    expect(worker.sent[0]).toMatchObject({ type: "load" });
    expect((worker.sent[0] as { planes: ArrayBuffer }).planes).not.toBe(planes);
    expect((worker.sent[0] as { solid: ArrayBuffer }).solid).not.toBe(solid);
    worker.say({ type: "progress", progress: { stage: "download", fraction: 0.5 } });
    worker.say({ type: "loaded" });
    await tick();
    expect(worker.sent).toHaveLength(1); // no "go" until the page has freed the memory
    free();
    await tick();
    expect(worker.sent[1]).toEqual({ type: "go" });
    worker.say({ type: "progress", progress: { stage: "run", fraction: 1 } });
    worker.say({ type: "done", result: done });
    expect(await result).toBe(done);
    expect(seen.map((p) => p.stage)).toEqual(["download", "run"]);
    expect(worker.terminated).toBe(true);
  });

  it("gives null when there is no tree", async () => {
    const { worker, result } = start();
    worker.say({ type: "done", result: null });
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
    await expect(findAirway(new ArrayBuffer(1), new ArrayBuffer(1), { on: () => undefined, beforeRun: async () => undefined, signal: AbortSignal.abort(), spawn })).rejects.toMatchObject({ name: "AbortError" });
    expect(spawn).not.toHaveBeenCalled();
  });

  it("maps a failed worker and its error answer", async () => {
    // an error before the worker ever spoke: its file could not be had (a new deploy, or offline)
    const a = start();
    a.worker.onerror!();
    await expect(a.result).rejects.toThrow("airway_unavailable");
    const c = start();
    c.worker.say({ type: "progress", progress: { stage: "download", fraction: 0 } });
    c.worker.onerror!();
    await expect(c.result).rejects.toThrow("airway_failed");
    const b = start();
    b.worker.say({ type: "error", code: "airway_memory" });
    await expect(b.result).rejects.toThrow("airway_memory");
    expect(b.worker.terminated).toBe(true);
  });
});
