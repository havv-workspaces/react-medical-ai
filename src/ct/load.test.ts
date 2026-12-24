import { afterEach, describe, expect, it, vi } from "vitest";
import { createCtLoader, type CtDeps } from "./load";
import type { CtWorkerRequest, Step, Volume } from "./types";

const LIMITS = { voxels: 1000, axis: 100 };
const volume = (kind: "ct" | "mr" = "ct"): Volume => ({ planes: new ArrayBuffer(8), solid: new ArrayBuffer(8), kind, original: [8, 8, 8], shown: [8, 8, 8], notices: [], range: { level: 0, width: 1 } });
const file = (name: string, size = 1) => new File([new Uint8Array(size)], name);
const entry = (over: object = {}) => ({ CRC: "7", Modality: "CT", Files: 100, Rows: 512, Columns: 512, ...over });
const output = (stem: string, size = 1) => ({ stem, image: Object.assign(file(`${stem}.nii`, size), { relativePath: `${stem}.nii` }) });

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  requests: CtWorkerRequest[] = [];
  terminated = false;
  constructor(private reply: (w: FakeWorker, request: CtWorkerRequest) => void) {
    FakeWorker.all.push(this);
  }
  send(data: unknown) {
    if (!this.terminated) this.onmessage?.({ data });
  }
  postMessage(request: CtWorkerRequest) {
    this.requests.push(request);
    queueMicrotask(() => this.reply(this, request));
  }
  terminate() {
    this.terminated = true;
  }
}
const answer = (w: FakeWorker, request: CtWorkerRequest) => {
  w.send({ type: "ready" });
  if (request.type === "unzip") w.send({ type: "files", files: [file("a.dcm"), file("b.dcm")] });
  else w.send({ type: "volume", volume: volume(request.kind) });
};

function loader(over: Partial<CtDeps> = {}) {
  FakeWorker.all = [];
  const deps: CtDeps = {
    listSeries: vi.fn(async () => [entry()] as never),
    convert: vi.fn(async () => ({ series: [output("v")], exitCode: 0, log: [] as string[] })),
    loadModel: vi.fn(async () => new ArrayBuffer(4)),
    spawn: () => new FakeWorker(answer) as unknown as Worker,
    ...over,
  };
  const steps: Step[] = [];
  const ct = createCtLoader(deps);
  const on = (s: Step) => void steps.push(s);
  return { ct, deps, steps, on, open: (files: File[]) => ct.open(files, LIMITS, on) };
}
const code = (p: Promise<unknown>, want: string) => expect(p).rejects.toThrow(new RegExp(`^${want}$`));
const prepared = () => FakeWorker.all.flatMap((w) => w.requests).filter((r) => r.type === "prepare");

afterEach(() => vi.restoreAllMocks());

describe("open: what goes where", () => {
  it("gives one NIfTI straight to prepare", async () => {
    const l = loader();
    await expect(l.open([file("scan.nii.gz")])).resolves.toMatchObject({ type: "volume" });
    expect(prepared()).toHaveLength(1);
    expect(l.deps.listSeries).not.toHaveBeenCalled();
  });

  it("refuses two NIfTI files", async () => {
    await code(loader().open([file("a.nii"), file("b.NII.GZ")]), "ct_many_nifti");
  });

  it("unpacks a ZIP and then routes what was inside", async () => {
    const l = loader();
    await l.open([file("scan.zip")]);
    expect(FakeWorker.all[0]!.requests[0]!.type).toBe("unzip");
    expect(FakeWorker.all[0]!.terminated).toBe(true);
    expect(vi.mocked(l.deps.listSeries).mock.calls[0]![0].map((f) => f.name)).toEqual(["a.dcm", "b.dcm"]);
  });

  it("starts nothing for over 5,000 files", async () => {
    const l = loader();
    await code(l.open(Array.from({ length: 5001 }, (_, i) => file(`${i}.dcm`))), "ct_many_files");
    expect(FakeWorker.all).toHaveLength(0);
    expect(l.deps.listSeries).not.toHaveBeenCalled();
  });
});

