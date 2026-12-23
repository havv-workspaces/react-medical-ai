// Where Mun stands, as the top left of its box in viewport pixels.
import type { State } from "../state";

export type Corner = "br" | "tl" | "bl" | "tr";
/** Where a dropped Mun may settle; the first is where it starts. The other two cover the switch and the first score. */
export const CORNERS: readonly Corner[] = ["br", "tl"];

export interface Placement {
  viewport: { w: number; h: number };
  size: { w: number; h: number };
  phase: State["phase"];
  stage: { right: number; bottom: number } | null;
  /** The open desktop box. */
  panel: { left: number; top: number } | null;
  /** Only while the pointer is down. */
  dragging: { x: number; y: number } | null;
  corner: Corner;
  /** y of the top corners: just under the notice, in page coordinates. */
  top: number;
  /** Pixels towards the middle of the page. */
  stroll: number;
}

type Point = { x: number; y: number };

const EDGE = 4;

const cornerAt = (corner: Corner, { viewport, size, top }: Pick<Placement, "viewport" | "size" | "top">): Point => ({
  x: corner.endsWith("l") ? 16 : viewport.w - size.w - 16,
  y: corner.startsWith("t") ? top : viewport.h - size.h - 12,
});

export function munPosition(p: Placement): { x: number; y: number; side: "left" | "right" } {
  const { viewport, size, phase, stage, panel, dragging, corner, stroll } = p;
  let at: Point;
  if (dragging) at = dragging;
  // 100: clear of the progress panel and its button at the foot of the film
  else if (phase === "working" && stage) at = { x: stage.right - size.w - 12, y: Math.min(stage.bottom - size.h - 100, viewport.h - size.h - 12) };
  else if (panel) at = { x: panel.left + 10, y: panel.top - size.h + 22 };
  else {
    const home = cornerAt(corner, p);
    at = { x: home.x + (corner.endsWith("l") ? stroll : -stroll), y: home.y };
  }
  const x = Math.max(EDGE, Math.min(viewport.w - size.w - EDGE, at.x));
  const y = Math.max(EDGE, Math.min(viewport.h - size.h - EDGE, at.y));
  return { x, y, side: x + size.w / 2 < viewport.w / 2 ? "right" : "left" };
}

export function nearestCorner(at: Point, p: Pick<Placement, "viewport" | "size" | "top">, allowed: readonly Corner[] = CORNERS): Corner {
  const far = (corner: Corner) => {
    const c = cornerAt(corner, p);
    return Math.hypot(c.x - at.x, c.y - at.y);
  };
  return allowed.reduce((best, corner) => (far(corner) < far(best) ? corner : best));
}
