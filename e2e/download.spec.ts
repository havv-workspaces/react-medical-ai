import { expect, test } from "@playwright/test";
import { choose, synthetic } from "./fixtures";

// the service worker would answer some of these requests itself, past page routing
test.use({ serviceWorkers: "block" });

const cases = {
  "the model": "**/models/**",
  "the runtime script": "**/ort/*.mjs",
  "the runtime wasm": "**/ort/*.wasm",
};

for (const [what, pattern] of Object.entries(cases)) {
  test(`${what} fails to download: a retry message, and the next try works`, async ({ page, context }) => {
    await context.route(pattern, (route) => route.abort("internetdisconnected"));
    await page.goto("/");
    await choose(page, "film.png", synthetic().png);
    const retry = page.getByRole("button", { name: "Thử lại" });
    await expect(page.getByRole("alert")).toContainText("Không tải được mô hình.");
    await context.unroute(pattern);
    await retry.click();
    await expect(page.locator("[data-testid=score-row]")).toHaveCount(6);
  });
}
