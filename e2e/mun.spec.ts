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

const munBox = async (page: Page) => (await mun(page).boundingBox())!;

async function dragMun(page: Page, x: number, y: number) {
  const from = await munBox(page);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
}

/** Mun travels for 1.1 s. */
const arrived = (page: Page) => page.waitForTimeout(1400);

async function scored(page: Page) {
  await page.goto("/");
  await choose(page, "film.png", synthetic().png);
  await expect(page.locator("[data-testid=score-row]")).toHaveCount(6);
  await arrived(page);
}

test.describe("on a desktop", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 800, "drag targets are desktop positions");
  // where Mun ends up, not how he gets there: without this a stroll can be measured half way
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("a dropped Mun goes back to an allowed corner and does not open the box", async ({ page }) => {
    await scored(page);
    const home = await munBox(page);
    await dragMun(page, home.x - 140, home.y - 30);
    await arrived(page);
    expect(await munBox(page)).toEqual(home);
    await expect(box(page)).toBeHidden();
  });

  test("at the top left it covers no control, rides to the box and back", async ({ page }) => {
    await scored(page);
    await dragMun(page, 100, 200);
    await arrived(page);
    const corner = await munBox(page);
    expect([corner.x < 40, corner.y < 200]).toEqual([true, true]);
    const covered = await page.evaluate((m) => {
      const hit = (r: DOMRect) => r.width > 0 && r.left < m.x + m.width && r.right > m.x && r.top < m.y + m.height && r.bottom > m.y;
      return [...document.querySelectorAll("button:not(.mun-button), .sw, .score")].filter((e) => !e.closest(".mun-panel") && hit(e.getBoundingClientRect())).map((e) => e.textContent);
    }, corner);
    expect(covered).toEqual([]);
    await mun(page).click();
    await arrived(page);
    const [at, open] = [await munBox(page), (await box(page).boundingBox())!];
    expect(Math.abs(at.y + at.height - open.y)).toBeLessThanOrEqual(30);
    await page.keyboard.press("Escape");
    await arrived(page);
    expect(await munBox(page)).toEqual(corner);
  });

  test("dragged past the window it stays in sight", async ({ page }) => {
    await page.goto("/");
    await dragMun(page, -500, -500);
    await arrived(page);
    const at = await munBox(page);
    expect([at.x >= 0 && at.x < 40, at.y >= 0 && at.y < 200]).toEqual([true, true]);
  });

  test("narrowing the window with the box open keeps the answer and one Mun", async ({ page }) => {
    await scored(page);
    await page.locator("[data-testid=score-row] .score").first().click();
    await mun(page).click();
    await box(page).locator(".chat__suggestions button").first().click();
    await expect(box(page).locator(".answer__text")).toBeVisible();
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(box(page).locator(".answer__text")).toBeVisible();
    await expect(page.locator(".mun-figure").filter({ visible: true })).toHaveCount(1);
  });
});

test("Mun opens by keyboard and Tab goes on into the box", async ({ page }) => {
  await page.goto("/");
  await mun(page).focus();
  await page.keyboard.press("Enter");
  await expect(box(page)).toBeVisible();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest(".mun-panel, .mun-sheet"))).toBe(true);
});

test("on a phone the sheet shows what Mun says, and the last line can be scrolled clear of Mun", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await scored(page);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await arrived(page);
  const [licence, at] = [(await page.locator(".model__facts dd").last().boundingBox())!, await munBox(page)];
  expect(licence.y + licence.height).toBeLessThanOrEqual(at.y);
  await mun(page).click();
  await expect(box(page).locator(".mun-bubble")).toBeVisible();
});

test.describe("with reduced motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("Mun neither travels nor starts routines", async ({ page }) => {
    await page.goto("/");
    await page.waitForTimeout(8000);
    await expect(page.locator(".mun-home .mun-figure")).toHaveAttribute("data-state", "wait");
    expect(await page.locator(".mun-home").evaluate((e) => getComputedStyle(e).transitionDuration)).toBe("0s");
  });
});

test("Mun is in place from the first moment, not flying in from a corner", async ({ page }) => {
  await page.goto("/");
  const first = await munBox(page);
  await arrived(page);
  expect(await munBox(page)).toEqual(first);
});

test("a newly asked question is scrolled into sight in a short box", async ({ page, viewport }) => {
  await page.setViewportSize({ width: viewport!.width, height: 400 });
  await scored(page);
  await mun(page).click();
  await box(page).locator(".chat__suggestions button:not(.chat__ask)").last().click();
  await expect(box(page).locator(".chat__question")).toBeInViewport({ ratio: 1 });
});

// a touch drag or a long press sends no click; the key press that follows must still count
test("Enter opens the box also after a press on Mun that ended in no click", async ({ page }) => {
  await page.goto("/");
  await arrived(page);
  const at = await munBox(page);
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(900); // a long stroke
  await page.keyboard.press("Enter");
  await expect(box(page)).toBeVisible();
  await page.mouse.up();
});

test.describe("while the model has not come", () => {
  test.use({ serviceWorkers: "block" });

  test("Mun stands clear of the button for another image", async ({ page }) => {
    await page.route("**/models/**", () => new Promise(() => undefined));
    await page.goto("/");
    await choose(page, "film.png", synthetic().png);
    const other = page.getByRole("button", { name: "Chọn ảnh khác" });
    await expect(other).toBeVisible();
    await arrived(page);
    const [button, at] = [(await other.boundingBox())!, await munBox(page)];
    const overlap = at.x < button.x + button.width && at.x + at.width > button.x && at.y < button.y + button.height && at.y + at.height > button.y;
    expect(overlap).toBe(false);
  });
});
