import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BlobReader, BlobWriter, ZipReader, configure } from "@zip.js/zip.js";
import { expect, test, type Page } from "@playwright/test";
import { choose, chooseDicom, dicom, drop, scan, synthetic } from "./fixtures";

// the 3D view needs a real GPU path, not the software one
test.use({ launchOptions: { args: ["--enable-gpu", "--use-angle=d3d11"] } });

type Hooks = { valueAt(mm: number[]): number; brightest(): [number, number] | null; scale(): number; elevation(): number; lose(): void };
type LabelScene = { setLabels(labels: { planes: Uint8Array; full: number[]; solid: ArrayBuffer } | null): Promise<void>; setParts(on: boolean[]): void };
type LabelHooks = { scene(): LabelScene; size(): number[]; drawn(): boolean };
const RIGHT = [64, 64, 36]; // the block: the patient's right, front, top
const LEFT = [-64, 64, 36];

const host = (page: Page) => page.locator(".ct-host");
const slider = (page: Page, name: string) => page.getByRole("slider", { name: new RegExp(`^${name}`) });
const value = (page: Page, mm: number[]) => page.evaluate((mm) => (window as unknown as { __ct: Hooks }).__ct.valueAt(mm), mm);

async function openFile(page: Page, name: string, buffer: Buffer = scan(name)) {
  const another = page.getByRole("button", { name: "Mở ảnh khác" });
  if (await another.isVisible()) await another.click();
  await page.getByTestId("ct-files").setInputFiles({ name, mimeType: "application/octet-stream", buffer });
}
async function shown(page: Page, slices = "24") {
  await expect(slider(page, "Ngang: lát")).toHaveAttribute("max", slices);
}

async function expectPhantom(page: Page) {
  await shown(page);
  expect(await value(page, RIGHT)).toBeCloseTo(1000, 0);
  expect(await value(page, LEFT)).toBeCloseTo(40, 0);
  await slider(page, "Ngang: lát").fill("18");
  // radiological convention: the patient's right, front is up and to the left in the axial tile
  const [x, y] = (await page.evaluate(() => (window as unknown as { __ct: Hooks }).__ct.brightest()))!;
  expect(x).toBeLessThan(0.5);
  expect(y).toBeLessThan(0.5);
}

function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

