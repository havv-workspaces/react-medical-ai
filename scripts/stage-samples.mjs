// Puts the two sample CTs into dist/models/, in the same parts-and-manifest form as the models, so the page loads
// them with @workspaces/shared/ml. They are built locally by python-medical-ai (samples/make.py) and pinned in
// samples.lock; the shared fetcher is not used because its licence list has no CC BY and they have no download URL.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installModel } from "@workspaces/shared/tools/fetch-models.mjs";

/** Every file is checked before the first one is written. */
export function stageSamples({ root, source, out, env = process.env }) {
  if (env.SKIP_MODELS) {
    console.log("samples: SKIP_MODELS is set; not staging (the sample CTs need dist/models)");
    return;
  }
  const { models } = JSON.parse(readFileSync(join(root, "samples.lock"), "utf8"));
  const checked = models.map((model) => {
    const path = join(source, `${model.id}.nii.gz`);
    if (!existsSync(path)) throw new Error(`${path} is missing: build it with python-medical-ai samples/make.py`);
    const bytes = readFileSync(path);
    if (bytes.length !== model.bytes) throw new Error(`${model.id}: size ${bytes.length} bytes, pinned ${model.bytes}`);
    const actual = createHash("sha256").update(bytes).digest("hex");
    if (actual !== model.sha256) throw new Error(`${model.id}: SHA-256 ${actual} does not match the pinned ${model.sha256}`);
    return { model, bytes, licenseText: readFileSync(join(root, model.license.file), "utf8") };
  });
  for (const sample of checked) installModel({ ...sample, outDir: out });
  console.log(`samples: ${checked.length} installed`);
}

// realpath on both sides: called through a junction, argv keeps the link while import.meta.url is the target
if (process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  try {
    stageSamples({ root, source: resolve(root, "../../../python/apps/medical-ai/out/samples"), out: resolve(root, "dist/models") });
  } catch (e) {
    console.error(`samples: ${e.message}`);
    process.exit(1);
  }
}
