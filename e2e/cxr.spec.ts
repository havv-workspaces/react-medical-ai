import { expect, test } from "@playwright/test";
import { anyKind, choose, colouredPhoto, drop, synthetic } from "./fixtures";

const rows = "[data-testid=score-row]";
const colourText = "Ảnh có màu nên không giống phim X-quang gốc.";

test("a dropped image gets scores, on a clean console", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page).toHaveTitle("Medical AI");
  await drop(page, "film.png", synthetic().png);
  await expect(page.locator(rows)).toHaveCount(6);
  await expect(page.locator(rows).first()).toContainText("cần xem lại");
  await page.getByRole("button", { name: "Xem đủ 18 dấu hiệu" }).click();
  await expect(page.locator(rows)).toHaveCount(18);
  expect(errors).toEqual([]);
});

test("a coloured photo is refused with the reason, not scored", async ({ page }) => {
  await page.goto("/");
  await choose(page, "phone.png", colouredPhoto());
  await expect(page.getByRole("alert")).toContainText(colourText);
  await expect(page.locator(rows)).toHaveCount(0);
});

test("a second drop wins", async ({ page }) => {
  await page.goto("/");
  await drop(page, "first.png", synthetic().png);
  await drop(page, "second.png", colouredPhoto());
  await expect(page.getByRole("alert")).toContainText(colourText);
  await drop(page, "third.png", colouredPhoto());
  await drop(page, "fourth.png", synthetic().png);
  await expect(page.locator(rows)).toHaveCount(6);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("keyboard only: from the drop zone to the overlay toggle", async ({ page }) => {
  await page.goto("/");
  const zone = page.getByRole("button", { name: /Thả phim X-quang/ });
  await zone.focus();
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await anyKind(page);
  await (await chooser).setFiles({ name: "film.png", mimeType: "image/png", buffer: synthetic().png });
  await expect(page.locator(rows)).toHaveCount(6);
  await expect(page.getByTestId("overlay").first()).toBeVisible();
  const drawn = await page.getByTestId("overlay").count();
  const toggle = page.getByRole("checkbox", { name: /Vùng ảnh hưởng/ });
  await page.getByRole("button", { name: /Chọn ảnh khác/ }).focus();
  await page.keyboard.press("Tab");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Space");
  // the selected finding's region goes, the others stay
  await expect(page.getByTestId("overlay")).toHaveCount(drawn - 1);
  // and its coloured switch brings it back
  const own = page.locator(".layers button[aria-pressed=false]").first();
  await own.press("Enter");
  await expect(page.getByTestId("overlay")).toHaveCount(drawn);
});

test("375 px wide: nothing scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await choose(page, "film.png", synthetic().png);
  await expect(page.locator(rows)).toHaveCount(6);
  await expect(page.getByRole("checkbox")).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("the second visit works offline", async ({ page, context }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await choose(page, "film.png", synthetic().png);
  await expect(page.locator(rows)).toHaveCount(6);
  await context.setOffline(true);
  await page.reload();
  await choose(page, "film.png", synthetic().png);
  await expect(page.locator(rows)).toHaveCount(6);
});

test.describe("while the model never arrives", () => {
  // the service worker would fetch past page.route
  test.use({ serviceWorkers: "block" });

  test("another file can still be chosen, and focus stays in the viewer", async ({ page }) => {
    await page.route("**/models/**", () => new Promise(() => undefined));
    await page.goto("/");
    const zone = page.getByRole("button", { name: /Thả phim X-quang/ });
    await zone.focus();
    const chooser = page.waitForEvent("filechooser");
    await page.keyboard.press("Enter");
    await anyKind(page);
    await (await chooser).setFiles({ name: "film.png", mimeType: "image/png", buffer: synthetic().png });
    await expect(page.getByRole("button", { name: "Chọn ảnh khác" })).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.classList.contains("stage"))).toBe(true);
  });
});

test.describe("when the model cannot be downloaded", () => {
  test.use({ serviceWorkers: "block" });

  test("Mun does not blame the file", async ({ page }) => {
    await page.route("**/models/**", (route) => route.abort());
    await page.goto("/");
    await choose(page, "film.png", synthetic().png);
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.locator(".mun-home .mun-bubble")).toHaveText("Ơ, Mun chưa tính được điểm. Bạn thử lại nhé.");
  });
});

test("the buttons of a failed file stay readable under the pointer", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await choose(page, "phone.png", colouredPhoto());
  // the working phase has a button of the same name: wait for the error
  await expect(page.getByRole("alert")).toBeVisible();
  const button = page.getByRole("button", { name: "Chọn ảnh khác" });
  await button.hover();
  const [text, back] = await button.evaluate((b) => [getComputedStyle(b).color, getComputedStyle(b).backgroundColor]);
  // the only way forward is the primary button: dark text on the bright blue
  expect([text, back]).toEqual(["rgb(3, 40, 63)", "rgb(14, 165, 233)"]);
});

test("in a short window the film column scrolls with the page", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 500 });
  await page.goto("/");
  expect(await page.locator(".film").evaluate((e) => getComputedStyle(e).position)).toBe("static");
});

test.describe("while the model is on its way", () => {
  test.use({ serviceWorkers: "block" });

  test("a list opened early stays open when the scores arrive", async ({ page }) => {
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    await page.route("**/models/**", async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto("/");
    await choose(page, "film.png", synthetic().png);
    await page.getByRole("button", { name: "Xem đủ 18 dấu hiệu" }).click();
    await expect(page.getByRole("button", { name: "Thu gọn danh sách" })).toBeVisible();
    release();
    await expect(page.locator(rows)).toHaveCount(18);
  });
});
