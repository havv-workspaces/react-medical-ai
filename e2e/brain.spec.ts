import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const sample = (name: string) => readFileSync(`../../../python/apps/medical-ai/out/samples/brain-${name}.nii.gz`);
const painted = (page: Page, label: number) => page.evaluate((label) => (window as unknown as { __ct?: { painted(label: number): number } }).__ct?.painted(label) ?? -1, label);
const find = (page: Page) => page.getByRole("button", { name: "Tìm vùng u" });
const choose = (page: Page, sequence: string, buffer: Buffer) => page.getByTestId(`brain-${sequence}`).setInputFiles({ name: `${sequence}.nii.gz`, mimeType: "application/gzip", buffer });
/** Nothing may leave the machine or break the policy. */
function watch(page: Page, baseURL: string) {
  const bad: string[] = [];
  page.on("console", (m) => m.type() === "error" && bad.push(m.text()));
  page.on("pageerror", (e) => bad.push(e.message));
  page.context().on("request", (r) => !r.url().startsWith(baseURL) && !r.url().startsWith("blob:") && bad.push(r.url()));
  return bad;
}

test.describe("brain tumour regions", () => {
  test.use({ serviceWorkers: "block" });
  test.beforeEach(({}, info) => test.skip(info.project.name.includes("mobile")));

  test("the sample case: three regions with the volumes Python measured", async ({ page, baseURL }, info) => {
    test.setTimeout(300_000);
    const bad = watch(page, baseURL!);
    await page.goto("/#brain");
    await page.getByRole("button", { name: "Xem ca mẫu" }).click();
    await find(page).click();
    await expect(page.locator(".brain-region")).toHaveCount(3, { timeout: 120_000 });
    const ml = (await page.locator(".brain-region b").allTextContents()).map((s) => Number(s.replace(" mL", "").replace(",", ".")));
    // spikes/p6/mri, case 145 at 128x96x96 on the processor: swelling, core, enhancing
    [18.2, 43.7, 31.6].forEach((want, i) => expect(Math.abs(ml[i]! - want), `region ${i}: ${ml[i]} mL`).toBeLessThan(want * 0.03));
    for (const label of [1, 3, 5]) await expect.poll(() => painted(page, label)).toBeGreaterThan(1000);
    await page.screenshot({ path: info.outputPath("brain.png") });
    // another sequence under the same marks
    await page.getByRole("radio", { name: "FLAIR" }).or(page.getByRole("button", { name: "FLAIR", exact: true })).click();
    await expect.poll(() => painted(page, 1)).toBeGreaterThan(1000);
    expect(bad).toEqual([]);
  });

  test("a visitor's four files: asked first, and refused when they are not stripped", async ({ page, baseURL }) => {
    const bad = watch(page, baseURL!);
    await page.goto("/#brain");
    for (const sequence of ["t1", "t1c", "t2"]) await choose(page, sequence, sample(sequence));
    await expect(page.getByText("Còn thiếu: FLAIR")).toBeVisible();
    await choose(page, "flair", sample("flair"));
    await find(page).click();
    await page.getByRole("button", { name: "Không, hoặc tôi không biết" }).click();
    await expect(page.locator(".ct-ai .ct-warn")).toContainText("đã tách sọ");
    await expect(page.locator(".brain-region")).toHaveCount(0);
    expect(bad).toEqual([]);
  });

  test("a chest film visitor does not download the 3D viewer ahead of time", async () => {
    const listed = [...readFileSync("dist/sw.js", "utf8").matchAll(/"?`?(\/assets\/[\w.-]+\.js)/g)].map((m) => m[1]!);
    expect(listed.length).toBeGreaterThan(0);
    for (const file of listed) expect(readFileSync(`dist${file}`, "utf8"), file).not.toMatch(/niivue/i);
  });

  test("files that are not on one grid are refused", async ({ page }) => {
    await page.goto("/#brain");
    for (const sequence of ["t1", "t1c", "t2"]) await choose(page, sequence, sample(sequence));
    await choose(page, "flair", readFileSync("e2e/ct/chest.nii.gz"));
    await expect(page.getByRole("alert")).toContainText("không cùng kích thước");
  });
});
