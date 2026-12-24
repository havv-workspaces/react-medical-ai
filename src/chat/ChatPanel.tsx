import "./chat.css";
import { Button, Sheet } from "@workspaces/shared";
import { ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from "react";
import suggestions from "../../vendor/rust-medical-ai/contracts/suggestions.json";
import topics from "../../vendor/rust-medical-ai/contracts/topics.json";
import type { CxrErrorCode } from "../cxr/types";
import { findingName, type Lang, type Translate } from "../i18n";
import { Mun, MunBubble, type CtPhase } from "../mun/Mun";
import { MunFigure } from "../mun/MunFigure";
import { useMun } from "../mun/useMun";
import type { State } from "../state";
import { Answer } from "./Answer";
import { api } from "./api";
import { createChat, type Chat, type ChatTurn, type Suggestion } from "./state";
import { solve } from "./turnstile";

interface Props {
  t: Translate;
  lang: Lang;
  /** What the page is doing with the image; Mun shows it. */
  phase: State["phase"];
  /** Why there are no scores, when phase is "error". */
  errorCode?: CxrErrorCode;
  /** The finding selected in the results, if any: it picks the suggested questions. */
  findingId: string | undefined;
  /** The CT and MRI section is shown. */
  ct?: CtPhase;
  /** Tests pass their own. */
  chat?: Chat;
}

const PHONE = "(max-width: 799px)";

function usePhone(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = matchMedia(PHONE);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => matchMedia(PHONE).matches,
    () => false,
  );
}

