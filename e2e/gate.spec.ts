import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { localGoldens, synthetic } from "./fixtures";

/** Real films: on this machine only (python-medical-ai out/golden and out/bone). */
const bones = "../../../python/apps/medical-ai/out/bone";
const input = (page: Page, tab: "chest" | "bone") => (tab === "bone" ? page.getByTestId("bone").getByTestId("file-input") : page.getByTestId("file-input").first());
const REFUSED = { chest: "Ảnh này không giống phim X-quang ngực thẳng.", bone: "Ảnh này không giống phim X-quang xương." };

test.describe("the kind of film", () => {
  test.use({ serviceWorkers: "block" });
  test.beforeEach(({}, info) => test.skip(info.project.name.includes("mobile"), "the same model"));

  test("a picture that is no film is refused in both sections, with no score", async ({ page }) => {
    for (const tab of ["chest", "bone"] as const) {
      await page.goto(tab === "bone" ? "/#bone" : "/");
      await input(page, tab).setInputFiles({ name: "a.png", mimeType: "image/png", buffer: synthetic().png });
      await expect(page.getByRole("alert")).toContainText(REFUSED[tab], { timeout: 60_000 });
      await expect(page.getByTestId("score-row")).toHaveCount(0);
    }
  });

  for (const backend of ["wasm", "webgpu"] as const)
    test(`${backend}: real films are scored in their own section and refused in the other`, async ({ page }) => {
      const chest = localGoldens();
      test.skip(!chest.length || !existsSync(`${bones}/clear.jpg`), "no local films");
      test.setTimeout(120_000);
      const films = [
        ...chest.map(({ name, png }) => ({ kind: "chest", file: { name: `${name}.png`, mimeType: "image/png", buffer: png } })),
        ...["fractured", "clear"].map((name) => ({ kind: "bone", file: { name: `${name}.jpg`, mimeType: "image/jpeg", buffer: readFileSync(`${bones}/${name}.jpg`) } })),
      ];
      const query = backend === "wasm" ? "?backend=wasm" : "";
      for (const tab of ["chest", "bone"] as const)
        for (const { kind, file } of films) {
          await page.goto("about:blank");
          await page.goto(`/${query}${tab === "bone" ? "#bone" : ""}`);
          await input(page, tab).setInputFiles(file);
          if (kind === tab) await expect(page.getByTestId("score-row").first(), `${file.name} in ${tab}`).toBeVisible({ timeout: 60_000 });
          else await expect(page.getByRole("alert"), `${file.name} in ${tab}`).toContainText(REFUSED[tab], { timeout: 60_000 });
        }
    });
});
