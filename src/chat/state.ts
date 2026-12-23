// The conversation, outside React so that it survives the phone sheet closing and can be tested.
// History is held here and nowhere else: nothing is stored on a server or on disk.
import type { ChatAnswer, ChatRequest, Citation, ConfigView, QuotaView, Stage, Vote } from "../../vendor/contracts/api";
import { ChatError, type Api, type ChatErrorCode } from "./api";

/** Longer than any answer takes; after it the connection is taken to be gone. */
const WAIT_MS = 60_000;
const HISTORY_PAIRS = 2;

export interface Suggestion {
  topicId: string;
  question: string;
  answer: string;
  citations: Citation[];
}

export interface ChatTurn {
  id: number;
  question: string;
  findingId?: string;
  /** Known for questions about a finding and for suggestions: only those can be rated. */
  topicId?: string;
  stage?: Stage;
  answer?: Pick<ChatAnswer, "kind" | "text" | "citations">;
  error?: { code: ChatErrorCode; resetsAt?: number };
  vote?: Vote;
}

export interface ChatState {
  turns: ChatTurn[];
  quota?: QuotaView;
}

export interface Chat {
  get(): ChatState;
  subscribe(listener: () => void): () => void;
  /** Turnstile and the session, on the first need. */
  open(): Promise<void>;
  send(question: string, findingId?: string): Promise<void>;
  retry(id: number): Promise<void>;
  vote(id: number, vote: Vote): Promise<void>;
  suggest(suggestion: Suggestion): void;
}

export function createChat({ api, solve }: { api: Api; solve: (siteKey: string) => Promise<string> }): Chat {
  let state: ChatState = { turns: [] };
  const listeners = new Set<() => void>();
  let nextId = 1;
  let pending: AbortController | undefined;
  let session: Promise<void> | undefined;
  let config: ConfigView | undefined;

  const set = (next: ChatState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  /** Does nothing for a turn that is gone. */
  const patch = (id: number, change: (turn: ChatTurn) => ChatTurn) =>
    set({ ...state, turns: state.turns.map((t) => (t.id === id ? change(t) : t)) });

  const open = () => {
    if (session) return session;
    const opening: Promise<void> = (async () => {
      config = await api.config();
      await api.openSession(await solve(config.siteKey));
      set({ ...state, quota: await api.quota() });
    })().catch((e: unknown) => {
      // an attempt that was given up on must not drop the one that came after it
      if (session === opening) session = undefined;
      throw e;
    });
    session = opening;
    return opening;
  };

  const request = (turn: ChatTurn): ChatRequest => {
    const history = state.turns
      .filter((t) => t.id < turn.id && t.answer?.kind === "answer")
      .slice(-HISTORY_PAIRS)
      .map((t) => ({ question: t.question, answer: t.answer!.text }));
    return { question: turn.question, ...(turn.findingId ? { findingId: turn.findingId } : {}), ...(history.length ? { history } : {}) };
  };

  const failed = (id: number, error: ChatError) => {
    const { code, resetsAt } = error;
    const spent = code === "quota_day" || code === "quota_month";
    if (spent && state.quota) {
      set({ ...state, quota: { dayLeft: 0, monthLeft: code === "quota_month" ? 0 : state.quota.monthLeft, resetsAt: resetsAt ?? state.quota.resetsAt } });
    }
    patch(id, ({ stage: _, ...t }) => ({ ...t, error: { code, ...(resetsAt ? { resetsAt } : {}) } }));
  };

  const run = async (turn: ChatTurn) => {
    const abort = new AbortController();
    pending = abort;
    let timedOut = false;
    let opening = false;
    const timer = setTimeout(() => {
      timedOut = true;
      // Turnstile or the session never answered: the next try starts over
      if (opening) session = undefined;
      abort.abort();
    }, WAIT_MS);
    const once = async () => {
      // open() takes no signal, so the wait for it has to end here
      const gone = new Promise<never>((_, reject) => abort.signal.addEventListener("abort", () => reject(abort.signal.reason), { once: true }));
      opening = true;
      await Promise.race([open(), gone]);
      opening = false;
      abort.signal.throwIfAborted();
      return api.ask(request(turn), (stage) => !abort.signal.aborted && patch(turn.id, (t) => ({ ...t, stage })), abort.signal);
    };
    try {
      const answer = await once().catch((e: unknown) => {
        if (!(e instanceof ChatError && e.code === "session_required")) throw e;
        session = undefined;
        return once();
      });
      if (abort.signal.aborted) return;
      // all zeros: the counter could not be read
      if (answer.quota.resetsAt > 0) set({ ...state, quota: answer.quota });
      const topicId = config?.topics.find((t) => t.findingIds.includes(turn.findingId ?? ""))?.id;
      const { kind, text, citations } = answer;
      patch(turn.id, ({ stage: _, ...t }) => ({ ...t, answer: { kind, text, citations }, ...(topicId ? { topicId } : {}) }));
    } catch (e) {
      // a question replaced by a newer one says nothing
      if (abort.signal.aborted && !timedOut) return;
      failed(turn.id, e instanceof ChatError ? e : new ChatError("network"));
    } finally {
      clearTimeout(timer);
      if (pending === abort) pending = undefined;
    }
  };

  /** One question waits at a time: a newer one takes the place of the one still waiting. */
  const replacePending = () => {
    pending?.abort();
    return state.turns.filter((t) => t.answer || t.error);
  };

  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    open,
    send: (question, findingId) => {
      const turn: ChatTurn = { id: nextId++, question, ...(findingId ? { findingId } : {}) };
      set({ ...state, turns: [...replacePending(), turn] });
      return run(turn);
    },
    retry: (id) => {
      const turn = state.turns.find((t) => t.id === id && t.error);
      if (!turn) return Promise.resolve();
      const { error: _, ...again } = turn;
      // taken before the error is cleared, so the retried turn is among the finished ones that stay
      set({ ...state, turns: replacePending().map((t) => (t.id === id ? again : t)) });
      return run(again);
    },
    vote: async (id, vote) => {
      const turn = state.turns.find((t) => t.id === id);
      if (!turn?.topicId || turn.vote) return;
      // marked before the request, so that two presses send one vote
      patch(id, (t) => ({ ...t, vote }));
      const { topicId } = turn;
      const once = async () => {
        await open();
        await api.feedback(topicId, vote);
      };
      try {
        await once().catch((e: unknown) => {
          if (!(e instanceof ChatError && e.code === "session_required")) throw e;
          session = undefined;
          return once();
        });
      } catch {
        patch(id, ({ vote: _, ...t }) => t);
      }
    },
    suggest: ({ topicId, question, answer, citations }) => {
      set({ ...state, turns: [...replacePending(), { id: nextId++, question, topicId, answer: { kind: "answer", text: answer, citations } }] });
    },
  };
}
