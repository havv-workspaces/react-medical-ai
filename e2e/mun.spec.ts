import { expect, test, type Page } from "@playwright/test";
import { choose, synthetic } from "./fixtures";

// No Workers here: a suggested question is answered in the page itself.
const mun = (page: Page) => page.getByRole("button", { name: "Hỏi Mun" });
const input = (page: Page) => page.getByRole("textbox", { name: /Nhập câu hỏi/ });
const box = (page: Page) => page.getByRole("dialog", { name: "Hỏi Mun" });

test("Mun opens the assistant; Esc closes it and gives Mun the focus back", async ({ page }) => {
  await page.goto("/");
  await expect(mun(page)).toBeVisible();
  await expect(input(page)).toHaveCount(0);
  await mun(page).click();
  await expect(box(page)).toBeVisible();
  await expect(input(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(box(page)).toBeHidden();
  await expect(mun(page)).toBeFocused();
  await expect(mun(page)).toHaveAttribute("aria-expanded", "false");
});

test("on a phone Mun sits on the sheet", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await mun(page).click();
  await expect(box(page).locator(".mun-perch .mun-figure")).toBeVisible();
});

test("the conversation is kept while the box is closed", async ({ page }) => {
  await page.goto("/");
  await choose(page, "film.png", synthetic().png);
  await expect(page.locator("[data-testid=score-row]")).toHaveCount(6);
  await page.getByRole("button", { name: "Xem đủ 18 dấu hiệu" }).click();
  // a scored row, not the placeholder that stands there while the model runs
  await page.locator("[data-testid=score-row] .score", { hasText: "Viêm phổi" }).click();
  await mun(page).click();
  await box(page).locator(".chat__suggestions").getByRole("button", { name: "Viêm phổi là gì?" }).click();
  await expect(box(page).locator(".answer__text")).toBeVisible();
  await page.keyboard.press("Escape");
  await mun(page).click();
  await expect(box(page).locator(".answer__text")).toBeVisible();
});

test("Esc from the page closes the box without pulling the focus away", async ({ page, isMobile }) => {
  test.skip(isMobile || page.viewportSize()!.width < 800, "a phone has a modal sheet");
  await page.goto("/");
  await mun(page).click();
  const more = page.getByRole("button", { name: "Xem đủ 18 dấu hiệu" });
  await more.focus();
  await page.keyboard.press("Escape");
  await expect(box(page)).toBeHidden();
  await expect(more).toBeFocused();
});
