import { expect, test } from "@playwright/test";
import { choose, colouredPhoto, drop, synthetic } from "./fixtures";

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
  await (await chooser).setFiles({ name: "film.png", mimeType: "image/png", buffer: synthetic().png });
  await expect(page.locator(rows)).toHaveCount(6);
  await expect(page.getByTestId("overlay")).toBeVisible();
  const toggle = page.getByRole("checkbox", { name: /Vùng ảnh hưởng/ });
  await page.getByRole("button", { name: /Chọn ảnh khác/ }).focus();
  await page.keyboard.press("Tab");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("overlay")).toHaveCount(0);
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
