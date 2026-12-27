import { describe, expect, it } from "vitest";
import { cubic, marked, readOutput, region, resize, squareGray, toInput } from "./image";

/** The picture the reference numbers below were made from, with PIL (which is what the model was trained with). */
const grey = (w: number, h: number) => Uint8Array.from({ length: w * h }, (_, i) => ((i % w) * 7 + Math.floor(i / w) * 13 + Math.floor(((i % w) * Math.floor(i / w)) / 50)) % 256);
const rgba = (g: Uint8Array) => {
  const out = new Uint8Array(g.length * 4);
  g.forEach((v, i) => out.set([v, v, v, 255], i * 4));
  return out;
};
const AT = [0, 5000, 11111, 22222, 25000, 33333, 40000, 50175];
const near = (got: ArrayLike<number>, want: number[], by: number) => AT.forEach((i, k) => expect(Math.abs(got[i]! - want[k]!), `pixel ${i}: ${got[i]} against ${want[k]}`).toBeLessThanOrEqual(by));
const sum = (a: ArrayLike<number>) => Array.from(a).reduce((s, v) => s + v, 0);

describe("the slice as the model was trained to see it", () => {
  it("pads to a square and scales down as PIL does", () => {
    const { pixels, side } = squareGray(rgba(grey(300, 260)), 300, 260);
    expect(side).toBe(300);
    const small = resize(pixels, side, 224);
    near(small, [0, 51, 220, 220, 93, 18, 183, 0], 1);
    expect(Math.abs(sum(small) / 5547795 - 1)).toBeLessThan(0.001);
  });

  it("scales up as PIL does", () => {
    // the top left corner of the padded square, whose first 20 rows are black
    const padded = squareGray(rgba(grey(300, 260)), 300, 260).pixels;
    const corner = Uint8Array.from({ length: 100 * 100 }, (_, i) => padded[Math.floor(i / 100) * 300 + (i % 100)]!);
    near(resize(corner, 100, 224), [0, 0, 186, 206, 71, 208, 211, 84], 1);
  });

  it("normalises the grey as training did", () => {
    const input = toInput(rgba(grey(300, 260)), 300, 260);
    expect(input).toHaveLength(224 * 224);
    expect(input[0]).toBeCloseTo((0 - 0.449) / 0.226, 5);
  });

  it("refuses a picture with colour and one with nothing in it", () => {
    const colour = new Uint8Array(64 * 64 * 4).map((_, i) => [200, 40, 40, 255][i % 4]!);
    expect(() => squareGray(colour, 64, 64)).toThrow("not_grayscale");
    expect(() => squareGray(rgba(new Uint8Array(64 * 64).fill(3)), 64, 64)).toThrow("blank");
  });
});

describe("what the model answers", () => {
  it("enlarges a class map as the measured cut did (PIL bicubic)", () => {
    const map = Float32Array.from({ length: 196 }, (_, i) => (((i % 14) * 3 + Math.floor(i / 14) * 5) % 11) / 10);
    const big = cubic(map, 14, 224);
    near(big, [-0.09817, 0.60101, 0.41915, 0.46062, 0.72639, 0.23857, 0.64278, 0.61474], 1e-3);
    expect(Math.abs(sum(big) - 24934.6)).toBeLessThan(2);
  });

  it("reads four scores that add up to one, and four maps", () => {
    const output = new Float32Array(4 + 4 * 196);
    output.set([2, 0, 0, 0]);
    output[4 + 196] = 7;
    const { scores, maps } = readOutput(output);
    expect(sum(scores)).toBeCloseTo(1, 6);
    expect(scores[0]).toBeCloseTo(Math.exp(2) / (Math.exp(2) + 3), 6);
    expect(maps).toHaveLength(4);
    expect(maps[1]![0]).toBe(7);
    expect(() => readOutput(new Float32Array(10))).toThrow("inference_failed");
  });

  it("marks only a tumour it scores at 0.5 or more", () => {
    expect(marked([0.9, 0.05, 0.03, 0.02])).toBe(0);
    expect(marked([0.1, 0.1, 0.1, 0.7])).toBeNull();
    expect(marked([0.4, 0.3, 0.2, 0.1])).toBeNull();
  });

  it("the region is relative to the peak, and empty where the map never rises above nothing", () => {
    const map = new Float32Array(196).fill(-1);
    expect(Math.max(...region(map, 56))).toBe(0);
    map[7 * 14 + 7] = 3;
    expect(Math.max(...region(map, 56))).toBeCloseTo(1, 5);
  });
});
