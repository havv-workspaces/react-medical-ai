import { expect, test, type Page } from "@playwright/test";
import { anyKind, choose, chooseDicom, dicom, dicomExport, drop, synthetic } from "./fixtures";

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
  await anyKind(page);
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

  test("the question does not take the focus from someone typing while the file opens", async ({ page, context }) => {
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    await context.route("**/*film_wasm_bg*", async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto("/");
    await chooseDicom(page, "film.dcm", dicom("plain12"));
    await page.evaluate(() => {
      const field = document.createElement("textarea");
      field.id = "typing";
      document.body.append(field);
      field.focus();
    });
    release();
    await expect(ask(page)).toBeVisible();
    await expect(page.locator("#typing")).toBeFocused();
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

test("a file still being read takes the question off the screen", async ({ page }) => {
  // hold back the first bytes of one file, as a network drive or a cloud placeholder would
  await page.addInitScript(() => {
    const slice = File.prototype.slice;
    File.prototype.slice = function (this: File, ...args: Parameters<File["slice"]>) {
      const part = slice.apply(this, args);
      if (this.name === "slow.png") part.arrayBuffer = () => new Promise(() => undefined);
      return part;
    };
  });
  await page.goto("/");
  await chooseDicom(page, "film.dcm", dicom("plain12"));
  await expect(ask(page)).toBeVisible();
  await drop(page, "slow.png", synthetic().png);
  // "yes" here would score the old film and throw the new file away
  await expect(page.getByRole("button", { name: yes })).toHaveCount(0);
});

test("on a short phone Mun covers neither answer nor the note", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/");
  await chooseDicom(page, "film.dcm", dicom("badwindow"));
  await expect(ask(page)).toBeVisible();
  const printed = page.getByText("Nếu trên phim có in tên");
  await printed.scrollIntoViewIfNeeded();
  const mun = page.locator(".mun-home button").first();
  await expect(mun).toBeVisible();
  for (const target of [page.getByRole("button", { name: yes }), page.getByRole("button", { name: no }), printed]) {
    const [a, b] = [await target.boundingBox(), await mun.boundingBox()];
    const apart = a!.x + a!.width <= b!.x || b!.x + b!.width <= a!.x || a!.y + a!.height <= b!.y || b!.y + b!.height <= a!.y;
    expect(apart, JSON.stringify({ answer: a, mun: b })).toBe(true);
  }
});

test("Mun says nothing over the film while it is being checked", async ({ page }) => {
  await page.goto("/");
  const bubble = page.locator(".mun-home .mun-bubble");
  await expect(bubble).not.toHaveAttribute("data-off");
  await chooseDicom(page, "film.dcm", dicom("plain12"));
  await expect(ask(page)).toBeVisible();
  // at once: the line would also go by itself after a while
  await expect(bubble).toHaveAttribute("data-off", "true", { timeout: 500 });
  await answer(page);
  await expect(bubble).not.toHaveAttribute("data-off");
});

test("Mun does not go for a walk over the answers", async ({ page }) => {
  await page.goto("/");
  await chooseDicom(page, "film.dcm", dicom("plain12"));
  await expect(ask(page)).toBeVisible();
  // past the first routine, which is the walk; a walking Mun has no bubble in the page
  await page.waitForTimeout(8000);
  await expect(page.locator(".mun-home .mun-bubble")).toHaveCount(1, { timeout: 100 });
});
