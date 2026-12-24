// The pure part of the viewer: layouts, slice numbers, windows and the looks of the 3D view.

export type Plane = "sagittal" | "coronal" | "axial"; // the crosshair's axes 0, 1, 2
export const PLANES: readonly Plane[] = ["sagittal", "coronal", "axial"];
export type View = "all" | Plane | "solid";
export type Look = "lung" | "bone" | "surface" | "lobes";
export interface Win {
  level: number;
  width: number;
}
export type Slices = Record<Plane, { slice: number; count: number }>;

export const WINDOWS = { lung: { level: -600, width: 1500 }, soft: { level: 40, width: 400 }, bone: { level: 400, width: 1800 } };

export const rangeOf = (w: Win): [number, number] => [w.level - w.width / 2, w.level + w.width / 2];
/** Slice 1..count as a position 0..1: the middle of that voxel. */
export const toFraction = (slice: number, count: number): number => (slice - 0.5) / count;
export const toSlice = (fraction: number, count: number): number => Math.min(count, Math.max(1, Math.floor(fraction * count) + 1));

/** The size of the 3D picture after a turn of the wheel; 1 is as first shown. */
export function zoomStep(scale: number, wheel: { deltaY: number; deltaMode: number; ctrlKey: boolean }): number {
  // in pixels, whatever the unit; a trackpad pinch arrives as ctrl+wheel with deltas about a tenth of a scroll's
  const pixels = wheel.deltaY * ([1, 33, 800][wheel.deltaMode] ?? 1) * (wheel.ctrlKey ? 10 : 1);
  // a notch of 100 is a tenth; no one event counts for more than two
  const step = Math.exp(-Math.min(200, Math.max(-200, pixels)) / 1050);
  return Math.min(4, Math.max(0.5, scale * step));
}

const SLICE_TYPES = { axial: 0, coronal: 1, sagittal: 2 } as const;
type Tile = { sliceType: 0 | 1 | 2; position: [number, number, number, number] };

export function layoutFor(view: View): Tile[] {
  if (view === "solid") return [];
  if (view !== "all") return [{ sliceType: SLICE_TYPES[view], position: [0, 0, 1, 1] }];
  return [
    { sliceType: 0, position: [0, 0, 0.5, 0.5] },
    { sliceType: 1, position: [0.5, 0, 0.5, 0.5] },
    { sliceType: 2, position: [0, 0.5, 0.5, 0.5] },
  ];
}

/** [value, opacity, red, green, blue], rising in value; approved by the owner in the P7.1 demo. */
type Stop = [number, number, number, number, number];
const STOPS: Record<"lung" | "bone", Stop[]> = {
  lung: [
    [-1000, 0, 90, 120, 150], [-950, 0, 140, 125, 140], [-850, 2, 190, 130, 130], [-700, 3, 225, 160, 150], [-600, 20, 255, 215, 200],
    [-550, 30, 251, 206, 190], [-400, 60, 240, 180, 160], [-350, 70, 240, 180, 160], [-150, 0, 240, 180, 160], [200, 0, 240, 180, 160],
  ],
  bone: [[150, 0, 170, 120, 90], [300, 40, 225, 200, 170], [1000, 160, 255, 250, 240]],
};

/** The labels 1..6 the lobe model gives, in order, and their colours (approved in the P7.2 demo). */
export const PARTS: readonly { id: "lul" | "lll" | "rul" | "rml" | "rll" | "trachea"; rgb: [number, number, number] }[] = [
  { id: "lul", rgb: [76, 201, 240] },
  { id: "lll", rgb: [72, 149, 239] },
  { id: "rul", rgb: [255, 183, 3] },
  { id: "rml", rgb: [251, 133, 0] },
  { id: "rll", rgb: [230, 57, 70] },
  { id: "trachea", rgb: [128, 237, 153] },
];

/** The airway tree. Not the demo's blue (nearly the left upper lobe's), not white (grey on a CT, "off" on a light page). */
export const AIRWAY_RGB: [number, number, number] = [217, 70, 239];

export function partsMap(on: readonly boolean[], airway: boolean) {
  // with a tree, what is not drawn has its colour too: the 3D view blends a thin branch with its neighbours
  const channel = (c: 0 | 1 | 2) => [airway ? AIRWAY_RGB[c] : 0, ...PARTS.map((p, i) => (airway && !on[i] ? AIRWAY_RGB[c] : p.rgb[c])), AIRWAY_RGB[c]];
  return { R: channel(0), G: channel(1), B: channel(2), A: [0, ...PARTS.map((_, i) => (on[i] ? 255 : 0)), airway ? 255 : 0], I: [0, 1, 2, 3, 4, 5, 6, 7] };
}

/** `lobes` is not a map of values: it draws the label volume in the parts' colours. */
export function lookMap(look: Exclude<Look, "lobes">, range: Win) {
  if (look === "surface") {
    // no fixed units in MR: the approved look sat from 40 to 700 on a scan whose values ran 0 to 370
    const low = range.level - range.width / 2;
    return { R: [0, 120, 235], G: [0, 110, 225], B: [0, 105, 215], A: [0, 90, 220], I: [0, 90, 255], min: low + 0.108 * range.width, max: low + 1.9 * range.width };
  }
  const stops = STOPS[look];
  const min = stops[0]![0];
  const max = stops.at(-1)![0];
  return {
    R: stops.map((s) => s[2]),
    G: stops.map((s) => s[3]),
    B: stops.map((s) => s[4]),
    A: stops.map((s) => s[1]),
    I: stops.map((s) => Math.round(((s[0] - min) / (max - min)) * 255)),
    min,
    max,
  };
}
