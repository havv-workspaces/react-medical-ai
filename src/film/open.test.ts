import { describe, expect, it, vi } from "vitest";
import { createFilmOpener, isDicom } from "./open";
import type { FilmRequest, FilmResponse } from "./types";

class FakeWorker {
  onmessage: ((e: MessageEvent<FilmResponse>) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: FilmRequest[] = [];
  terminated = false;
  postMessage(m: FilmRequest) {
    this.sent.push(m);
  }
  terminate() {
    this.terminated = true;
  }
  answer(m: FilmResponse) {
    this.onmessage?.({ data: m } as MessageEvent<FilmResponse>);
  }
}

const dicom = (name = "patient-a.dcm") => {
  const bytes = new Uint8Array(200);
  bytes.set([0x44, 0x49, 0x43, 0x4d], 128);
  return new File([bytes], name);
};
const done: FilmResponse = { type: "done", png: new Blob(["png"], { type: "image/png" }), width: 300, height: 260, autoContrast: true };
const tick = () => new Promise((r) => setTimeout(r, 0));

function opener(timeoutMs?: number, loadTimeoutMs?: number) {
  const workers: FakeWorker[] = [];
  const films = createFilmOpener(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w as unknown as Worker;
  }, timeoutMs, loadTimeoutMs);
  return { films, workers };
}

describe("isDicom", () => {
  it("looks for DICM after the preamble, not at the name", async () => {
    expect(await isDicom(dicom("x.png"))).toBe(true);
    expect(await isDicom(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])], "a.dcm"))).toBe(false);
    expect(await isDicom(new File([new Uint8Array(10)], "a.dcm"))).toBe(false);
  });
});

describe("createFilmOpener", () => {
  it("gives the picture as film.png whatever the file was called, and drops the worker", async () => {
    const { films, workers } = opener();
    const opened = films.open(dicom("nguyen-van-a.dcm"));
    await tick();
    workers[0]!.answer(done);
    await expect(opened).resolves.toMatchObject({ width: 300, height: 260, autoContrast: true });
    const { file } = await opened;
    expect([file.name, file.type]).toEqual(["film.png", "image/png"]);
    // the parsed tags go with the worker
    expect(workers[0]!.terminated).toBe(true);
  });

  it("refuses a file over 30 MB without starting a worker", async () => {
    const { films, workers } = opener();
    await expect(films.open(new File([new Uint8Array(30 * 1024 * 1024 + 1)], "big.dcm"))).rejects.toThrow("file_too_large");
    expect(workers).toHaveLength(0);
  });

  it("lets only the newest file through", async () => {
    const { films, workers } = opener();
    const first = expect(films.open(dicom())).rejects.toMatchObject({ name: "AbortError" });
    await tick();
    const second = films.open(dicom());
    await first;
    expect(workers[0]!.terminated).toBe(true);
    await tick();
    workers[1]!.answer(done);
    await expect(second).resolves.toMatchObject({ width: 300 });
  });

  it("passes the worker's code on", async () => {
    const { films, workers } = opener();
    const run = films.open(dicom());
    await tick();
    workers[0]!.answer({ type: "error", code: "decoder_unavailable" });
    await expect(run).rejects.toThrow("decoder_unavailable");
  });

  it("blames the download, not the file, for anything that goes wrong before the decoder is ready", async () => {
    vi.useFakeTimers();
    try {
      const { films, workers } = opener(1000, 5000);
      const lost = expect(films.open(dicom())).rejects.toThrow("decoder_unavailable");
      await vi.advanceTimersByTimeAsync(0);
      workers[0]!.onerror?.();
      await lost;
      let slow = "pending";
      void films.open(dicom()).catch((e: Error) => (slow = e.message));
      await vi.advanceTimersByTimeAsync(4999);
      // the time allowed to decode has long passed: a slow download is not measured against it
      expect(slow).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      expect(slow).toBe("decoder_unavailable");
      expect(workers.map((w) => w.terminated)).toEqual([true, true]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("calls a decoder that crashes or stays silent a broken file, and starts a new one", async () => {
    vi.useFakeTimers();
    try {
      const { films, workers } = opener(1000, 5000);
      const crashed = expect(films.open(dicom())).rejects.toThrow("corrupt");
      await vi.advanceTimersByTimeAsync(0);
      workers[0]!.answer({ type: "ready" });
      workers[0]!.onerror?.();
      await crashed;
      const silent = expect(films.open(dicom())).rejects.toThrow("corrupt");
      await vi.advanceTimersByTimeAsync(0);
      workers[1]!.answer({ type: "ready" });
      await vi.advanceTimersByTimeAsync(1000);
      await silent;
      expect(workers.map((w) => w.terminated)).toEqual([true, true]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("dispose ends the running job", async () => {
    const { films, workers } = opener();
    const run = expect(films.open(dicom())).rejects.toMatchObject({ name: "AbortError" });
    await tick();
    films.dispose();
    await run;
    expect(workers[0]!.terminated).toBe(true);
  });
});