describe("open: DICOM series", () => {
  const list = (entries: object[], over: Partial<CtDeps> = {}) => loader({ listSeries: vi.fn(async () => entries as never), ...over });

  it("offers only CT and MR, most images first", async () => {
    const l = list([entry({ CRC: "1", Files: 10 }), entry({ CRC: "2", Modality: "MR", Files: 40, Rows: 256, Columns: 192 }), entry({ CRC: "3", Modality: "SR" }), entry({ CRC: "4", Modality: undefined })]);
    await expect(l.open([file("x")])).resolves.toEqual({
      type: "choose",
      series: [
        { crc: "2", kind: "MR", images: 40, rows: 256, columns: 192 },
        { crc: "1", kind: "CT", images: 10, rows: 512, columns: 512 },
      ],
    });
    expect(l.deps.convert).not.toHaveBeenCalled();
  });

  it("says why nothing can be viewed", async () => {
    for (const modality of ["CR", "DX", "MG"]) await code(list([entry({ Modality: modality }), entry({ Modality: "SR" })]).open([file("x")]), "ct_xray");
    await code(list([entry({ Modality: "US" })]).open([file("x")]), "ct_not_ct_mr");
    await code(list([]).open([file("x")]), "ct_no_images");
    const exit2 = async () => Promise.reject(new Error("dcm2niix series listing failed (exit code 2): secret-name.dcm"));
    await code(loader({ listSeries: exit2 }).open([file("x")]), "ct_no_images");
  });

  it("opens the only series at once, with these arguments", async () => {
    const l = loader();
    await expect(l.open([file("x")])).resolves.toMatchObject({ type: "volume" });
    const [, options] = vi.mocked(l.deps.convert).mock.calls[0]!;
    expect(options.args).toEqual(["-n", "7", "-z", "n", "-ba", "y", "-b", "n", "-f", "v"]);
    expect(options.timeoutMs).toBe(180_000);
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(l.steps.map((s) => s.step)).toEqual(["list", "convert", "prepare"]);
    expect(prepared()[0]).toMatchObject({ kind: "ct", limits: LIMITS });
  });

  it("converts the picked series, as MR when it is one", async () => {
    const l = list([entry({ CRC: "1" }), entry({ CRC: "2", Modality: "MR", Files: 20 })]);
    await l.open([file("x")]);
    await expect(l.ct.pick("2", LIMITS, l.on)).resolves.toMatchObject({ kind: "mr" });
    expect(vi.mocked(l.deps.convert).mock.calls[0]![1].args.slice(0, 2)).toEqual(["-n", "2"]);
  });

  it("refuses over 1,000 images before converting", async () => {
    const l = list([entry({ Files: 1001 })]);
    await code(l.open([file("x")]), "ct_many_slices");
    expect(l.deps.convert).not.toHaveBeenCalled();
  });

  it("takes the resampled or tilt corrected output, else the largest", async () => {
    for (const [series, want] of [
      [[output("v", 9), output("v_Tilt", 2)], "v_Tilt.nii"],
      [[output("v", 9), output("v_Eq_1", 2)], "v_Eq_1.nii"],
      [[output("va", 2), output("vb", 9)], "vb.nii"],
    ] as const) {
      await loader({ convert: vi.fn(async () => ({ series: [...series], exitCode: 0, log: [] })) }).open([file("x")]);
      expect((prepared()[0] as unknown as { file: File }).file.name).toBe(want);
    }
  });

  it("says when slices may be missing", async () => {
    for (const result of [{ exitCode: 8, log: [] }, { exitCode: 10, log: [] }, { exitCode: 0, log: ["Warning: Interslice distance varies in this volume"] }, { exitCode: 0, log: ["Warning: Missing images? Expected 24 images"] }, { exitCode: 0, log: ["There appear to be missing DICOM images, expected 24"] }, { exitCode: 0, log: ["Missing DICOMs, number of slices estimated (22)"] }]) {
      const opened = await loader({ convert: vi.fn(async () => ({ series: [output("v")], ...result })) }).open([file("x")]);
      expect(opened.type === "volume" && opened.volume.notices).toContain("incomplete");
    }
  });
});

describe("memory", () => {
  it("lets the files go once their volume is made", async () => {
    const l = loader();
    await l.open([file("x")]);
    await code(l.ct.pick("7", LIMITS, l.on), "ct_no_images");
  });
});

describe("harmless log lines", () => {
  it("do not claim that slices are missing", async () => {
    const log = ["Missing transfer syntax: assuming default (1.2.840.10008.1.2)", "DICOM preamble and prefix missing: this is not a valid DICOM image.", "Missing GE protocol data block (0025,101B)"];
    const opened = await loader({ convert: vi.fn(async () => ({ series: [output("v")], exitCode: 0, log })) }).open([file("x")]);
    expect(opened.type === "volume" && opened.volume.notices).toEqual([]);
  });
});

