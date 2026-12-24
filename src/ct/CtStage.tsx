import { useEffect, useRef, useState } from "react";
import type { Translate } from "../i18n";
import type { AirwayResult } from "../airway/types";
import type { Labels } from "../lobes/grid";
import "./ct.css";
import { createScene, type Camera, type Scene } from "./scene";
import type { Volume } from "./types";
import { PLANES, type Look, type Slices, type View, type Win } from "./view";

interface Props {
  t: Translate;
  volume: Volume;
  view: View;
  win: Win;
  look: Look;
  turn: number;
  cut: number;
  /** Null until the scene has said how many slices there are. */
  slices: Slices | null;
  /** The lobes to draw, and which of them. */
  labels: Labels | null;
  parts: boolean[];
  /** The airway tree, while its switch is on. */
  airway: NonNullable<AirwayResult> | null;
  onLabelsFailed(): void;
  onAirwayFailed(): void;
  onSlices(s: Slices): void;
  /** The 3D picture was turned by dragging it. */
  onTurn(degrees: number): void;
  /** The browser took the drawing away, or could not start it. */
  onLost(): void;
}

/** Zoom and tilt of each scan: the stage is closed while the lobe model runs, and must come back as it was left. */
const cameras = new WeakMap<Volume, Camera>();

/** The picture. It is hidden from assistive technology: the controls beside it reach everything it does. */
export function CtStage({ t, volume, view, win, look, turn, cut, slices, labels, parts, airway, onLabelsFailed, onAirwayFailed, onSlices, onTurn, onLost }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<Scene | null>(null);
  const out = useRef({ onSlices, onTurn, onLost, onLabelsFailed, onAirwayFailed });
  out.current = { onSlices, onTurn, onLost, onLabelsFailed, onAirwayFailed };
  /** What a new scene starts with, so that it never shows the defaults first. */
  const start = useRef({ view, win, look, turn, cut, slices });
  start.current = { view, win, look, turn, cut, slices };

  useEffect(() => {
    let over = false;
    let made: Scene | null = null;
    const saved = cameras.get(volume);
    // nothing is noted until the scan is up: loading it resets the camera
    let up = false;
    const begin = async () => {
      const next = await createScene(host.current!, {
        slices: (s) => over || out.current.onSlices(s),
        turn: (degrees) => over || out.current.onTurn(degrees),
        camera: (c) => void (up && !over && cameras.set(volume, c)),
        lost: () => over || out.current.onLost(),
      });
      if (over) return next.dispose();
      made = next;
      const s = start.current;
      next.setView(s.view);
      next.setWindow(s.win);
      next.setLook(s.look);
      next.setTurn(s.turn);
      next.setCut(s.cut);
      await next.show(volume);
      if (over) return;
      if (saved) next.setCamera(saved);
      up = true;
      // a scene made again (after the lobe search) goes back to the slices it left
      if (s.slices) for (const p of PLANES) next.setSlice(p, s.slices[p].slice);
      setScene(next);
    };
    // no WebGL, not enough graphics memory: the page is told, never left with a black box
    begin().catch(() => over || out.current.onLost());
    return () => {
      over = true;
      made?.dispose();
      setScene(null);
    };
  }, [volume]);

  useEffect(() => scene?.setView(view), [scene, view]);
  useEffect(() => scene?.setWindow(win), [scene, win]);
  useEffect(() => scene?.setLook(look), [scene, look]);
  useEffect(() => scene?.setTurn(turn), [scene, turn]);
  useEffect(() => scene?.setCut(cut), [scene, cut]);
  useEffect(() => scene?.setParts(parts), [scene, parts]);
  useEffect(() => {
    scene?.setLabels(labels).catch(() => out.current.onLabelsFailed());
  }, [scene, labels]);
  useEffect(() => {
    scene?.setAirway(airway).catch(() => out.current.onAirwayFailed());
  }, [scene, airway]);
  useEffect(() => {
    if (slices) for (const p of PLANES) scene?.setSlice(p, slices[p].slice);
  }, [scene, slices]);

  return <div ref={host} className="ct-host" role="group" aria-label={t("ct.stage")} tabIndex={-1} />;
}
