import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { niivueNoGradient, skipGradient } from "./niivue-no-gradient.mjs";

const library = readFileSync(fileURLToPath(new URL("../node_modules/@niivue/niivue/build/niivue/index.js", import.meta.url)), "utf8");
const CALL = "this.gradientTexture = gradientGL({";

describe("skipGradient", () => {
  it("builds the gradient textures only when lighting asks for them", () => {
    const out = skipGradient(library) as string;
    expect(out).toContain(`if (this.gradientTextureAmount > 0) ${CALL}`);
    // nothing else of the library changes
    expect(out.replace(`if (this.gradientTextureAmount > 0) ${CALL}`, CALL)).toBe(library);
  });

  it("fails loudly when the library no longer reads as expected", () => {
    expect(() => skipGradient("nothing here")).toThrow(/gradient/);
    const call = `this.volumeTexture = outTexture;\n      ${CALL}`;
    expect(() => skipGradient(`${call}\n${call}`)).toThrow(/gradient/);
  });

  it("is applied to the viewer library and to nothing else", () => {
    const plugin = niivueNoGradient() as { transform(code: string, id: string): string | undefined };
    expect(plugin.transform(library, "D:/x/node_modules/@niivue/niivue/build/niivue/index.js")).toContain(`> 0) ${CALL}`);
    expect(plugin.transform("const a = 1;", "D:/x/src/ct/scene.ts")).toBeUndefined();
  });
});
