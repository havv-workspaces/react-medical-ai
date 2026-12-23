import { useEffect, useRef, useState } from "react";
import type { Translate } from "../i18n";
import "./ct.css";
import { createScene, type Scene } from "./scene";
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
  onSlices(s: Slices): void;
  /** The browser took the drawing away, or could not start it. */
  onLost(): void;
}

/** The picture. It is hidden from assistive technology: the controls beside it reach everything it does. */
export function CtStage({ t, volume, view, win, look, turn, cut, slices, onSlices, onLost }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<Scene | null>(null);
  const out = useRef({ onSlices, onLost });
  out.current = { onSlices, onLost };

  useEffect(() => {
    let over = false;
    let made: Scene | null = null;
    createScene(host.current!, { slices: (s) => over || out.current.onSlices(s), lost: () => over || out.current.onLost() }).then(
      async (next) => {
        if (over) return next.dispose();
        made = next;
        await next.show(volume);
        if (!over) setScene(next);
      },
      () => over || out.current.onLost(),
    );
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
  useEffect(() => {
    if (slices) for (const p of PLANES) scene?.setSlice(p, slices[p].slice);
  }, [scene, slices]);

  return <div ref={host} className="ct-host" />;
}
