import { expect, test, type Request } from "@playwright/test";
import { choose, synthetic } from "./fixtures";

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
