import { expect, test, type Request } from "@playwright/test";
import { choose, chooseDicom, dicom, scan, synthetic } from "./fixtures";

test("from load to result: only same-origin GETs, carrying nothing of the image", async ({ page, context, baseURL }) => {
  const requests: Request[] = [];
  context.on("request", (r) => requests.push(r));
  const image = synthetic().png;
  const name = "patient-nguyen-van-a.png";
  await page.goto("/");
  await choose(page, name, image);
  await expect(page.locator("[data-testid=score-row]")).toHaveCount(6);

  // the recording must see what the worker fetches, or this test proves nothing
  expect(requests.map((r) => r.url()).join("\n")).toContain("/models/cxr-densenet121/");
  const head = image.subarray(0, 64);
  const needles = [name, name.slice(0, -4), head.toString("base64"), head.toString("base64url"), head.toString("hex"), encodeURIComponent(head.toString("latin1"))];
  for (const request of requests) {
    const url = request.url();
    // blob: is the preview of the chosen image, read from memory
    if (url.startsWith(`blob:${baseURL}/`)) continue;
    expect(url.startsWith(`${baseURL}/`), url).toBe(true);
    expect(request.method(), url).toBe("GET");
    expect(request.postDataBuffer(), url).toBeNull();
    for (const needle of needles) expect(url.toLowerCase()).not.toContain(needle.toLowerCase());
  }
});

test("a DICOM film: nothing of the file or its tags leaves the page", async ({ page, context, baseURL }) => {
  const requests: Request[] = [];
  const console_: string[] = [];
  context.on("request", (r) => requests.push(r));
  page.on("console", (m) => console_.push(m.text()));
  const name = "patient-nguyen-van-a.dcm";
  const bytes = dicom("plain12");
  await page.goto("/");
  await chooseDicom(page, name, bytes);
  await page.getByRole("button", { name: "Đúng, tính điểm" }).click();
  await expect(page.locator("[data-testid=score-row]")).toHaveCount(6);

  expect(requests.map((r) => r.url()).join("\n")).toContain("medical_ai_film_wasm_bg");
  const head = bytes.subarray(128, 192);
  const needles = [name, name.slice(0, -4), "SYNTHETIC", head.toString("base64"), head.toString("base64url"), head.toString("hex")];
  for (const request of requests) {
    const url = request.url();
    if (url.startsWith(`blob:${baseURL}/`)) continue;
    expect(url.startsWith(`${baseURL}/`), url).toBe(true);
    expect(request.method(), url).toBe("GET");
    expect(request.postDataBuffer(), url).toBeNull();
    for (const needle of needles) expect(url.toLowerCase()).not.toContain(needle.toLowerCase());
  }
  // no tag value is shown or logged either
  for (const text of [await page.locator("body").innerText(), ...console_]) expect(text).not.toContain("SYNTHETIC");
});

test("a CT scan: nothing of the files or their tags leaves the page", async ({ page, context, baseURL }, info) => {
  test.skip(info.project.name.includes("mobile"), "a phone takes no files");
  const requests: Request[] = [];
  const console_: string[] = [];
  context.on("request", (r) => requests.push(r));
  page.on("console", (m) => console_.push(m.text()));
  const name = "patient-nguyen-van-a.zip";
  await page.goto("/#ct");
  await page.getByTestId("ct-files").setInputFiles({ name, mimeType: "application/zip", buffer: scan("chest.zip") });
  await expect(page.getByRole("slider", { name: /^Ngang: lát/ })).toBeVisible();

  const needles = [name, name.slice(0, -4), "SYNTHETIC"];
  for (const request of requests) {
    const url = request.url();
    if (url.startsWith(`blob:${baseURL}/`)) continue;
    expect(url.startsWith(`${baseURL}/`), url).toBe(true);
    expect(request.method(), url).toBe("GET");
    expect(request.postDataBuffer(), url).toBeNull();
    for (const needle of needles) expect(url.toLowerCase()).not.toContain(needle.toLowerCase());
  }
  for (const text of [await page.locator("body").innerText(), ...console_]) for (const needle of needles) expect(text).not.toContain(needle);
});
