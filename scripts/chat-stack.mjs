// For `pnpm e2e:chat`: the four Workers on port 8817, with a fake model and fake retrieval, from the sibling
// Rust repo. The built site must be in dist/.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const rust = resolve(root, "../../../rust/apps/medical-ai");
const wrangler =
  process.env.WRANGLER_JS ??
  (process.platform === "win32"
    ? `${process.env.APPDATA}/npm/node_modules/wrangler/bin/wrangler.js`
    : join(execFileSync("npm", ["root", "-g"]).toString().trim(), "wrangler/bin/wrangler.js"));
// wrangler runs the gateway's build command where it is started
const cwd = join(rust, "crates/gateway");
const chat = join(rust, "services/chat/wrangler.fake.toml");
// one fixed folder, emptied at each start: Playwright kills this process, so nothing can be removed on exit
const state = join(root, "node_modules/.cache/medical-ai-e2e");
rmSync(state, { recursive: true, force: true });
mkdirSync(state, { recursive: true });
execFileSync(process.execPath, [wrangler, "d1", "migrations", "apply", "medical-ai", "--local", "--persist-to", state, "-c", chat], { cwd, stdio: "inherit" });
const child = spawn(
  process.execPath,
  [
    wrangler,
    "dev",
    ...[join(root, "wrangler.toml"), join(cwd, "wrangler.toml"), chat, join(rust, "tests/stack/wrangler.toml")].flatMap((c) => ["-c", c]),
    "--port",
    "8817",
    "--persist-to",
    state,
  ],
  {
    cwd,
    stdio: "inherit",
    // --var and --env-file reach only the first Worker (the web one); the others read the process environment.
    // The first value is Cloudflare's public test secret: it accepts every token.
    env: {
      ...process.env,
      CLOUDFLARE_INCLUDE_PROCESS_ENV: "true",
      // the public test pair: the real site key in the gateway config does not work on localhost
      TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
      TURNSTILE_SECRET: "1x0000000000000000000000000000000AA",
      ADDRESS_HMAC_KEY: "local-e2e-only",
    },
  },
);
child.on("exit", (code) => process.exit(code ?? 1));