test.describe("on a computer", () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"), "the phone tests set their own screen");
    await page.addInitScript(() => addEventListener("securitypolicyviolation", (e: SecurityPolicyViolationEvent) => console.error(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
    await page.goto("/#ct");
  });

  test("a DICOM ZIP is drawn the right way round, with a clean console", async ({ page }) => {
    const errors = watch(page);
    await openFile(page, "chest.zip");
    await expectPhantom(page);
    expect(errors).toEqual([]);
  });

  test("the 3D view is not mirrored: the block at the patient's right is on the left of the picture", async ({ page }) => {
    await openFile(page, "chest.zip");
    await shown(page);
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await page.getByRole("button", { name: "Xương" }).last().click(); // only the 1000 HU block is that dense
    await page.waitForTimeout(500);
    const png = await page.locator(".ct-solid canvas").screenshot();
    // the middle of the lit pixels, read in the page from the screenshot
    const [x, y] = await page.evaluate(async (data) => {
      const image = await createImageBitmap(new Blob([new Uint8Array(data)], { type: "image/png" }));
      const g = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
      g.drawImage(image, 0, 0);
      const pixels = g.getImageData(0, 0, image.width, image.height).data;
      let [sx, sy, n] = [0, 0, 0];
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i]! > 90) {
          sx += (i / 4) % image.width;
          sy += Math.floor(i / 4 / image.width);
          n++;
        }
      return [sx / n / image.width, sy / n / image.height];
    }, [...png]);
    expect(x).toBeLessThan(0.45);
    expect(y).toBeLessThan(0.45);
  });

  test("the wheel over the 3D view zooms the picture, and nothing else", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 500 }); // short, so that the page can scroll
    await openFile(page, "chest.zip");
    await shown(page);
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await page.getByRole("button", { name: "Xương" }).last().click();
    const scale = () => page.evaluate(() => (window as unknown as { __ct: Hooks }).__ct.scale());
    const sliders = () => page.getByRole("slider").evaluateAll((all) => all.map((s) => (s as HTMLInputElement).value));
    const canvas = page.locator(".ct-solid canvas");
    await canvas.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    const before = { sliders: await sliders(), picture: await canvas.screenshot() };
    await canvas.hover();
    await page.mouse.wheel(0, -100);
    await expect.poll(scale).toBeGreaterThan(1.05);
    await page.waitForTimeout(500);
    expect((await canvas.screenshot()).equals(before.picture)).toBe(false);
    expect(await sliders()).toEqual(before.sliders);
    // NiiVue's own wheel would move an active cut
    await slider(page, "Cắt").fill("30");
    await canvas.scrollIntoViewIfNeeded();
    await canvas.hover();
    const cut = { sliders: await sliders(), scrolled: await page.evaluate(() => scrollY) };
    for (let i = 0; i < 20; i++) await page.mouse.wheel(0, -100);
    await expect.poll(scale).toBe(4);
    await page.waitForTimeout(500);
    expect(await sliders()).toEqual(cut.sliders);
    expect(await page.evaluate(() => scrollY)).toBe(cut.scrolled);
    // another scan starts unzoomed
    await openFile(page, "chest.nii.gz");
    await shown(page);
    await expect.poll(scale).toBe(1);
  });

  test("labels that were taken away, or belong to another shape, are never drawn", async ({ page }) => {
    await openFile(page, "chest.zip");
    await shown(page);
    const result = await page.evaluate(async () => {
      const hooks = (window as unknown as { __ct: LabelHooks }).__ct;
      const [x, y, z] = hooks.size() as [number, number, number];
      // an 8 x 8 x 8 label file, as the worker would make it
      const solid = new ArrayBuffer(352 + 512);
      const v = new DataView(solid);
      v.setInt32(0, 348, true);
      [3, 8, 8, 8, 1, 1, 1, 1].forEach((n, i) => v.setInt16(40 + 2 * i, n, true));
      v.setInt16(70, 2, true);
      v.setInt16(72, 8, true);
      [1, 3, 3, 3].forEach((n, i) => v.setFloat32(76 + 4 * i, n, true));
      v.setFloat32(108, 352, true);
      v.setInt16(254, 1, true);
      [3, 0, 0, 0, 0, 3, 0, 0, 0, 0, 3, 0].forEach((n, i) => v.setFloat32(280 + 4 * i, n, true));
      v.setUint32(344, 0x00312b6e, true);
      const planes = new Uint8Array(x * y * z).fill(1);
      const scene = hooks.scene();
      // taken away while the label volume was still loading
      const first = scene.setLabels({ planes, full: [z, y, x], solid });
      const second = scene.setLabels(null);
      await Promise.all([first, second]);
      const afterRemoval = hooks.drawn();
      // the same number of voxels, another shape
      const wrong = await scene.setLabels({ planes, full: [y, z, x], solid }).then(() => "drawn", (e: Error) => e.message);
      await scene.setLabels({ planes, full: [z, y, x], solid });
      return { afterRemoval, wrong, right: hooks.drawn() };
    });
    expect(result).toEqual({ afterRemoval: false, wrong: "lobes_failed", right: true });
    // every voxel is label 1: the planes turn its blue, and lose it when that part is switched off
    const blue = async () => {
      const png = await page.locator(".ct-view canvas").screenshot();
      return page.evaluate(async (data) => {
        const image = await createImageBitmap(new Blob([new Uint8Array(data)], { type: "image/png" }));
        const g = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
        g.drawImage(image, 0, 0);
        const p = g.getImageData(0, 0, image.width, image.height).data;
        let n = 0;
        for (let i = 0; i < p.length; i += 4) if (p[i + 2]! > p[i]! + 40) n++;
        return n;
      }, [...png]);
    };
    await expect.poll(blue).toBeGreaterThan(1000);
    await page.evaluate(() => (window as unknown as { __ct: LabelHooks }).__ct.scene().setParts([false, true, true, true, true, true]));
    await expect.poll(blue).toBeLessThan(100);
  });

  test("so are a DICOM folder and a NIfTI file", async ({ page }) => {
    configure({ useWebWorkers: false });
    const folder = mkdtempSync(join(tmpdir(), "ct-folder-"));
    try {
      const reader = new ZipReader(new BlobReader(new Blob([new Uint8Array(scan("chest.zip"))])));
      for (const entry of await reader.getEntries()) {
        if (entry.directory) continue;
        writeFileSync(join(folder, entry.filename.split("/").pop()!), Buffer.from(await (await entry.getData(new BlobWriter())).arrayBuffer()));
      }
      await page.getByTestId("ct-folder").setInputFiles(folder);
      await expectPhantom(page);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
    await openFile(page, "chest.nii.gz");
    await expectPhantom(page);
  });

  test("a study with two series asks which, and a MRI has its own controls", async ({ page }) => {
    await openFile(page, "two.zip");
    await expect(page.getByText("Có nhiều chuỗi ảnh.")).toBeVisible();
    await page.getByRole("button", { name: /^MR, 12 ảnh/ }).click();
    await shown(page, "12");
    await expect(page.getByRole("button", { name: "Bề mặt" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mô mềm" })).toHaveCount(0);
    // the CT that follows starts as a CT does
    await openFile(page, "chest.zip");
    await shown(page);
    await expect(page.getByRole("button", { name: "Mô mềm" })).toBeVisible();
  });

  test("says what is wrong, and then opens a good scan", async ({ page }) => {
    await openFile(page, "gap.zip");
    await expect(page.getByText("Có thể thiếu lát")).toBeVisible();
    for (const [name, buffer, text] of [
      ["short.zip", scan("short.zip"), "dưới 8 lát"],
      ["xray.zip", scan("xray.zip"), "Đây là phim X-quang."],
      ["cut.zip", scan("chest.zip").subarray(0, 4000), "tệp bị hỏng hoặc thiếu dữ liệu"],
    ] as const) {
      await openFile(page, name, buffer);
      await expect(page.getByRole("alert")).toContainText(text);
    }
    await openFile(page, "chest.zip");
    await expectPhantom(page);
  });

  test("a scan dropped while a sample downloads is the only one shown", async ({ page, context }) => {
    await context.route("**/models/ct-s1100/**", async (route) => {
      await new Promise((r) => setTimeout(r, 2000));
      await route.continue().catch(() => undefined);
    });
    await page.getByRole("button", { name: "Ngực, lát 1,5 mm" }).click();
    await drop(page, "chest.zip", scan("chest.zip"));
    await expectPhantom(page);
    await page.waitForTimeout(3000);
    await shown(page);
  });

  test("leaving while reading ends the work, and coming back starts clean", async ({ page, context }) => {
    await context.route("**/models/ct-s1100/**", () => undefined);
    await page.getByRole("button", { name: "Ngực, lát 1,5 mm" }).click();
    await expect(page.getByRole("button", { name: "Huỷ" })).toBeVisible();
    await page.getByRole("button", { name: "X-quang ngực" }).click();
    await page.getByRole("button", { name: "CT, MRI" }).click();
    await expect(page.getByText("Thả thư mục DICOM")).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("draws again after the browser drops the 3D context", async ({ page }) => {
    await openFile(page, "chest.zip");
    await shown(page);
    await page.evaluate(() => (window as unknown as { __ct: Hooks }).__ct.lose());
    await expect(page.getByRole("alert")).toContainText("Trình duyệt đã đóng khung 3D.");
    await page.getByRole("button", { name: "Vẽ lại" }).click();
    await shown(page);
    expect(await value(page, RIGHT)).toBeCloseTo(1000, 0);
  });

  test("a picture drawn again keeps its zoom and tilt", async ({ page }) => {
    await openFile(page, "chest.zip");
    await shown(page);
    await page.getByRole("button", { name: "3D", exact: true }).click();
    const camera = () => page.evaluate(() => { const ct = (window as unknown as { __ct?: Hooks }).__ct; return ct ? [ct.scale(), ct.elevation()] : null; });
    const canvas = page.locator(".ct-solid canvas");
    await canvas.hover();
    await page.mouse.wheel(0, -200);
    await page.mouse.down();
    await page.mouse.move(0, 0, { steps: 5 });
    await page.mouse.up();
    const before = (await camera())!;
    expect(before[0]).toBeGreaterThan(1.05);
    expect(Math.abs(before[1]!)).toBeGreaterThan(5);
    await page.evaluate(() => (window as unknown as { __ct: Hooks }).__ct.lose());
    await page.getByRole("button", { name: "Vẽ lại" }).click();
    await shown(page);
    await expect.poll(camera).toEqual(before);
    // another scan starts whole and upright
    await openFile(page, "chest.nii.gz");
    await shown(page);
    await expect.poll(camera).toEqual([1, 0]);
  });

  test("keyboard: focus goes to the picture and the arrows move a slice", async ({ page }) => {
    await openFile(page, "chest.zip");
    await shown(page);
    await expect(host(page)).toBeFocused();
    const axial = slider(page, "Ngang: lát");
    const before = Number(await axial.inputValue());
    await axial.focus();
    await page.keyboard.press("ArrowRight");
    await expect(axial).toHaveValue(String(before + 1));
  });

  test("a sample carries its credit, and Mun says nothing over the controls", async ({ page }) => {
    const bubble = page.locator(".mun-home .mun-bubble");
    await expect(bubble).not.toHaveAttribute("data-off");
    await page.getByRole("button", { name: "Ngực, có nốt phổi" }).click();
    await shown(page, "133");
    await expect(bubble).toHaveCount(0);
    await expect(page.getByRole("link", { name: "CC BY 3.0" })).toHaveAttribute("href", "https://doi.org/10.7937/K9/TCIA.2015.LO9QL9SX");
  });
});

test.describe("the two sections", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name.includes("mobile")));

  test("an X-ray result is still there after a visit to CT, where a PNG is not scored", async ({ page }) => {
    await page.goto("/");
    await choose(page, "film.png", synthetic().png);
    await expect(page.locator("[data-testid=score-row]")).toHaveCount(6);
    const picture = await page.getByAltText("Phim X-quang đã chọn").getAttribute("src");
    await page.getByRole("button", { name: "CT, MRI" }).click();
    await expect(page.getByText("Thả thư mục DICOM")).toBeVisible();
    await drop(page, "other.png", synthetic().png);
    await expect(page.getByRole("alert")).toBeVisible();
    await page.goBack();
    await expect(page.locator("[data-testid=score-row]")).toHaveCount(6);
    expect(await page.getByAltText("Phim X-quang đã chọn").getAttribute("src")).toBe(picture);
  });

  test("an X-ray visit fetches nothing of the viewer", async ({ page, context }) => {
    const urls: string[] = [];
    context.on("request", (r) => urls.push(r.url()));
    await page.goto("/");
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await choose(page, "film.png", synthetic().png);
    await expect(page.locator("[data-testid=score-row]")).toHaveCount(6);
    expect(urls.join("\n")).not.toMatch(/CtPage|niivue|dcm2niix|worker\.jpeg|ct\.worker|\/models\/ct-/);
  });
});

test.describe("when a download fails", () => {
  // a service worker's own requests are not routed
  test.use({ serviceWorkers: "block" });
  test.beforeEach(({}, info) => test.skip(info.project.name.includes("mobile")));

  test("of the viewer: said, and Thử lại gets it", async ({ page }) => {
    await page.route("**/assets/CtPage*", (route) => route.abort());
    await page.goto("/#ct");
    await expect(page.getByRole("alert")).toContainText("Không tải được khung xem.");
    await page.unroute("**/assets/CtPage*");
    await page.getByRole("button", { name: "Thử lại" }).click();
    await expect(page.getByText("Thả thư mục DICOM")).toBeVisible();
  });

  test("of a sample: said", async ({ page }) => {
    await page.route("**/models/ct-s1100/**", (route) => route.abort());
    await page.goto("/#ct");
    await page.getByRole("button", { name: "Ngực, lát 1,5 mm" }).click();
    await expect(page.getByRole("alert")).toContainText("Không tải được CT mẫu.");
    await expect(page.getByRole("button", { name: "Thử lại" })).toBeVisible();
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  test.beforeEach(({}, info) => test.skip(info.project.name.includes("mobile"), "run once"));

  test("opens the two samples, in their small form, one view at a time", async ({ page, context }) => {
    const urls: string[] = [];
    context.on("request", (r) => urls.push(r.url()));
    await page.goto("/#ct");
    await expect(page.getByText("Trên điện thoại chỉ có CT mẫu.")).toBeVisible();
    await expect(page.locator("input[type=file][data-testid^=ct-]")).toHaveCount(0);
    const inside = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    for (const [name, slices] of [["Ngực, lát 1,5 mm", "214"], ["Ngực, có nốt phổi", "133"]] as const) {
      await page.getByRole("button", { name }).click();
      await shown(page, slices);
      await expect(page.getByRole("button", { name: "Cả bốn" })).toHaveCount(0);
      for (const view of ["Trước sau", "Bên", "3D", "Ngang"]) await page.getByRole("button", { name: view, exact: true }).click();
      expect(await inside()).toBe(true);
      // no control ends up under Mun, who sits in the bottom right corner
      const covered = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>(".ct-side :is(button, input, a)")].filter((el) => {
          el.scrollIntoView({ block: "end" });
          const box = el.getBoundingClientRect();
          return [box.left + 2, box.right - 2].some((x) => document.elementFromPoint(x, box.top + box.height / 2)?.closest(".mun-home"));
        }).map((el) => el.textContent || el.getAttribute("aria-label") || el.tagName),
      );
      expect(covered).toEqual([]);
      const stage = (await page.locator(".ct-stage").boundingBox())!;
      expect(stage.height).toBeLessThanOrEqual(812 * 0.5 + 1);
      await page.getByRole("button", { name: "Mở ảnh khác" }).click();
    }
    expect(urls.join("\n")).toContain("/models/ct-s1100-2mm/");
    expect(urls.join("\n")).not.toContain("/models/ct-s1100/");
    expect(urls.join("\n")).toContain("/models/ct-lidc-0001/");
  });
});

/** A dropped "folder" whose one entry takes its time, or cannot be read. */
async function slowDrop(page: Page, outcome: "slow" | "unreadable") {
  await page.evaluate((outcome) => {
    DataTransferItem.prototype.webkitGetAsEntry = () =>
      ({ isFile: true, isDirectory: false, name: "a.dcm", file: (ok: (f: File) => void, no: (e: Error) => void) => (outcome === "slow" ? setTimeout(() => ok(new File(["x"], "a.dcm")), 1500) : no(new Error("unreadable"))) }) as unknown as FileSystemEntry;
  }, outcome);
  await drop(page, "a.dcm", Buffer.from("x"));
}

test.describe("what a review found", () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"));
    await page.goto("/#ct");
    await expect(page.getByText("Thả thư mục DICOM")).toBeVisible();
  });

  test("a folder still being read does not replace what was chosen after it", async ({ page }) => {
    await slowDrop(page, "slow");
    await expect(page.getByRole("button", { name: "Huỷ" })).toBeVisible();
    await page.getByRole("button", { name: "Huỷ" }).click();
    await page.getByRole("button", { name: "Ngực, có nốt phổi" }).click();
    await shown(page, "133");
    await page.waitForTimeout(2000);
    await shown(page, "133");
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("a folder that cannot be read is said to be broken", async ({ page }) => {
    await slowDrop(page, "unreadable");
    await expect(page.getByRole("alert")).toContainText("tệp bị hỏng hoặc thiếu dữ liệu");
  });

  test("a lost picture offers another scan too", async ({ page }) => {
    await openFile(page, "chest.zip");
    await shown(page);
    await page.evaluate(() => (window as unknown as { __ct: Hooks }).__ct.lose());
    await page.getByRole("button", { name: "Mở ảnh khác" }).click();
    await expect(page.getByText("Thả thư mục DICOM")).toBeVisible();
  });

  test("a scan that arrives does not take the typing away, and Mun does not ask for one over it", async ({ page, context }) => {
    await context.route("**/models/ct-s1100/**", async (route) => {
      await new Promise((r) => setTimeout(r, 1000));
      await route.continue().catch(() => undefined);
    });
    await page.getByRole("button", { name: "Ngực, lát 1,5 mm" }).click();
    await page.getByRole("button", { name: "Hỏi Mun" }).click();
    const question = page.locator(".mun-panel textarea");
    await question.focus();
    await shown(page, "286");
    await expect(question).toBeFocused();
    await expect(page.locator(".mun-home .mun-bubble")).toHaveCount(0);
  });

  test("double-click goes back to the chosen brightness", async ({ page }) => {
    await openFile(page, "chest.zip");
    await shown(page);
    await page.getByRole("button", { name: "Mô mềm" }).click();
    const level = slider(page, "Mức sáng");
    await level.fill("200");
    await level.dblclick({ position: { x: 5, y: 5 } });
    await expect(level).toHaveValue("40");
  });

  test("a file held over the page is to be opened, not analysed", async ({ page }) => {
    const data = await page.evaluateHandle(() => {
      const t = new DataTransfer();
      t.items.add(new File(["x"], "a.zip"));
      return t;
    });
    await page.dispatchEvent("body", "dragenter", { dataTransfer: data });
    await expect(page.locator(".dragmsg").filter({ visible: true })).toHaveText("Thả ra để mở");
  });
});

