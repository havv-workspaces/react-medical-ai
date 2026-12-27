import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SAMPLES } from "../src/ct/samples";
// @ts-expect-error plain ESM script without types
import { stageSamples } from "./stage-samples.mjs";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

/** A root with a lock naming two files, "a" and "b", and their sources. */
function setup(files: Record<string, string> = { a: "first file", b: "second file" }) {
  const root = mkdtempSync(join(tmpdir(), "stage-samples-"));
  dirs.push(root);
  const source = join(root, "source");
  mkdirSync(source);
  writeFileSync(join(root, "LICENSE-x"), "licence text");
  const models = Object.entries(files).map(([id, text]) => {
    writeFileSync(join(source, `${id}.nii.gz`), text);
    return { id, feature: "ct-sample", sha256: createHash("sha256").update(text).digest("hex"), bytes: text.length, license: { spdx: "CC-BY-4.0", file: "LICENSE-x" } };
  });
  writeFileSync(join(root, "samples.lock"), JSON.stringify({ version: 1, models }));
  return { root, source, out: join(root, "dist") };
}
const stage = (s: ReturnType<typeof setup>, env: Record<string, string> = {}) => stageSamples({ ...s, env });

describe("stageSamples", () => {
  it("writes each sample as a manifest, parts and its licence", () => {
    const s = setup();
    stage(s);
    const manifest = JSON.parse(readFileSync(join(s.out, "a/manifest.json"), "utf8")) as { bytes: number; parts: { file: string }[] };
    expect(manifest.bytes).toBe(10);
    expect(readFileSync(join(s.out, "a", manifest.parts[0]!.file), "utf8")).toBe("first file");
    expect(readFileSync(join(s.out, "b/LICENSE"), "utf8")).toBe("licence text");
  });

  it("writes nothing when a later file is missing or has another hash", () => {
    const missing = setup();
    rmSync(join(missing.source, "b.nii.gz"));
    expect(() => stage(missing)).toThrow(/b\.nii\.gz/);
    expect(existsSync(missing.out)).toBe(false);

    const changed = setup();
    writeFileSync(join(changed.source, "b.nii.gz"), "second fil3");
    expect(() => stage(changed)).toThrow(/b: SHA-256/);
    expect(existsSync(changed.out)).toBe(false);
  });

  it("does nothing with SKIP_MODELS set, even without the files", () => {
    const s = setup();
    rmSync(s.source, { recursive: true });
    stage(s, { SKIP_MODELS: "1" });
    expect(existsSync(s.out)).toBe(false);
  });
});

describe("the committed lock", () => {
  const lock = JSON.parse(readFileSync(new URL("../samples.lock", import.meta.url), "utf8")) as { models: { id: string; bytes: number; license: { spdx: string; file: string } }[] };

  it("pins every file the page asks for, each under 24 MiB and with its licence text", () => {
    const pinned = lock.models.map((m) => m.id);
    for (const sample of SAMPLES) for (const asset of Object.values(sample.asset)) expect(pinned).toContain(asset);
    for (const model of lock.models) {
      expect(model.bytes).toBeLessThanOrEqual(24 * 1024 * 1024);
      const text = readFileSync(new URL(`../${model.license.file}`, import.meta.url), "utf8");
      const sample = SAMPLES.find((s) => Object.values(s.asset).includes(model.id));
      if (!sample) {
        // the brain MRI sample is not one of the CT samples: its own credit
        expect(model.id).toMatch(/^brain-/);
        for (const words of ["Medical Segmentation Decathlon", "BRATS_145"]) expect(text).toContain(words);
        expect(text).toContain("Attribution-ShareAlike 4.0");
        expect(model.license.spdx).toBe("CC-BY-SA-4.0");
        continue;
      }
      expect(text).toContain(sample.credit);
      expect(text).toContain(sample.source);
      expect(text).toContain(sample.licence);
      expect(model.license.spdx).toBe(sample.licence.replace(/ /g, "-"));
    }
  });
});
