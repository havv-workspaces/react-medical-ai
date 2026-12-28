import { describe, expect, it } from "vitest";
import { boneMap, prepareBone, scoreBone, THRESHOLD } from "./image";

/** The picture the reference numbers were made from with PIL: grey, square, 256, then 224, as training did. */
const film = (w: number, h: number) => {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const [x, y] = [i % w, Math.floor(i / w)];
    const v = (x * 7 + y * 13 + Math.floor((x * y) / 50)) % 256;
    out.set([v, v, v, 255], i * 4);
  }
  return out;
};

const REFERENCE = [[0, 0], [732, 196], [9030, 206], [15779, 116], [22744, 70], [31493, 186], [38170, 138], [44960, 150], [50063, 85]] as const;

describe("a bone film as the model was trained to see it", () => {
  it("is scaled in training's two steps", () => {
    const { input } = prepareBone(film(300, 600), 300, 600);
    expect(input).toHaveLength(224 * 224);
    REFERENCE.forEach(([i, want]) => expect(Math.abs(input[i]! * 0.226 * 255 + 0.449 * 255 - want), `pixel ${i}`).toBeLessThanOrEqual(1.01));
  });

  it("pads a long film, cutting nothing", () => {
    expect(prepareBone(film(300, 1200), 300, 1200).crop).toEqual({ x: -450, y: 0, side: 1200 });
    expect(prepareBone(film(301, 224), 301, 224).crop).toEqual({ x: 0, y: -38, side: 301 });
  });

  it("refuses what is not a film", () => {
    expect(() => prepareBone(film(200, 400), 200, 400)).toThrow("too_small");
    expect(() => prepareBone(film(224, 1000), 224, 1000)).toThrow("bad_aspect");
    const warm = film(300, 300).map((v, i) => (i % 4 === 2 ? 0 : v));
    expect(() => prepareBone(warm, 300, 300)).toThrow("not_grayscale");
    const clear = film(300, 300);
    clear[3] = 0;
    expect(() => prepareBone(clear, 300, 300)).toThrow("transparent");
  });
});

describe("what the model answers", () => {
  const output = (p: number) => Float32Array.of(Math.log(p / (1 - p)), ...new Float32Array(196).fill(-1));

  it("puts the threshold at one half", () => {
    expect(scoreBone(output(THRESHOLD))[0]!.score).toBeCloseTo(0.5, 4);
    expect(scoreBone(output(THRESHOLD / 2))).toEqual([{ id: "bone-fracture", score: expect.closeTo(0.25, 4), above: false }]);
    expect(scoreBone(output(0.9))[0]!.above).toBe(true);
  });

  it("gives the 14x14 map, and refuses an answer of another shape or with no number in it", () => {
    expect(boneMap(output(0.5))).toHaveLength(196);
    expect(() => scoreBone(new Float32Array(50))).toThrow("inference_failed");
    expect(() => scoreBone(new Float32Array(197).fill(NaN))).toThrow("inference_failed");
  });
});
