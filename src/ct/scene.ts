// The only file that knows NiiVue. Two canvases: one for the planes, one for 3D with the smaller copy, so that
// the look of the 3D view (a clear chest wall) does not change the greys of the planes.
import { DRAG_MODE, Niivue, NVImage, SLICE_TYPE } from "@niivue/niivue";
import type { AirwayResult } from "../airway/types";
import type { Labels } from "../lobes/grid";
import type { Volume } from "./types";
import { PARTS, PLANES, layoutFor, lookMap, partsMap, rangeOf, toFraction, toSlice, zoomStep, type Look, type Plane, type Slices, type View, type Win } from "./view";

/** How close the 3D picture is, and how far above or below it is seen from. */
export interface Camera {
  zoom: number;
  tilt: number;
}

export interface Scene {
  show(volume: Volume): Promise<void>;
  setView(v: View): void;
  setWindow(w: Win): void;
  setLook(l: Look): void;
  setSlice(p: Plane, slice: number): void;
  /** 0..359, 0 is from the front; a new value also sets the picture upright. */
  setTurn(degrees: number): void;
  /** What the wheel and a drag left, for a scene made again. */
  setCamera(camera: Camera): void;
  /** 0 is whole, up to 90 cut away from the front. */
  setCut(percent: number): void;
  /** Draws the lobes on the planes and makes them available as the 3D look "lobes"; null takes them away. */
  setLabels(labels: Labels | null): Promise<void>;
  setParts(on: readonly boolean[]): void;
  /** Draws the airway tree over the lobes, on the planes and in 3D; null takes it away. */
  setAirway(airway: NonNullable<AirwayResult> | null): Promise<void>;
  dispose(): void;
}

const BACK = [0.016, 0.031, 0.059, 1]; // --stage-bg

/** The longest side a volume may have on this device; null: no WebGL 2 at all. */
export function max3dTexture(): number | null {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return null;
  const max = gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) as number;
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return max;
}

