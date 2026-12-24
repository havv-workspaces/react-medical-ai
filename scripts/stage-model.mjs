// Until python-medical-ai has a release: put the locally exported models into the download cache that
// fetch-models.mjs reads before it downloads (.cache/models/<sha256>). The fetcher still checks size and hash.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const exports = resolve(root, "../../../python/apps/medical-ai/out");
const { models } = JSON.parse(readFileSync(resolve(root, "models.lock"), "utf8"));

for (const model of models) {
  const source = resolve(exports, `${model.id}.onnx`);
  if (!existsSync(source)) {
    console.log(`stage-model: no local export of ${model.id}; fetch-models will download the release`);
  } else if (createHash("sha256").update(readFileSync(source)).digest("hex") !== model.sha256) {
    console.error(`stage-model: ${source} does not match the hash pinned in models.lock`);
    process.exit(1);
  } else {
    mkdirSync(resolve(root, ".cache/models"), { recursive: true });
    copyFileSync(source, resolve(root, ".cache/models", model.sha256));
  }
}
