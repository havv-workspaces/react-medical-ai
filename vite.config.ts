import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { ortPlugin, serviceWorkerPlugin } from "@workspaces/shared/vite";
import { MEDICAL_PRECACHE, SW_CACHE_PREFIX } from "./src/sw/config.ts";
// @ts-expect-error plain ESM script without types
import { niivueNoGradient } from "./scripts/niivue-no-gradient.mjs";

/** The `/*` block of public/_headers, so `vite preview` (and the e2e suite) runs under the production headers. */
function productionHeaders(): Record<string, string> {
  const out: Record<string, string> = {};
  let inside = false;
  for (const line of readFileSync(new URL("public/_headers", import.meta.url), "utf8").split(/\r?\n/)) {
    if (!line.startsWith(" ")) inside = line === "/*";
    else if (inside && line.includes(":")) out[line.slice(0, line.indexOf(":")).trim()] = line.slice(line.indexOf(":") + 1).trim();
  }
  return out;
}

// The linked shared library resolves its own copy of vite, so the two `build` types differ only in name.
const swBuild = build as unknown as Parameters<typeof serviceWorkerPlugin>[0]["build"];

// Reserved ports: 5210 (dev), 4210 (preview). Never 5173.
export default defineConfig({
  plugins: [
    react(),
    niivueNoGradient(),
    ortPlugin({ ortDist: fileURLToPath(new URL("node_modules/onnxruntime-web/dist", import.meta.url)) }),
    serviceWorkerPlugin({ name: "medical-ai-sw", entry: "src/sw/sw.ts", hashFiles: ["src/sw/sw.ts", "src/sw/config.ts"], cachePrefix: SW_CACHE_PREFIX, precache: MEDICAL_PRECACHE, build: swBuild }),
  ],
  // The shared library is linked from vendor/: force one copy of React.
  resolve: { dedupe: ["react", "react-dom", "lucide-react"] },
  server: { port: 5210, strictPort: true },
  preview: { port: 4210, strictPort: true, headers: productionHeaders() },
  // CSP has no data: for fonts/workers: never inline assets (fonts, wasm).
  build: { assetsInlineLimit: 0 },
  worker: { format: "es" },
  // its worker is found next to its own module; Vite's dev pre-bundle would lose it
  optimizeDeps: { exclude: ["@niivue/dcm2niix"] },
  // (the dev server pre-bundles NiiVue without the step above: memory is higher there than in a build)
  // Playwright specs live in e2e/ and run with `pnpm e2e`, not under vitest.
  test: { exclude: ["e2e/**", "node_modules/**", "dist/**", "vendor/**"] },
});