describe("failures", () => {
  const rejects = (message: string) => async () => Promise.reject(new Error(message));

  it("names what could not be loaded or read, and no file", async () => {
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((m) => vi.spyOn(console, m));
    await code(loader({ listSeries: rejects("dcm2niix worker failed to load") }).open([file("patient-a.dcm")]), "ct_reader_unavailable");
    await code(loader({ listSeries: rejects("patient-a.dcm crashed") }).open([file("patient-a.dcm")]), "ct_corrupt");
    const timedOut = async () => Promise.reject(new DOMException("dcm2niix timed out after 180000 ms", "TimeoutError"));
    await code(loader({ convert: timedOut }).open([file("x")]), "ct_memory");
    await code(loader({ convert: rejects("Aborted(OOM)") }).open([file("x")]), "ct_memory");
    await code(loader({ convert: rejects("RuntimeError: unreachable at patient-a.dcm") }).open([file("patient-a.dcm")]), "ct_corrupt");
    await code(loader({ convert: vi.fn(async () => ({ series: [], exitCode: 1, log: ["patient-a.dcm"] })) }).open([file("patient-a.dcm")]), "ct_corrupt");
    const noWorker = () => new FakeWorker((w) => w.onerror?.()) as unknown as Worker;
    await code(loader({ spawn: noWorker }).open([file("patient-a.nii")]), "ct_reader_unavailable");
    const crash = () => new FakeWorker((w) => (w.send({ type: "ready" }), w.onerror?.())) as unknown as Worker;
    await code(loader({ spawn: crash }).open([file("patient-a.nii")]), "ct_corrupt");
    const coded = () => new FakeWorker((w) => w.send({ type: "error", code: "ct_colour" })) as unknown as Worker;
    await code(loader({ spawn: coded }).open([file("patient-a.nii")]), "ct_colour");
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain("patient-a");
  });

  it("downloads a sample with progress, or says it cannot", async () => {
    const loadModel: CtDeps["loadModel"] = vi.fn(async (_id, o) => {
      o.onProgress?.({ loaded: 1, total: 4, cached: false });
      return new ArrayBuffer(4);
    });
    const l = loader({ loadModel });
    await expect(l.ct.sample("ct-s1100", LIMITS, l.on)).resolves.toMatchObject({ kind: "ct" });
    expect(vi.mocked(loadModel).mock.calls[0]![0]).toBe("ct-s1100");
    expect(l.steps).toContainEqual({ step: "download", fraction: 0.25 });
    await code(loader({ loadModel: rejects("model_unavailable") }).ct.sample("ct-s1100", LIMITS, () => undefined), "ct_sample_unavailable");
  });
});

describe("superseded jobs", () => {
  it("say nothing more once they were ended", async () => {
    let finish!: (bytes: ArrayBuffer) => void;
    const l = loader({ loadModel: () => new Promise((resolve) => (finish = resolve)) });
    const first = l.ct.sample("ct-s1100", LIMITS, l.on);
    first.catch(() => undefined);
    l.ct.cancel();
    finish(new ArrayBuffer(4));
    await new Promise((r) => setTimeout(r, 0));
    expect(l.steps.map((s) => s.step)).toEqual(["download"]);
    expect(FakeWorker.all).toHaveLength(0);
  });

  it("forget the files of the scan before", async () => {
    const l = loader({ listSeries: vi.fn(async () => [entry({ CRC: "1" }), entry({ CRC: "2" })] as never) });
    await l.open([file("x")]);
    await l.open([file("scan.nii")]);
    await code(l.ct.pick("1", LIMITS, l.on), "ct_no_images");
  });

  it("do not keep a listing that arrives late", async () => {
    let finish!: (s: never) => void;
    const listSeries = vi.fn(() => new Promise<never>((resolve) => (finish = resolve)));
    const l = loader({ listSeries });
    const first = l.open([file("x")]);
    first.catch(() => undefined);
    await vi.waitFor(() => expect(listSeries).toHaveBeenCalled());
    l.ct.cancel();
    finish([entry()] as never);
    await new Promise((r) => setTimeout(r, 0));
    expect(l.deps.convert).not.toHaveBeenCalled();
  });
});

describe("cancel", () => {
  const aborted = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ name: "AbortError" });
  const never = () => new Promise<never>(() => undefined);

  it("a newer call, or cancel(), ends the converter", async () => {
    for (const next of ["open", "cancel"] as const) {
      const convert = vi.fn(never);
      const l = loader({ convert });
      const first = l.open([file("x")]);
      await vi.waitFor(() => expect(convert).toHaveBeenCalled());
      const done = aborted(first);
      if (next === "open") void l.open([file("y")]).catch(() => undefined);
      else l.ct.cancel();
      await done;
      expect((convert.mock.calls[0] as unknown as [File[], { signal: AbortSignal }])[1].signal.aborted).toBe(true);
    }
  });

  it("terminates the worker of the job it ends", async () => {
    const l = loader({ spawn: () => new FakeWorker(() => undefined) as unknown as Worker });
    const first = l.open([file("a.nii")]);
    await vi.waitFor(() => expect(FakeWorker.all[0]?.requests).toHaveLength(1));
    const done = aborted(first);
    l.ct.cancel();
    await done;
    expect(FakeWorker.all[0]!.terminated).toBe(true);
  });
});