test.describe("a reader that is gone, as after a deploy", () => {
  test.use({ serviceWorkers: "block" });
  test.beforeEach(({}, info) => test.skip(info.project.name.includes("mobile")));

  test("the second try reloads the page", async ({ page }) => {
    await page.route("**/assets/ct.worker*", (route) => route.abort());
    await page.goto("/#ct");
    await openFile(page, "chest.nii.gz");
    await expect(page.getByRole("alert")).toContainText("Không tải được bộ đọc DICOM.");
    await page.evaluate(() => ((window as unknown as { kept: boolean }).kept = true));
    await page.getByRole("button", { name: "Thử lại" }).click();
    await expect(page.getByRole("alert")).toContainText("Không tải được bộ đọc DICOM.");
    expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
    await page.getByRole("button", { name: "Thử lại" }).click();
    await expect(page.getByText("Thả thư mục DICOM")).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBeUndefined();
  });
});

test.describe("on the way in", () => {
  test.use({ serviceWorkers: "block" });
  test.beforeEach(({}, info) => test.skip(info.project.name.includes("mobile")));

  test("the section says it is opening while its code downloads", async ({ page }) => {
    await page.route("**/assets/CtPage*", async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.goto("/#ct");
    await expect(page.getByRole("status").filter({ hasText: "Đang mở khung xem" })).toHaveCount(1);
    await expect(page.getByText("Thả thư mục DICOM")).toBeVisible();
  });

  test("from a refused X-ray file the keyboard goes along", async ({ page }) => {
    await page.goto("/");
    await chooseDicom(page, "slice.dcm", dicom("ct"));
    const open = page.getByRole("button", { name: "Mở phần CT, MRI" });
    await open.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "CT, MRI", exact: true })).toBeFocused();
  });
});

