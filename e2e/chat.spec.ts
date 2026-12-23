import { expect, test, type Page } from "@playwright/test";
import { choose, synthetic } from "./fixtures";

const input = (page: Page) => page.getByRole("textbox", { name: /Nhập câu hỏi/ });

const openChat = (page: Page) => page.getByRole("button", { name: "Hỏi Mun" }).click();

function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

test("ask: stages, a cited answer, and the count goes down", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (r) => calls.push(r.url()));
  await page.goto("/");
  await openChat(page);
  await expect(input(page)).toBeVisible();
  // nothing leaves for the server or Cloudflare before the chat is used
  expect(calls.filter((u) => u.includes("/api/") || u.includes("cloudflare"))).toEqual([]);
  await input(page).focus();
  const left = page.locator(".chat__quota");
  await expect(left).toContainText("câu hôm nay");
  const before = Number(/\d+/.exec((await left.textContent()) ?? "")?.[0]);
  // [[slow]] keeps the second stage on screen long enough to see it
  await input(page).fill("Viêm phổi là gì [[slow]]");
  await page.getByRole("button", { name: "Gửi" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đang viết" })).toBeVisible();
  await expect(page.locator(".answer__text")).toContainText("Câu trả lời thử [1].");
  await expect(page.locator(".answer__sources")).toContainText("trang 1-2");
  await expect(left).toContainText(`Còn ${before - 1} câu`);
});

test("the finding button sends the question and the finding id, nothing else", async ({ page }) => {
  await page.goto("/");
  await choose(page, "film.png", synthetic().png);
  await openChat(page);
  const button = page.getByRole("button", { name: /^Hỏi về "/ });
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/chat"));
  await button.click();
  const body = (await sent).postDataJSON();
  expect(Object.keys(body).sort()).toEqual(["findingId", "question"]);
  expect(body.question).toMatch(/ là gì\?$/);
  await expect(page.locator(".chat__question")).toContainText(body.question);
});

test("Turnstile loads without breaking isolation, CSP or Trusted Types", async ({ page }) => {
  const errors = watch(page);
  await page.goto("/");
  await openChat(page);
  await input(page).focus();
  await expect(page.locator(".chat__quota")).toBeVisible();
  expect(await page.evaluate(() => [crossOriginIsolated, typeof (window as { turnstile?: unknown }).turnstile])).toEqual([true, "object"]);
  expect(errors.filter((e) => /Content Security Policy|Trusted|TrustedScript|require-corp/i.test(e))).toEqual([]);
});

test("the whole chat works by keyboard", async ({ page }) => {
  await page.goto("/");
  await openChat(page);
  await input(page).focus();
  await page.keyboard.type("Tràn dịch là gì?");
  await page.keyboard.press("Enter");
  await expect(page.locator(".answer__text")).toContainText("Câu trả lời thử");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Gửi" })).toBeFocused();
});

test("375 px: the chat opens as a sheet and keeps the conversation when closed", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await expect(input(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Hỏi Mun" }).click();
  const sheet = page.getByRole("dialog", { name: "Hỏi Mun" });
  await input(page).fill("Xẹp phổi là gì?");
  await sheet.getByRole("button", { name: "Gửi" }).click();
  await expect(sheet.locator(".answer__text")).toContainText("Câu trả lời thử");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await page.getByRole("button", { name: "Hỏi Mun" }).click();
  await expect(sheet.locator(".answer__text")).toContainText("Câu trả lời thử");
});

test("a suggested question shows its answer and sends nothing", async ({ page }) => {
  await page.goto("/");
  await choose(page, "film.png", synthetic().png);
  await page.getByRole("button", { name: "Xem đủ 18 dấu hiệu" }).click();
  // a scored row, not the placeholder that stands there while the model runs
  await page.locator("[data-testid=score-row] .score", { hasText: "Viêm phổi" }).click();
  await openChat(page);
  const offered = page.locator(".chat__suggestions").getByRole("button", { name: "Viêm phổi là gì?" });
  await expect(offered).toBeVisible();
  const calls: string[] = [];
  page.on("request", (r) => calls.push(r.url()));
  await offered.click();
  await expect(page.locator(".answer__text")).toContainText("nhiễm trùng phổi cấp tính");
  await expect(page.locator(".answer__sources")).toContainText("QĐ 2147/QĐ-BYT");
  expect(calls.filter((u) => u.includes("/api/") || u.includes("cloudflare"))).toEqual([]);
});
