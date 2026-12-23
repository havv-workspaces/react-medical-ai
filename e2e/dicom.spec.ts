import { expect, test, type Page } from "@playwright/test";
import { choose, chooseDicom, dicom, dicomExport, drop, synthetic } from "./fixtures";

const rows = "[data-testid=score-row]";
const question = "Đây có phải phim ngực thẳng, đúng chiều và không bị lật?";
const yes = "Đúng, tính điểm";
const no = "Không, chọn phim khác";

const ask = (page: Page) => page.getByRole("heading", { name: question });
const answer = (page: Page) => page.getByRole("button", { name: yes }).click();

async function allScores(page: Page): Promise<string[]> {
  await expect(page.locator(rows)).toHaveCount(6);
  await page.getByRole("button", { name: "Xem đủ 18 dấu hiệu" }).click();
  await expect(page.locator(rows)).toHaveCount(18);
  return page.locator(rows).allInnerTexts();
}

test("a DICOM film is scored only after the question, and like its own PNG export", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await chooseDicom(page, "film.dcm", dicom("plain12"));
  await expect(ask(page)).toBeVisible();
  await expect(page.locator(rows)).toHaveCount(0);
  await answer(page);
  const fromDicom = await allScores(page);
  await expect(ask(page)).toHaveCount(0);

  await page.reload();
  await choose(page, "film.png", dicomExport("plain12"));
  expect(await allScores(page)).toEqual(fromDicom);
  expect(errors).toEqual([]);
});

test("'no' opens the file chooser and scores nothing", async ({ page }) => {
  await page.goto("/");
  await chooseDicom(page, "film.dcm", dicom("plain12"));
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: no }).click();
  await chooser;
  await expect(page.locator(rows)).toHaveCount(0);
  await expect(ask(page)).toBeVisible();
});

test("a lateral film and a CT slice are refused with the reason", async ({ page }) => {
  await page.goto("/");
  await chooseDicom(page, "a.dcm", dicom("lateral_view"));
  await expect(page.getByRole("alert")).toContainText("Đây là phim nghiêng.");
  await chooseDicom(page, "b.dcm", dicom("ct"));
  await expect(page.getByRole("alert")).toContainText("không phải phim X-quang thường");
  await expect(page.locator(rows)).toHaveCount(0);
});

test("a PNG dropped at the question is the only thing scored", async ({ page }) => {
  await page.goto("/");
  await chooseDicom(page, "film.dcm", dicom("plain12"));
  await expect(ask(page)).toBeVisible();
  await drop(page, "other.png", synthetic().png);
  await expect(page.locator(rows)).toHaveCount(6);
  await expect(ask(page)).toHaveCount(0);
});

test("a cut file is called broken, and the next one works", async ({ page }) => {
  await page.goto("/");
  const whole = dicom("plain12");
  await chooseDicom(page, "cut.dcm", whole.subarray(0, Math.floor(whole.length * 0.6)));
  await expect(page.getByRole("alert")).toContainText("tệp bị hỏng hoặc thiếu dữ liệu");
  await chooseDicom(page, "film.dcm", whole);
  await expect(ask(page)).toBeVisible();
});

test("keyboard only: focus is on the question, and Tab then Enter scores", async ({ page }) => {
  await page.goto("/");
  const zone = page.getByRole("button", { name: /Thả phim X-quang/ });
  await zone.focus();
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles({ name: "film.dcm", mimeType: "application/dicom", buffer: dicom("plain12") });
  await expect(ask(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: yes })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(rows)).toHaveCount(6);
});

test("375 px wide: nothing scrolls sideways and both answers show", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/");
  await chooseDicom(page, "film.dcm", dicom("badwindow"));
  await expect(page.getByText("Độ sáng ghi trong tệp không dùng được")).toBeVisible();
  for (const name of [yes, no]) await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a PNG visit never fetches the DICOM decoder", async ({ page, context }) => {
  const urls: string[] = [];
  context.on("request", (r) => urls.push(r.url()));
  await page.goto("/");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await choose(page, "film.png", synthetic().png);
  await expect(page.locator(rows)).toHaveCount(6);
  expect(urls.join("\n")).toContain("/models/cxr-densenet121/");
  expect(urls.join("\n")).not.toContain("medical_ai_film_wasm_bg");
});

test("the model is fetched while the question is read", async ({ page, context }) => {
  const urls: string[] = [];
  context.on("request", (r) => urls.push(r.url()));
  await page.goto("/");
  await chooseDicom(page, "film.dcm", dicom("plain12"));
  await expect(ask(page)).toBeVisible();
  await expect.poll(() => urls.some((u) => u.includes("/models/cxr-densenet121/"))).toBe(true);
  await expect(page.locator(rows)).toHaveCount(0);
});

test.describe("without the service worker", () => {
  // it would fetch past page routing
  test.use({ serviceWorkers: "block" });

  test("a failed warm-up is silent and 'yes' still scores", async ({ page, context }) => {
    await context.route("**/models/**", (route) => route.abort("internetdisconnected"));
    const failed = context.waitForEvent("requestfailed", (r) => r.url().includes("/models/"));
    await page.goto("/");
    await chooseDicom(page, "film.dcm", dicom("plain12"));
    await failed;
    await expect(page.getByRole("alert")).toHaveCount(0);
    await context.unroute("**/models/**");
    await answer(page);
    await expect(page.locator(rows)).toHaveCount(6);
  });

  test("a decoder that cannot be downloaded: said so, and the next try works", async ({ page, context }) => {
    await context.route("**/*film_wasm_bg*", (route) => route.abort("internetdisconnected"));
    await page.goto("/");
    await chooseDicom(page, "film.dcm", dicom("plain12"));
    await expect(page.getByRole("alert")).toContainText("Không tải được bộ đọc DICOM.");
    await context.unroute("**/*film_wasm_bg*");
    await page.getByRole("button", { name: "Thử lại" }).click();
    await expect(ask(page)).toBeVisible();
  });
});