test.describe("finding the lobes", () => {
  // a service worker's own requests are not routed
  test.use({ serviceWorkers: "block" });
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"));
    await page.addInitScript(() => addEventListener("securitypolicyviolation", (e: SecurityPolicyViolationEvent) => console.error(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
  });
  const find = (page: Page) => page.getByRole("button", { name: "Tìm thuỳ phổi và khí quản" });
  const parts = (page: Page) => page.locator(".ct-part");
  const sample = async (page: Page) => {
    await page.getByRole("button", { name: "Ngực, lát 1,5 mm" }).click();
    await expect(slider(page, "Ngang: lát")).toBeVisible();
  };

  test("a sample CT, after an X-ray was scored: six parts, the slices kept, nothing from outside", async ({ page, context, baseURL }) => {
    test.setTimeout(120_000);
    const errors = watch(page);
    const outside: string[] = [];
    context.on("request", (r) => !r.url().startsWith(baseURL!) && !r.url().startsWith("blob:") && outside.push(r.url()));
    await page.goto("/");
    await choose(page, "film.png", synthetic().png);
    await expect(page.locator("[data-testid=score-row]")).toHaveCount(6);
    await page.getByRole("button", { name: "CT, MRI" }).click();
    await sample(page);
    await slider(page, "Ngang: lát").fill("170");
    await slider(page, "Xoay").fill("40");
    const before = await page.locator(".ct-view canvas").screenshot();
    await find(page).click();
    await expect(page.getByText("Khung xem tạm đóng")).toBeVisible();
    await expect(parts(page)).toHaveCount(6, { timeout: 60_000 });
    await expect(page.locator(".ct-part[aria-pressed=true]")).toHaveCount(6);
    await expect(page.getByRole("button", { name: "Thuỳ", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(slider(page, "Ngang: lát")).toHaveValue("170");
    await expect(slider(page, "Xoay")).toHaveValue("40");
    await page.waitForTimeout(1000);
    const labelled = await page.locator(".ct-view canvas").screenshot();
    expect(labelled.equals(before)).toBe(false);
    await page.getByRole("button", { name: "Ẩn tất cả" }).click();
    await page.waitForTimeout(500);
    expect((await page.locator(".ct-view canvas").screenshot()).equals(labelled)).toBe(false);
    await expect(page.locator(".ct-part[aria-pressed=false]")).toHaveCount(6);
    // a browser short of memory drops the picture: drawing again brings the lobes back with it
    await page.evaluate(() => (window as unknown as { __ct: Hooks }).__ct.lose());
    await page.getByRole("button", { name: "Vẽ lại" }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __ct?: LabelHooks }).__ct?.drawn() ?? false)).toBe(true);
    await expect(page.locator(".ct-part[aria-pressed=false]")).toHaveCount(6);
    // the next scan starts without them
    await openFile(page, "chest.zip");
    await shown(page);
    await expect(find(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Thuỳ", exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
    expect(outside).toEqual([]);
  });

  test("a scan without lungs says so", async ({ page }) => {
    await page.goto("/#ct");
    await openFile(page, "chest.zip");
    await shown(page);
    await find(page).click();
    // the button the keyboard is on goes away with the run: the keyboard stays in the viewer
    await page.getByRole("button", { name: "Huỷ" }).focus();
    await expect(page.locator(".ct-ai .ct-warn")).toContainText("Không tìm thấy phổi trong ảnh này.", { timeout: 45_000 });
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
    await expect(host(page)).toBeVisible();
    await expect(parts(page)).toHaveCount(0);
  });

  test("cancel, or another scan, while the model downloads: nothing of it appears", async ({ page }) => {
    let held: (() => void)[] = [];
    await page.route("**/models/lobes-totalseg-v2/p/**", async (route) => {
      await new Promise<void>((r) => held.push(r));
      await route.continue().catch(() => undefined);
    });
    await page.goto("/#ct");
    await openFile(page, "chest.zip");
    await shown(page);
    await find(page).click();
    await expect(page.getByText(/Đang tải mô hình/).first()).toBeVisible();
    // the button that was pressed is gone: the keyboard stays in the viewer
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
    await page.getByRole("button", { name: "Huỷ" }).click();
    await expect(find(page)).toBeVisible();
    await find(page).click();
    await openFile(page, "chest.nii.gz");
    await shown(page);
    held.forEach((r) => r());
    held = [];
    await page.waitForTimeout(3000);
    await expect(find(page)).toBeVisible();
    await expect(page.getByText("Không tìm thấy phổi trong ảnh này.")).toHaveCount(0);
    await expect(host(page)).toBeVisible();
  });

  test("without WebGPU the button is off and says why; a MRI has no button at all", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "gpu", { get: () => undefined }));
    await page.goto("/#ct");
    await openFile(page, "chest.zip");
    await shown(page);
    await expect(find(page)).toBeDisabled();
    await expect(page.getByText("cần WebGPU")).toBeVisible();
    await openFile(page, "two.zip");
    await page.getByRole("button", { name: /^MR, 12 ảnh/ }).click();
    await shown(page, "12");
    await expect(page.getByText("Thuỳ phổi và khí quản")).toHaveCount(0);
  });
});

