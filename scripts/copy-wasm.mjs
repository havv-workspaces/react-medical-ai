// Puts the wasm packages built in the Rust repo at vendor/wasm (with its findings contract) and vendor/film
// (release downloads come with CI).
import { copyFileSync, cpSync, existsSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rust = resolve(root, "../../../rust/apps/medical-ai");
// both are checked before either folder is replaced
const packages = [["imgcore-wasm", "wasm"], ["film-wasm", "film"]].map(([crate, folder]) => ({ crate, folder, source: resolve(rust, "crates", crate, "pkg") }));
for (const { crate, source } of packages) {
  if (!existsSync(resolve(source, `medical_ai_${crate.replace("-", "_")}_bg.wasm`))) {
    console.error(`copy-wasm: ${source} is missing; build it first: wasm-pack build crates/${crate} --target web --release (in rust/apps/medical-ai)`);
    process.exit(1);
  }
}
for (const { folder, source } of packages) {
  const to = resolve(root, "vendor", folder);
  rmSync(to, { recursive: true, force: true });
  cpSync(source, to, { recursive: true });
}
copyFileSync(resolve(rust, "contracts/findings.json"), resolve(root, "vendor/wasm/findings.json"));
