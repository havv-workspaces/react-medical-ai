import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page, type Request } from "@playwright/test";
import { png } from "./fixtures";

/** Two validation films of FracAtlas and Python's scores for them: local only (python-medical-ai, bone.evaluate). */
const local = "../../../python/apps/medical-ai/out/bone";
const bone = (page: Page) => page.getByTestId("bone");
const give = (page: Page, name: string, mimeType: string, buffer: Buffer) => bone(page).getByTestId("file-input").setInputFiles({ name, mimeType, buffer });
const row = (page: Page) => bone(page).getByTestId("score-row");

/** A grey JPEG, 400 x 300, that EXIF says to turn, with a made-up GPS note in it. */
async function turned(page: Page): Promise<Buffer> {
  const plain = Buffer.from(
    await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(400, 300);
      const ctx = canvas.getContext("2d")!;
      for (let x = 0; x < 400; x += 4) {
        ctx.fillStyle = `rgb(${x / 2},${x / 2},${x / 2})`;
        ctx.fillRect(x, 0, 4, 300);
      }
      return [...new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg" })).arrayBuffer())];
    }),
  );
  const tiff = Buffer.concat([Buffer.from("4d4d002a00000008000101120003000000010006000000000000", "hex"), Buffer.from("SYNTHETIC-GPS")]);
  const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(body.length + 2);
  return Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe1]), length, body, plain.subarray(2)]);
}

test.describe("bone X-ray", () => {
  test.use({ serviceWorkers: "block" });

  test("a turned photo stays upright, and nothing of it leaves the page", async ({ page, context, baseURL }) => {
    const requests: Request[] = [];
    const logged: string[] = [];
    context.on("request", (r) => requests.push(r));
    page.on("console", (m) => logged.push(m.text()));
    page.on("pageerror", (e) => logged.push(e.message));
    // a gradient is no film: see anyKind in fixtures.ts
    await page.addInitScript(() => localStorage.setItem("any-kind", "1"));
    await page.goto("/#bone");
    await expect(bone(page).getByText("Chỉ nhận biết: dấu hiệu gãy xương")).toBeVisible();
    await give(page, "patient-nguyen-van-a.jpg", "image/jpeg", await turned(page));
    await expect(row(page)).toBeVisible({ timeout: 60_000 });
    const frame = (await bone(page).locator(".frame").boundingBox())!;
    expect(frame.height / frame.width).toBeCloseTo(4 / 3, 1);

    // the map lies on the padded square: as high as the film, and centred on it
    const toggle = bone(page).getByRole("checkbox");
    await toggle.setChecked(true, { force: true });
    const map = (await bone(page).getByTestId("overlay").boundingBox())!;
    expect(map.height).toBeCloseTo(frame.height, 0);
    expect(map.width).toBeCloseTo(map.height, 0);
    expect(map.x + map.width / 2).toBeCloseTo(frame.x + frame.width / 2, 0);

    expect(requests.map((r) => r.url()).join("\n")).toContain("/models/bone-fracture/");
    for (const request of requests) {
      const url = request.url();
      if (url.startsWith(`blob:${baseURL}/`)) continue;
      expect(url.startsWith(`${baseURL}/`), url).toBe(true);
      expect(request.method(), url).toBe("GET");
      expect(url).not.toMatch(/nguyen|SYNTHETIC/i);
    }
    for (const text of [await page.locator("body").innerText(), ...logged]) expect(text).not.toMatch(/nguyen|SYNTHETIC/i);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

  test("a coloured picture is refused, and a new one can be chosen", async ({ page }) => {
    await page.goto("/#bone");
    const rgba = new Uint8Array(300 * 300 * 4).map((_, i) => [200, i % 251, 40, 255][i % 4]!);
    await give(page, "a.png", "image/png", png(rgba, 300, 300));
    await expect(bone(page).getByRole("alert")).toContainText("Ảnh có màu", { timeout: 60_000 });
    await expect(row(page)).toHaveCount(0);
    await expect(bone(page).getByRole("button", { name: "Chọn ảnh khác" })).toBeVisible();
  });

  for (const [backend, tolerance] of [["wasm", 0.01], ["webgpu", 0.02]] as const)
    test(`${backend}: the scores Python gave`, async ({ page }, info) => {
      test.skip(!existsSync(`${local}/scores.json`), "no local reference films");
      test.skip(info.project.name.includes("mobile"), "the same model");
      const reference = JSON.parse(readFileSync(`${local}/scores.json`, "utf8")) as Record<string, number>;
      await page.goto(backend === "wasm" ? "/?backend=wasm#bone" : "/#bone");
      for (const [name, want] of Object.entries(reference)) {
        await give(page, `${name}.jpg`, "image/jpeg", readFileSync(`${local}/${name}.jpg`));
        await expect(row(page)).toBeVisible({ timeout: 60_000 });
        await expect(bone(page).getByText(backend === "wasm" ? "CPU (WebAssembly)" : "GPU (WebGPU)")).toBeVisible();
        const got = Number(await row(page).getAttribute("data-score"));
        console.log(backend, name, got, want);
        expect(Math.abs(got - want), `${name}: ${got} against ${want}`).toBeLessThan(tolerance);
        await expect(bone(page).getByTestId("overlay")).toHaveCount(want >= 0.5 ? 1 : 0);
        if (backend === "webgpu") await page.screenshot({ path: `test-results/bone-${name}.png`, fullPage: true });
        await expect(async () => {
          await give(page, "x.txt", "text/plain", Buffer.from("not a picture"));
          await expect(row(page)).toHaveCount(0);
        }).toPass();
      }
    });
});
