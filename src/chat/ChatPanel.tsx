import "./chat.css";
import { Button, Card, Sheet } from "@workspaces/shared";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from "react";
import suggestions from "../../vendor/rust-medical-ai/contracts/suggestions.json";
import topics from "../../vendor/rust-medical-ai/contracts/topics.json";
import { findingName, type Lang, type Translate } from "../i18n";
import { Answer } from "./Answer";
import { api } from "./api";
import { createChat, type Chat, type ChatTurn, type Suggestion } from "./state";
import { solve } from "./turnstile";

/** A press of the button under the scores; `n` tells one press from the next. */
export interface AskRequest {
  findingId: string;
  n: number;
}

interface Props {
  t: Translate;
  lang: Lang;
  /** The finding selected in the results, if any: it picks the suggested questions. */
  findingId: string | undefined;
  request: AskRequest | null;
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

export function ChatPanel({ t, lang, findingId, request, chat: given }: Props) {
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
  const handled = useRef(0);

  useEffect(() => {
    if (!request || request.n === handled.current) return;
    handled.current = request.n;
    setOpen(true);
    // answers are in Vietnamese, so the question is too
    void chat.send(`${findingName(request.findingId, "vi")} là gì?`, request.findingId);
  }, [request, chat]);

  const opened = () => void chat.open().catch(() => undefined);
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
          <li key={turn.id} className="chat__turn">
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
      {offered.length > 0 && (
        <div className="chat__suggestions">
          <span>{t("chat.suggested")}</span>
          {offered.map((s) => (
            <Button key={s.question} onClick={() => chat.suggest(s)}>
              {s.question}
            </Button>
          ))}
        </div>
      )}
      <div ref={widget} className="chat__widget" />
      <form className="chat__form" onSubmit={submit}>
        <textarea aria-label={t("chat.input")} placeholder={t("chat.input")} rows={2} maxLength={500} value={draft} onFocus={opened} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} />
        <Button variant="primary" type="submit">
          {t("chat.send")}
        </Button>
      </form>
    </div>
  );

  if (!phone) {
    return (
      <Card className="chat-card">
        <h2 className="results__title">{t("chat.title")}</h2>
        {body}
      </Card>
    );
  }
  return (
    <div className="chat-card">
      <Button
        onClick={() => {
          setOpen(true);
          opened();
        }}
      >
        {t("chat.open")}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t("chat.title")} closeLabel={t("chat.close")}>
        {body}
      </Sheet>
    </div>
  );
}