export function ChatPanel({ t, lang, phase, errorCode, findingId, ct, chat: given }: Props) {
  const widget = useRef<HTMLDivElement>(null);
  const [chat] = useState(
    () =>
      given ??
      createChat({
        api,
        solve: async (siteKey) => {
          // on a phone the sheet, and the box in it, appear a frame after the press
          while (!widget.current) await new Promise(requestAnimationFrame);
          return solve(widget.current, siteKey);
        },
      }),
  );
  const state = useSyncExternalStore(chat.subscribe, chat.get, chat.get);
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const phone = usePhone();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  // a new question lands above the suggestions, which may be all the box was showing
  const newest = useRef<HTMLLIElement>(null);
  const asked = state.turns[state.turns.length - 1]?.id;
  useEffect(() => {
    // its top: an answer can be taller than the box
    newest.current?.scrollIntoView({ block: "start" });
  }, [asked]);

  const opened = () => void chat.open().catch(() => undefined);
  const close = () => {
    setOpen(false);
    // the focus goes back to Mun only if it was in the box, not if the reader is elsewhere on the page
    const at = document.activeElement;
    if (!at || at === document.body || at.closest(".mun-home, .mun-panel, .mun-sheet")) button.current?.focus();
  };
  const toggle = () => {
    if (open) return close();
    setOpen(true);
    // as before: a phone starts the session when the sheet opens, a desktop at the first focus of the box
    if (phone) opened();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  // on the window: Esc must also work while the focus is on Mun, outside the box
  useEffect(() => {
    if (!open || phone) return;
    const onEsc = (e: globalThis.KeyboardEvent) => {
      // not the Esc that cancels a Vietnamese composition
      if (e.key === "Escape" && !e.isComposing && !e.defaultPrevented) closeRef.current();
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open, phone]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const question = draft.trim();
    if (!question) return;
    setDraft("");
    void chat.send(question);
  };
  const onKey = (e: KeyboardEvent) => {
    // Enter sends; not while a Vietnamese input method is still composing
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e as unknown as FormEvent);
  };

  const topic = topics.find((x) => x.findingIds.includes(findingId ?? ""))?.id;
  const offered = (suggestions as Suggestion[]).filter((s) => s.topicId === topic);
  const { quota, turns } = state;
  const mun = useMun({ phase, errorCode, turns, open, phone, panel });
  const name = findingId ? findingName(findingId, lang) : undefined;

  const status = (turn: ChatTurn) => !turn.answer && !turn.error && t(turn.stage === "writing" ? "chat.writing" : "chat.searching");

  const body = (
    <div className="chat">
      {quota && (
        <p className="chat__quota">
          {quota.dayLeft > 0
            ? t("chat.left", { n: quota.dayLeft })
            : t("chat.reset", { time: new Date(quota.resetsAt).toLocaleString(lang === "vi" ? "vi-VN" : "en-GB", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) })}
        </p>
      )}
      <p className="note">
        {t("chat.about")} {t("chat.privacy")}
      </p>
      <ul className="chat__turns">
        {turns.map((turn) => (
          <li key={turn.id} ref={turn.id === asked ? newest : undefined} className="chat__turn">
            <p className="chat__question">
              <span className="chat__you">{t("chat.you")}:</span> {turn.question}
            </p>
            {turn.answer && <Answer t={t} text={turn.answer.text} citations={turn.answer.citations} />}
            {turn.answer?.kind === "answer" && turn.topicId && (
              <p className="chat__vote">
                {turn.vote ? (
                  t("chat.voted")
                ) : (
                  <>
                    <Button onClick={() => void chat.vote(turn.id, "useful")}>{t("chat.useful")}</Button>
                    <Button onClick={() => void chat.vote(turn.id, "not_useful")}>{t("chat.not_useful")}</Button>
                  </>
                )}
              </p>
            )}
            {turn.error && (
              <div className="chat__error" role="alert">
                <p>{t(`chat.error.${turn.error.code}`)}</p>
                {turn.error.code !== "quota_day" && turn.error.code !== "quota_month" && <Button onClick={() => void chat.retry(turn.id)}>{t("retry")}</Button>}
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="status" role="status">
        {turns.map((turn) => status(turn) || null)}
      </p>
      {(offered.length > 0 || findingId) && (
        <div className="chat__suggestions">
          {offered.length > 0 && <span>{t("chat.suggested")}</span>}
          {offered.map((s) => (
            <Button key={s.question} onClick={() => chat.suggest(s)}>
              {s.question}
              <ChevronRight size={18} aria-hidden="true" />
            </Button>
          ))}
          {findingId && (
            // answers are in Vietnamese, so the question is too
            <Button className="chat__ask" onClick={() => void chat.send(`${findingName(findingId, "vi")} là gì?`, findingId)}>{t("chat.ask_about", { name: findingName(findingId, lang) })}</Button>
          )}
        </div>
      )}
      <div ref={widget} className="chat__widget" />
      <p className="note">{t("chat.no_personal")}</p>
      <form className="chat__form" onSubmit={submit}>
        <textarea aria-label={t("chat.input")} placeholder={t("chat.input")} rows={2} maxLength={500} value={draft} onFocus={opened} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} />
        <Button variant="primary" type="submit">
          {t("chat.send")}
        </Button>
      </form>
    </div>
  );

  // the box follows Mun in the document, so Tab goes from Mun into it
  return (
    <>
      <Mun t={t} view={mun} name={name} ct={ct} open={open} phone={phone} buttonRef={button} onToggle={toggle} />
      {phone ? (
        <Sheet className="mun-sheet" open={open} onClose={close} title={t("chat.title")} closeLabel={t("chat.close")}>
          <span className="mun-perch">
            <MunFigure state={mun.state} blink={mun.blink} />
            <MunBubble t={t} view={mun} name={name} ct={ct} />
          </span>
          {body}
        </Sheet>
      ) : (
        <section ref={panel} id="mun-chat" className="mun-panel" role="dialog" aria-labelledby="mun-chat-title" data-open={open}>
          <header className="mun-panel__head">
            <h2 id="mun-chat-title" className="mun-panel__title">
              {t("chat.title")}
            </h2>
            <button type="button" className="icon-btn" aria-label={t("chat.close")} title={t("chat.close")} onClick={close}>
              <X size={20} aria-hidden="true" />
            </button>
          </header>
          <div className="mun-panel__body">{body}</div>
        </section>
      )}
    </>
  );
}
