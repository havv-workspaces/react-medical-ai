import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { choose, localGoldens, synthetic, type Golden } from "./fixtures";

// Tolerances against Python's scores (plan Global Constraints).
const TOLERANCE = { wasm: 0.01, webgpu: 0.02 };
const findings = JSON.parse(readFileSync(new URL("../vendor/wasm/findings.json", import.meta.url), "utf8")) as { id: string }[];

async function compare(page: Page, golden: Golden): Promise<{ backend: keyof typeof TOLERANCE; worst: number }> {
  await choose(page, `${golden.name}.png`, golden.png);
  await expect(page.locator("[data-testid=score-row]")).toHaveCount(6, { timeout: 60_000 });
  const backend = (await page.getByText("GPU (WebGPU)").count()) ? "webgpu" : "wasm";
  await page.getByRole("button", { name: "Xem đủ 18 dấu hiệu" }).click();
  const shown = await page.locator("[data-testid=score-row]").evaluateAll((rows) => rows.map((r) => [r.getAttribute("data-id")!, Number(r.getAttribute("data-score"))] as const));
  expect(shown).toHaveLength(18);
  const worst = Math.max(...shown.map(([id, score]) => Math.abs(score - golden.scores[findings.findIndex((f) => f.id === id)]!)));
  return { backend, worst };
}

for (const forced of [true, false]) {
  test(`scores match Python (${forced ? "forced WASM" : "as the browser chooses"})`, async ({ page }, info) => {
    test.setTimeout(240_000);
    for (const golden of [synthetic(), ...localGoldens()]) {
      await page.goto(forced ? "/?backend=wasm" : "/");
      const { backend, worst } = await compare(page, golden);
      if (forced) expect(backend).toBe("wasm");
      info.annotations.push({ type: "parity", description: `${golden.name} ${backend} ${worst.toFixed(4)}` });
      console.log(`parity ${info.project.name} ${golden.name} ${backend} max|diff|=${worst.toFixed(4)}`);
      expect(worst, `${golden.name} on ${backend}`).toBeLessThanOrEqual(TOLERANCE[backend]);
    }
  });
}