test.describe("the airway tree", () => {
  test.use({ serviceWorkers: "block" });
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"));
    await page.addInitScript(() => addEventListener("securitypolicyviolation", (e: SecurityPolicyViolationEvent) => console.error(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
  });
  const draw = (page: Page) => page.getByRole("button", { name: "Dựng cây phế quản" });
  const tree = (page: Page) => page.getByRole("button", { name: "Cây phế quản", exact: true });
  const painted = (page: Page, label: number) => page.evaluate((label) => (window as unknown as { __ct?: { painted(label: number): number } }).__ct?.painted(label) ?? -1, label);
  const lobesFound = async (page: Page) => {
    await page.goto("/#ct");
    await page.getByRole("button", { name: "Ngực, lát 1,5 mm" }).click();
    await expect(slider(page, "Ngang: lát")).toBeVisible();
    await expect(draw(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Tìm thuỳ phổi và khí quản" }).click();
    await expect(page.locator(".ct-part")).toHaveCount(6, { timeout: 90_000 });
    await expect(draw(page)).toBeVisible();
  };

  test("a sample CT: the low density share is measured once contrast is ruled out", async ({ page }, info) => {
    test.setTimeout(200_000);
    const errors = watch(page);
    await lobesFound(page);
    await page.getByRole("button", { name: "Đo vùng dưới -950 HU" }).click();
    await expect(page.locator(".ct-laa")).toHaveCount(0);
    await page.getByRole("button", { name: "Đúng, không tiêm" }).click();
    await expect(page.locator(".ct-laa tr")).toHaveCount(6);
    for (const cell of await page.locator(".ct-laa td").allTextContents()) expect(cell).toMatch(/^\d{1,2},\d%$/);
    await page.locator(".ct-laa").screenshot({ path: info.outputPath("laa.png") });
    expect(errors).toEqual([]);
  });

  test("a sample CT: the tree is drawn over the lobes, hidden, and brought back by a redraw", async ({ page, context, baseURL }) => {
    test.setTimeout(400_000);
    const errors = watch(page);
    const outside: string[] = [];
    context.on("request", (r) => !r.url().startsWith(baseURL!) && !r.url().startsWith("blob:") && outside.push(r.url()));
    await lobesFound(page);
    await draw(page).click();
    await expect(page.getByText("Đang dựng cây phế quản…")).toBeVisible({ timeout: 90_000 });
    // the button that was pressed is gone: the keyboard stays in the viewer
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
    // a keyboard that moved on to a lobe switch meanwhile is left where it is
    const trachea = page.locator(".ct-part").nth(5);
    await trachea.focus();
    await expect(tree(page)).toHaveAttribute("aria-pressed", "true", { timeout: 240_000 });
    await expect(trachea).toBeFocused();
    // the five lobes go off, the trachea stays
    await expect(page.locator(".ct-part[aria-pressed=true]")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Thuỳ", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => painted(page, 7)).toBeGreaterThan(1000);
    const lobes = await painted(page, 1);
    // hidden: the lobes under it are whole again
    await tree(page).click();
    await expect.poll(() => painted(page, 7)).toBe(0);
    expect(await painted(page, 1)).toBeGreaterThanOrEqual(lobes);
    await tree(page).click();
    await expect.poll(() => painted(page, 7)).toBeGreaterThan(1000);
    await page.evaluate(() => (window as unknown as { __ct: Hooks }).__ct.lose());
    await page.getByRole("button", { name: "Vẽ lại" }).click();
    await expect.poll(() => painted(page, 7)).toBeGreaterThan(1000);
    // the next scan starts without it: only once its lobes are found does the panel say what tree it holds
    await page.getByRole("button", { name: "Mở ảnh khác" }).click();
    await lobesFound(page);
    await expect(tree(page)).toHaveCount(0);
    expect(await painted(page, 7)).toBe(0);
    expect(errors).toEqual([]);
    expect(outside).toEqual([]);
  });

  test("cancel while the model downloads: nothing of it appears", async ({ page }) => {
    test.setTimeout(200_000);
    let held: (() => void)[] = [];
    await page.route("**/models/airway-totalseg-117/p/**", async (route) => {
      await new Promise<void>((r) => held.push(r));
      await route.continue().catch(() => undefined);
    });
    await lobesFound(page);
    await draw(page).click();
    await expect(page.getByText(/Đang tải mô hình/).first()).toBeVisible();
    // the words come before the request: cancel one that is really on its way
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Huỷ" }).click();
    held.forEach((r) => r());
    held = [];
    await expect(draw(page)).toBeVisible();
    await page.waitForTimeout(3000);
    await expect(draw(page)).toBeVisible();
    await expect(tree(page)).toHaveCount(0);
    await expect(host(page)).toBeVisible();
  });
});
