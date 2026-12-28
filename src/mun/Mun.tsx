import type { Ref } from "react";
import type { Translate } from "../i18n";
import { MunFigure } from "./MunFigure";
import type { MunView } from "./useMun";

/** What Mun says. Not announced: a routine every few seconds would keep interrupting a screen reader. */
export function MunBubble({ t, view, name, ct }: { t: Translate; view: MunView; name?: string; ct?: CtPhase }) {
  const { state } = view;
  // over a scan there is nothing for him to suggest
  if (state === "walk" || (ct === "viewing" && state === "wait")) return null;
  return (
    <p className="mun-bubble" aria-hidden="true" data-off={!view.bubble || undefined}>
      {t(state === "oops" && view.modelFailed ? "mun.stuck" : state === "wait" && ct ? (ct === "brain" ? "mun.wait_brain" : ct === "bone" ? "mun.wait_bone" : "mun.wait_ct") : `mun.${state}`, { name: name?.toLowerCase() ?? "" })}
    </p>
  );
}

/** "brain": the brain MRI section waiting for scans. */
export type CtPhase = "waiting" | "viewing" | "brain" | "bone";

interface Props {
  t: Translate;
  view: MunView;
  /** The selected finding, for the line that offers to talk about it. */
  name?: string;
  /** The CT and MRI section is shown: waiting for a scan, or with one on screen. */
  ct?: CtPhase;
  open: boolean;
  phone: boolean;
  buttonRef: Ref<HTMLButtonElement>;
  onToggle: () => void;
}

/** The floating Mun: the button of the assistant. */
export function Mun({ t, view, name, ct, open, phone, buttonRef, onToggle }: Props) {
  const { place, handlers } = view;
  return (
    <div
      ref={view.root}
      className="mun-home"
      data-side={place?.side}
      data-ready={view.ready || undefined}
      data-sheet={(open && phone) || undefined}
      data-rolling={view.rolling || undefined}
      data-dragging={view.dragging || undefined}
      style={place ? { translate: `${place.x}px ${place.y}px` } : undefined}
    >
      <MunBubble t={t} view={view} name={name} ct={ct} />
      {view.state === "listen" && (
        <svg className="mun-ecg" viewBox="0 0 80 24" aria-hidden="true">
          <path d="M0 12H22L27 4L34 21L40 12H52L56 8L60 12H80" pathLength="100" />
        </svg>
      )}
      {view.state === "sleep" && (
        <i className="mun-zz" aria-hidden="true">
          z z
        </i>
      )}
      <button
        ref={buttonRef}
        type="button"
        className="mun-button"
        aria-label={t("chat.open")}
        aria-expanded={open}
        aria-controls={phone ? undefined : "mun-chat"}
        onPointerDown={handlers.onPointerDown}
        onPointerMove={handlers.onPointerMove}
        onPointerUp={handlers.onPointerUp}
        onPointerCancel={handlers.onPointerCancel}
        onLostPointerCapture={handlers.onLostPointerCapture}
        onClick={(e) => handlers.onClick(e.detail === 0) && onToggle()}
      >
        <MunFigure state={view.state} blink={view.blink} />
      </button>
    </div>
  );
}
