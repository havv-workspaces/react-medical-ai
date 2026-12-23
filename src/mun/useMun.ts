// Mun's life on the page: moods, routines, dragging, where he stands. The rules are in mood.ts and position.ts.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import type { ChatTurn } from "../chat/state";
import type { CxrErrorCode } from "../cxr/types";
import type { State } from "../state";
import { moodMs, munState, reaction, ROUTINES, type Mood, type MunState } from "./mood";
import { CORNERS, munPosition, nearestCorner, type Corner } from "./position";

const DRAG_FROM = 6;
const HOLD_MS = 700;
const ROUTINE_EVERY = 7000;
const SLEEP_AFTER = 45_000;
const BUBBLE_MS = 6000;
const STROLL = 160;
const STROLL_BACK = 1700;
const ROLL_MS = 1150;

const MODEL_ERRORS: readonly CxrErrorCode[] = ["model_unavailable", "model_corrupt", "inference_failed", "decoder_unavailable"];

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface MunView {
  state: MunState;
  /** The model, not the file, is why there are no scores. */
  modelFailed: boolean;
  bubble: boolean;
  rolling: boolean;
  dragging: boolean;
  blink: boolean;
  /** True once the first position has been painted: only then may changes of place travel. */
  ready: boolean;
  /** Null until the first measurement, in the browser. */
  place: { x: number; y: number; side: "left" | "right" } | null;
  root: RefObject<HTMLDivElement | null>;
  handlers: {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => void;
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => void;
    onPointerUp: () => void;
    onPointerCancel: () => void;
    onLostPointerCapture: () => void;
    /** True when the click was a press of Mun, not the end of a drag or a long stroke. A key press always is. */
    onClick: (byKeyboard: boolean) => boolean;
  };
}

interface Props {
  phase: State["phase"];
  errorCode?: CxrErrorCode;
  turns: readonly ChatTurn[];
  open: boolean;
  phone: boolean;
  /** The open desktop box. */
  panel: RefObject<HTMLElement | null>;
}