export async function createScene(host: HTMLElement, on: { slices(s: Slices): void; turn(degrees: number): void; camera(camera: Camera): void; lost(): void }): Promise<Scene> {
  const listeners = new AbortController();
  const boxes: HTMLElement[] = [];
  const viewers: Niivue[] = [];
  let lost = false;

  // a canvas whose context was given up cannot be used again, so each scene makes its own
  async function viewer(className: string, options: ConstructorParameters<typeof Niivue>[0]) {
    const box = document.createElement("div");
    box.className = className;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    box.append(canvas);
    host.append(box);
    boxes.push(box);
    canvas.addEventListener(
      "webglcontextlost",
      (e) => {
        e.preventDefault();
        if (lost) return;
        lost = true;
        on.lost();
      },
      { signal: listeners.signal },
    );
    const nv = new Niivue({
      logLevel: "error",
      dragAndDropEnabled: false,
      isRadiologicalConvention: true,
      dragMode: DRAG_MODE.none,
      viewModeHotKey: "",
      clipPlaneHotKey: "",
      cycleClipPlaneHotKey: "",
      backColor: BACK,
      ...options,
    });
    viewers.push(nv);
    await nv.attachToCanvas(canvas);
    // NiiVue puts it in the tab order; it is hidden from assistive technology and the sliders do its work
    canvas.tabIndex = -1;
    return { nv, box };
  }

  function dispose() {
    listeners.abort(); // first: giving the contexts up must not count as losing them
    for (const nv of viewers) {
      nv.cleanup();
      nv.gl?.getExtension("WEBGL_lose_context")?.loseContext();
    }
    for (const box of boxes) box.remove();
  }

  let flat: Awaited<ReturnType<typeof viewer>>;
  let deep: Awaited<ReturnType<typeof viewer>>;
  try {
    flat = await viewer("ct-view", { showAllOrientationMarkers: true });
    deep = await viewer("ct-solid", { sliceType: SLICE_TYPE.RENDER, show3Dcrosshair: false });
  } catch (e) {
    dispose();
    throw e;
  }
  const planes = flat.nv;
  const solid = deep.nv;

  let volume: Volume | null = null;
  let view: View = "all";
  let win: Win = { level: 0, width: 1 };
  let look: Look = "lung";
  let turn = 0;
  let tilt = 0;
  let cut = 0;
  let parts: readonly boolean[] = PARTS.map(() => true);
  /** The 3D view's two possible volumes: the body, and the lobes on their own small grid. */
  let body: NVImage | null = null;
  let lobes: NVImage | null = null;
  /** What is in the drawing layer: the lobes, and the airway over them. */
  let labelled: Uint8Array | null = null;
  /** The airway tree: its voxels on the planes and its 3D volume, which holds the lobes too. */
  let tree: { planes: Uint8Array; solid: NVImage } | null = null;
  let askedTree = 0;
  /** Counts what was asked of the labels, so that a slow earlier answer cannot undo a later one. */
  let asked = 0;

  const counts = (): Record<Plane, number> => {
    const d = planes.volumes[0]!.dimsRAS!;
    return { sagittal: d[1]!, coronal: d[2]!, axial: d[3]! };
  };
  const current = (): Slices => {
    const n = counts();
    return Object.fromEntries(PLANES.map((p, axis) => [p, { slice: toSlice(planes.scene.crosshairPos[axis]!, n[p]), count: n[p] }])) as Slices;
  };
  /** The crosshair moved: the page hears the new slices. */
  const moved = () => {
    if (planes.volumes.length) on.slices(current());
  };
  planes.onLocationChange = moved;
  // a drag turns the 3D picture: the slider follows
  const seen = () => on.camera({ zoom: solid.scene.volScaleMultiplier, tilt });
  solid.onAzimuthElevationChange = (azimuth, elevation) => {
    tilt = elevation;
    seen();
    const degrees = (((Math.round(azimuth) - 180) % 360) + 360) % 360;
    if (degrees === turn) return;
    turn = degrees;
    on.turn(degrees);
  };
  // NiiVue's own wheel would move an active cut behind the slider's back, so it never gets one: the wheel only
  // zooms here, and neither scrolls nor browser-zooms the page
  deep.box.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!solid.volumes.length) return;
      solid.setScale(zoomStep(solid.scene.volScaleMultiplier, e));
      seen();
    },
    { capture: true, passive: false, signal: listeners.signal },
  );

  const paintWindow = () => {
    const image = planes.volumes[0];
    if (!image) return;
    [image.cal_min, image.cal_max] = rangeOf(win);
    planes.updateGLVolume();
  };
  // a double click or a long press resets NiiVue's window behind the controls
  planes.onIntensityChange = paintWindow;

  const paintLook = () => {
    if (!body || !volume) return;
    const wanted = look === "lobes" && lobes ? (tree?.solid ?? lobes) : body;
    const parted = wanted !== body;
    // coloured before it is added: the label volume is then built once, and never in greys
    if (parted) wanted.setColormapLabel(partsMap(parts, !!tree));
    if (solid.volumes[0] !== wanted) {
      if (solid.volumes[0]) solid.removeVolume(solid.volumes[0]);
      solid.addVolume(wanted);
    } else if (parted) solid.updateGLVolume();
    if (parted) return;
    const name = look === "lobes" ? "lung" : look;
    const { min, max, ...map } = lookMap(name, volume.range);
    solid.addColormap(name, { ...map, min, max });
    wanted.cal_min = min;
    wanted.cal_max = max;
    solid.setColormap(wanted.id, name);
  };
  /** The drawing's colour table, written in place: `setDrawColormap` would build the CT's textures again. */
  const paintParts = () => {
    if (!planes.drawBitmap) return;
    const map = partsMap(parts, !!tree);
    map.I.forEach((i) => planes.drawLut.lut.set([map.R[i]!, map.G[i]!, map.B[i]!, map.A[i]!], 4 * i));
    planes.refreshColormaps();
    planes.drawScene();
  };
  const fillDrawing = () => {
    if (!planes.drawBitmap || !labelled) return;
    planes.drawBitmap.set(labelled);
    if (tree) for (let p = 0; p < tree.planes.length; p++) if (tree.planes[p]) planes.drawBitmap[p] = 7;
    paintParts();
    planes.refreshDrawing(true);
  };
  const paintTurn = () => {
    if (solid.volumes.length) solid.setRenderAzimuthElevation((180 + turn) % 360, tilt);
  };
  const paintCut = () => {
    if (solid.volumes.length) solid.setClipPlane(cut > 0 ? [0.5 - cut / 100, 180, 0] : [2, 180, 0]);
  };
  const layout = () => {
    flat.box.hidden = view === "solid";
    deep.box.hidden = view !== "all" && view !== "solid";
    deep.box.classList.toggle("ct-solid--full", view === "solid");
    if (view !== "solid") planes.setCustomLayout(layoutFor(view));
  };

  const scene: Scene = {
    async show(next) {
      asked++;
      volume = next;
      for (const [nv, buffer] of [[planes, next.planes], [solid, next.solid]] as const) {
        for (const old of [...nv.volumes]) nv.removeVolume(old);
        // no file name reaches NiiVue
        await nv.loadFromArrayBuffer(buffer, "volume.nii");
      }
      body = solid.volumes[0]!;
      lobes = null;
      labelled = null;
      tree = null;
      askedTree++;
      if (planes.drawBitmap) planes.closeDrawing();
      solid.setClipPlaneColor([0, 0, 0, 0]);
      solid.setScale(1);
      tilt = 0;
      const n = counts();
      planes.scene.crosshairPos = PLANES.map((p) => toFraction(Math.ceil(n[p] / 2), n[p])) as unknown as typeof planes.scene.crosshairPos;
      paintWindow();
      paintLook();
      paintTurn();
      paintCut();
      layout();
      moved();
    },
    setView(v) {
      view = v;
      layout();
    },
    setWindow(w) {
      win = w;
      paintWindow();
    },
    setLook(l) {
      look = l;
      paintLook();
    },
    setSlice(p, slice) {
      if (!planes.volumes.length) return;
      const now = current()[p];
      if (now.slice === slice) return;
      const at = [...planes.scene.crosshairPos] as unknown as number[];
      at[PLANES.indexOf(p)] = toFraction(slice, now.count);
      planes.scene.crosshairPos = at as unknown as typeof planes.scene.crosshairPos;
      planes.drawScene();
      moved();
    },
    setTurn(degrees) {
      if (degrees === turn) return;
      turn = degrees;
      tilt = 0;
      paintTurn();
    },
    setCamera(camera) {
      if (!solid.volumes.length) return;
      tilt = camera.tilt;
      solid.setScale(camera.zoom);
      paintTurn();
    },
    setCut(percent) {
      cut = percent;
      paintCut();
    },
    async setLabels(labels) {
      const mine = ++asked;
      if (!planes.volumes.length) return;
      if (!labels) {
        lobes = null;
        labelled = null;
        if (planes.drawBitmap) planes.closeDrawing();
        paintLook();
        return;
      }
      const n = counts();
      // the drawing layer is filled voxel by voxel: another shape would put every label in the wrong place
      const [z, y, x] = labels.full;
      if (x !== n.sagittal || y !== n.coronal || z !== n.axial || labels.planes.length !== x * y * z) throw new Error("lobes_failed");
      const small = await NVImage.loadFromUrl({ url: "lobes.nii", buffer: labels.solid.slice(0) });
      if (mine !== asked) return; // taken away, replaced or disposed of meanwhile
      lobes = small;
      labelled = labels.planes;
      planes.createEmptyDrawing();
      planes.setDrawOpacity(0.45);
      fillDrawing();
      paintLook();
    },
    setParts(on) {
      if (on.every((v, i) => v === parts[i])) return;
      parts = [...on];
      paintParts();
      if (look === "lobes" && lobes) paintLook();
    },
    async setAirway(airway) {
      const mine = ++askedTree;
      if (!airway) {
        if (!tree) return;
        tree = null;
      } else {
        if (!planes.volumes.length) return;
        const n = counts();
        const [z, y, x] = airway.full;
        if (x !== n.sagittal || y !== n.coronal || z !== n.axial || airway.planes.length !== x * y * z) throw new Error("airway_failed");
        const volume3d = await NVImage.loadFromUrl({ url: "airway.nii", buffer: airway.solid.slice(0) });
        if (mine !== askedTree) return; // taken away, replaced or disposed of meanwhile
        tree = { planes: airway.planes, solid: volume3d };
      }
      // the lobes may not be up yet: they fill the drawing with the tree in it when they are
      fillDrawing();
      paintLook();
    },
    dispose() {
      asked++;
      askedTree++;
      if (import.meta.env.MODE === "e2e") delete (window as { __ct?: unknown }).__ct;
      dispose();
    },
  };

  if (import.meta.env.MODE === "e2e") {
    (window as { __ct?: unknown }).__ct = {
      valueAt(mm: [number, number, number]): number {
        const image = planes.volumes[0]!;
        const [x, y, z] = image.mm2vox(mm);
        return image.getValue(x!, y!, z!);
      },
      /** The middle of the brightest pixels of the axial tile, 0..1 from its top left. */
      brightest(): [number, number] | null {
        planes.drawScene();
        const gl = planes.gl;
        const axial = layoutFor(view).find((t) => t.sliceType === 0);
        if (!axial) return null;
        const [left, top, width, height] = axial.position;
        const w = Math.floor(gl.canvas.width * width);
        const h = Math.floor(gl.canvas.height * height);
        const pixels = new Uint8Array(w * h * 4);
        gl.readPixels(Math.floor(gl.canvas.width * left), Math.floor(gl.canvas.height * (1 - top - height)), w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        let [x, y, n] = [0, 0, 0];
        for (let i = 0; i < w * h; i++) {
          // white only: not the red crosshair, not the grey letters
          if (pixels[i * 4]! > 250 && pixels[i * 4 + 1]! > 250 && pixels[i * 4 + 2]! > 250) {
            x += i % w;
            y += h - 1 - Math.floor(i / w);
            n++;
          }
        }
        return n ? [x / n / w, y / n / h] : null;
      },
      scale: (): number => solid.scene.volScaleMultiplier,
      elevation: (): number => solid.scene.renderElevation,
      scene: (): Scene => scene,
      size: (): number[] => Object.values(counts()),
      drawn: (): boolean => !!planes.drawBitmap,
      painted: (label: number): number => planes.drawBitmap?.reduce((n, v) => n + (v === label ? 1 : 0), 0) ?? 0,
      lose() {
        planes.gl.getExtension("WEBGL_lose_context")?.loseContext();
      },
    };
  }
  return scene;
}
