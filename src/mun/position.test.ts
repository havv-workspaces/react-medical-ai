import { describe, expect, it } from "vitest";
import { munPosition, nearestCorner, type Placement } from "./position";

const base: Placement = { viewport: { w: 1440, h: 900 }, size: { w: 112, h: 138 }, phase: "done", stage: { right: 943, bottom: 701 }, panel: null, dragging: null, corner: "br", top: 122, stroll: 0 };
const at = (extra: Partial<Placement>) => {
  const { x, y } = munPosition({ ...base, ...extra });
  return [x, y];
};

describe("munPosition", () => {
  it("rests in its corner", () => {
    expect([at({}), at({ corner: "tl" }), at({ corner: "bl" }), at({ corner: "tr" })]).toEqual([
      [1312, 750],
      [16, 122],
      [16, 750],
      [1312, 122],
    ]);
  });

  it("goes to the film while it is read, and sits on the open box", () => {
    expect(at({ phase: "working" })).toEqual([819, 463]);
    expect(at({ panel: { left: 1016, top: 343 } })).toEqual([1026, 227]);
    expect(at({ phase: "working", panel: { left: 1016, top: 343 }, corner: "tl" })).toEqual([819, 463]);
  });

  it("strolls towards the middle of the page", () => {
    expect(at({ stroll: 160 })[0]).toBe(1152);
    expect(at({ stroll: 160, corner: "tl" })[0]).toBe(176);
  });

  it("follows the pointer wherever it is held, but stays on screen", () => {
    expect(munPosition({ ...base, phase: "working", dragging: { x: -500, y: 5000 } })).toEqual({ x: 4, y: 758, side: "right" });
    expect(munPosition(base).side).toBe("left");
  });
});

describe("the bubble's side", () => {
  it("opens towards the wider half, also on a very narrow phone", () => {
    const narrow = { ...base, viewport: { w: 320, h: 640 }, size: { w: 84, h: 103 } };
    expect(munPosition(narrow).side).toBe("left");
    expect(munPosition({ ...narrow, corner: "tl" }).side).toBe("right");
  });
});

describe("nearestCorner", () => {
  it("chooses among the allowed corners only", () => {
    const c = (x: number, y: number) => nearestCorner({ x, y }, base);
    expect([c(900, 700), c(100, 200), c(-500, -500), c(5000, 5000)]).toEqual(["br", "tl", "tl", "br"]);
    expect(nearestCorner({ x: 30, y: 700 }, base, ["br", "tl", "bl", "tr"])).toBe("bl");
  });
});