export function useMun({ phase, errorCode, turns, open, phone, panel }: Props): MunView {
  const root = useRef<HTMLDivElement>(null);
  const [mood, setMood] = useState<Mood | null>(null);
  const [corner, setCorner] = useState<Corner>(CORNERS[0]!);
  const [dragging, setDragging] = useState<{ x: number; y: number } | null>(null);
  const [stroll, setStroll] = useState(0);
  const [rolling, setRolling] = useState(false);
  const [blink, setBlink] = useState(false);
  const [ready, setReady] = useState(false);
  const [bubble, setBubble] = useState(true);
  const [place, setPlace] = useState<MunView["place"]>(null);
  const [measure, setMeasure] = useState(0);
  const timers = useRef<{ mood?: number; stroll?: number; roll?: number; hold?: number }>({});
  const grab = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const dragged = useRef(false);
  const stroked = useRef(false);

  const busyTurn = turns[turns.length - 1];
  const state = munState({ mood, phase, busy: !!busyTurn && !busyTurn.answer && !busyTurn.error });

  const feel = (next: Mood | null) => {
    window.clearTimeout(timers.current.mood);
    setMood(next);
    if (next && moodMs(next)) timers.current.mood = window.setTimeout(() => setMood(null), moodMs(next));
  };
  // the listeners and timers below outlive a render: they read the latest values from here
  const live = useRef({ mood, state, phase, open, dragging, feel });
  live.current = { mood, state, phase, open, dragging, feel };

  // a new phase of the page ends whatever Mun was doing
  useEffect(() => {
    live.current.feel(null);
    setStroll(0);
  }, [phase]);

  const before = useRef(turns);
  useEffect(() => {
    const what = reaction(before.current, turns);
    before.current = turns;
    if (what) live.current.feel(what);
  }, [turns]);

  useEffect(() => {
    setBubble(true);
    if (state === "listen" || state === "sleep") return;
    const timer = window.setTimeout(() => setBubble(false), BUBBLE_MS);
    return () => window.clearTimeout(timer);
  }, [state, open]);

  // asleep after a while without the reader; any sign of them wakes Mun
  useEffect(() => {
    let timer = 0;
    const rest = () => {
      window.clearTimeout(timer);
      if (live.current.mood === "sleep") live.current.feel(null);
      timer = window.setTimeout(() => live.current.feel("sleep"), SLEEP_AFTER);
    };
    const events = ["pointermove", "pointerdown", "keydown", "scroll", "wheel"];
    for (const name of events) window.addEventListener(name, rest, { passive: true });
    rest();
    return () => {
      window.clearTimeout(timer);
      for (const name of events) window.removeEventListener(name, rest);
    };
  }, []);

  // routines, blinking and eyes that follow the mouse: none of it for a reader who asked for less motion
  useEffect(() => {
    if (reducedMotion()) return;
    let turn = 0;
    let shut = 0;
    const routines = window.setInterval(() => {
      const now = live.current;
      // at the confirm question nothing moves: a stroll would carry Mun over the answers
      if (now.mood || now.dragging || now.phase === "confirm" || (now.state !== "wait" && now.state !== "ready")) return;
      const routine = ROUTINES[turn++ % ROUTINES.length]!;
      now.feel(routine);
      if (routine !== "walk" || now.open) return;
      setStroll(STROLL);
      timers.current.stroll = window.setTimeout(() => setStroll(0), STROLL_BACK);
    }, ROUTINE_EVERY);
    const blinking = window.setInterval(() => {
      setBlink(true);
      shut = window.setTimeout(() => setBlink(false), 140);
    }, 3800);
    const look = (e: globalThis.PointerEvent) => {
      const el = root.current;
      if (!el || e.pointerType !== "mouse") return;
      const r = el.getBoundingClientRect();
      const near = (v: number) => Math.max(-1, Math.min(1, v / 200));
      const x = near(e.clientX - r.left - r.width / 2) * 3;
      const y = near(e.clientY - r.top - r.height * 0.4) * 2.2;
      el.querySelector(".pupils")?.setAttribute("transform", `translate(${x} ${y})`);
    };
    window.addEventListener("pointermove", look, { passive: true });
    return () => {
      window.clearInterval(routines);
      window.clearInterval(blinking);
      window.clearTimeout(shut);
      window.removeEventListener("pointermove", look);
    };
  }, []);

  useEffect(() => {
    const t = timers.current;
    return () => {
      window.clearTimeout(t.mood);
      window.clearTimeout(t.stroll);
      window.clearTimeout(t.roll);
      window.clearTimeout(t.hold);
    };
  }, []);

  // measure again when the window, the page or the box changes size
  useEffect(() => {
    const again = () => setMeasure((n) => n + 1);
    const scrolled = () => live.current.phase === "working" && again();
    window.addEventListener("resize", again);
    window.addEventListener("scroll", scrolled, { passive: true });
    const sizes = new ResizeObserver(again);
    if (panel.current) sizes.observe(panel.current);
    const stage = document.querySelector(".stage");
    if (stage) sizes.observe(stage);
    return () => {
      window.removeEventListener("resize", again);
      window.removeEventListener("scroll", scrolled);
      sizes.disconnect();
    };
  }, [panel, phone]);

  const viewport = () => ({ w: document.documentElement.clientWidth, h: window.innerHeight });
  const size = () => ({ w: root.current?.offsetWidth ?? 0, h: root.current?.offsetHeight ?? 0 });
  const topEdge = () => {
    // the lowest of the bands above the page's controls: the section switch, else the notice
    const band = document.querySelector(".mode") ?? document.querySelector(".notice");
    return band ? Math.round(band.getBoundingClientRect().bottom + window.scrollY) + 12 : 12;
  };

  useLayoutEffect(() => {
    if (!root.current) return;
    const stage = document.querySelector(".stage")?.getBoundingClientRect() ?? null;
    const box = open && !phone ? panel.current : null;
    const next = munPosition({
      viewport: viewport(),
      size: size(),
      phase,
      stage,
      // offsets, not the painted box: an entrance animation must not move the target
      panel: box ? { left: box.offsetLeft, top: box.offsetTop } : null,
      dragging,
      corner,
      top: topEdge(),
      stroll,
    });
    setPlace((now) => (now && now.x === next.x && now.y === next.y && now.side === next.side ? now : next));
  }, [phase, open, phone, corner, dragging, stroll, measure, panel]);

  const placed = !!place;
  useEffect(() => {
    if (!placed) return;
    // one frame after the first position is on screen
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => setReady(true))));
    return () => cancelAnimationFrame(frame);
  }, [placed]);

  // the trolley shows while Mun travels, not while he walks
  const travelled = useRef<MunView["place"]>(null);
  const strolled = useRef(0);
  useEffect(() => {
    const from = travelled.current;
    travelled.current = place;
    const walking = strolled.current !== stroll || stroll !== 0;
    strolled.current = stroll;
    if (!from || !place || dragging || walking || reducedMotion()) return;
    setRolling(true);
    window.clearTimeout(timers.current.roll);
    timers.current.roll = window.setTimeout(() => setRolling(false), ROLL_MS);
    // `stroll` and `dragging` are read, not watched: only a new place starts the trolley
  }, [place]); // eslint-disable-line react-hooks/exhaustive-deps

  const release = () => {
    window.clearTimeout(timers.current.hold);
    grab.current = null;
    const at = live.current.dragging;
    if (!at) return;
    live.current.dragging = null;
    setDragging(null);
    setCorner(nearestCorner(at, { viewport: viewport(), size: size(), top: topEdge() }));
  };

  const handlers: MunView["handlers"] = {
    onPointerDown: (e) => {
      if (e.button !== 0) return;
      dragged.current = false;
      stroked.current = false;
      const r = root.current!.getBoundingClientRect();
      grab.current = { x: e.clientX, y: e.clientY, left: r.left, top: r.top };
      e.currentTarget.setPointerCapture(e.pointerId);
      timers.current.hold = window.setTimeout(() => {
        stroked.current = true;
        live.current.feel("pet");
      }, HOLD_MS);
    },
    onPointerMove: (e) => {
      const from = grab.current;
      if (!from) return;
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      if (!dragged.current && Math.hypot(dx, dy) < DRAG_FROM) return;
      dragged.current = true;
      window.clearTimeout(timers.current.hold);
      const to = { x: from.left + dx, y: from.top + dy };
      live.current.dragging = to;
      setDragging(to);
    },
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release,
    onClick: (byKeyboard) => {
      // a touch drag or a long press sends no click, so its mark may still be set here
      const real = byKeyboard || (!dragged.current && !stroked.current);
      dragged.current = false;
      stroked.current = false;
      if (real) feel("meow");
      return real;
    },
  };

  // the visitor is looking at the film: no floating line over it
  return { state, modelFailed: !!errorCode && MODEL_ERRORS.includes(errorCode), bubble: bubble && (phase !== "confirm" || open), rolling: rolling || !!dragging, dragging: !!dragging, blink, ready, place, root, handlers };
}
