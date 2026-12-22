// Puts the wasm package built in the Rust repo, and its findings contract, at vendor/wasm (release downloads
// come with CI).
import { copyFileSync, cpSync, existsSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rust = resolve(root, "../../../rust/apps/medical-ai");
const source = resolve(rust, "crates/imgcore-wasm/pkg");
if (!existsSync(resolve(source, "medical_ai_imgcore_wasm_bg.wasm"))) {
  console.error(`copy-wasm: ${source} is missing; build it first: wasm-pack build crates/imgcore-wasm --target web --release (in rust/apps/medical-ai)`);
  process.exit(1);
}
const to = resolve(root, "vendor/wasm");
rmSync(to, { recursive: true, force: true });
cpSync(source, to, { recursive: true });
copyFileSync(resolve(rust, "contracts/findings.json"), resolve(to, "findings.json"));
