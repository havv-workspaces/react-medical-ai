import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { png } from "./fixtures";

/** Slices of the BRISC test set and Python's scores for them: local only (python-medical-ai out/tumour/make.py). */
const local = "../../../python/apps/medical-ai/out/tumour";
const give = (page: Page, name: string, mimeType: string, buffer: Buffer) => page.getByTestId("tumour-file").setInputFiles({ name, mimeType, buffer });
const drawn = (page: Page) =>
  page.getByTestId("tumour-outline").evaluate((c: HTMLCanvasElement) => c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.filter((v, i) => i % 4 === 3 && v > 0).length);
/** Nothing may leave the machine or break the policy. */
function watch(page: Page, baseURL: string) {
  const bad: string[] = [];
  page.on("console", (m) => m.type() === "error" && bad.push(m.text()));
  page.on("pageerror", (e) => bad.push(e.message));
  page.context().on("request", (r) => !r.url().startsWith(baseURL) && !r.url().startsWith("blob:") && bad.push(r.url()));
  return bad;
}
const picture = (colour: boolean) => {
  const rgba = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < 256 * 256; i++) {
    const v = Math.max(0, 200 - Math.hypot((i % 256) - 128, Math.floor(i / 256) - 128));
    rgba.set([v, colour ? 0 : v, colour ? 0 : v, 255], i * 4);
  }
  return png(rgba, 256, 256);
};

test.describe("tumour type from one slice", () => {
  test.use({ serviceWorkers: "block" });
  test.beforeEach(({}, info) => test.skip(info.project.name.includes("mobile")));

  test("a grey picture is scored, a coloured one is refused", async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    const bad = watch(page, baseURL!);
    await page.goto("/#brain");
    await give(page, "a.png", "image/png", picture(false));
    await expect(page.getByTestId("tumour-result")).toBeVisible({ timeout: 120_000 });
    await page.locator(".ct-side button").last().click();
    await give(page, "b.png", "image/png", picture(true));
    await expect(page.getByRole("alert")).toContainText("Ảnh có màu", { timeout: 60_000 });
    expect(bad).toEqual([]);
  });

  test("a sample slice is labelled, scored and credited", async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    const bad = watch(page, baseURL!);
    await page.goto("/#brain");
    await page.getByTestId("tumour-sample-glioma").click();
    const result = page.getByTestId("tumour-result");
    await expect(result).toBeVisible({ timeout: 120_000 });
    await expect(result).toHaveAttribute("data-top", "glioma");
    await expect(result).toContainText("Ảnh mẫu từ BRISC 2025, CC BY 4.0.");
    expect(await drawn(page)).toBeGreaterThan(200);
    // the whole slice is on the stage, on a short screen too
    await page.setViewportSize({ width: 1280, height: 720 });
    const stage = (await page.locator(".ct-stage").boundingBox())!;
    const slice = (await page.getByTestId("tumour-outline").boundingBox())!;
    expect(slice.y).toBeGreaterThanOrEqual(stage.y);
    expect(slice.y + slice.height).toBeLessThanOrEqual(stage.y + stage.height + 0.5);
    expect(slice.width).toBeCloseTo(slice.height, 0);
    await page.screenshot({ path: test.info().outputPath("sample.png") });
    expect(bad).toEqual([]);
  });

  test("BRISC test slices: the type, the scores Python gave and an outline", async ({ page, baseURL }, info) => {
    test.skip(!existsSync(`${local}/scores.json`), "no local reference slices");
    test.setTimeout(300_000);
    const bad = watch(page, baseURL!);
    const reference = JSON.parse(readFileSync(`${local}/scores.json`, "utf8")) as Record<string, number[]>;
    for (const [name, scores] of Object.entries(reference)) {
      await page.goto("/#brain");
      await page.reload();
      await give(page, `${name}.jpg`, "image/jpeg", readFileSync(`${local}/${name}.jpg`));
      const result = page.getByTestId("tumour-result");
      await expect(result).toBeVisible({ timeout: 120_000 });
      await expect(result).toHaveAttribute("data-top", name);
      const shown = (await result.locator(".brain-region > :last-child").allTextContents()).map((s) => Number(s.replace(",", ".")));
      scores.forEach((want, i) => expect(Math.abs(shown[i]! - want), `${name} class ${i}: ${shown[i]} against ${want}`).toBeLessThan(0.04));
      expect(await drawn(page)).toBeGreaterThan(200);
      await page.screenshot({ path: info.outputPath(`${name}.png`) });
    }
    expect(bad).toEqual([]);
  });
});
