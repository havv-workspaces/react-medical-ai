import { describe, expect, it, vi } from "vitest";
import type { ChatAnswer, ChatRequest } from "../../vendor/contracts/api";
import { ChatError, type Api } from "./api";
import { createChat } from "./state";

const answer = (text: string, kind: ChatAnswer["kind"] = "answer"): ChatAnswer => ({
  kind,
  text,
  citations: [],
  cached: false,
  quota: { dayLeft: 9, monthLeft: 49, resetsAt: 1 },
});

function setup(replies: ((req: ChatRequest, signal: AbortSignal) => Promise<ChatAnswer>)[] = []) {
  const asked: ChatRequest[] = [];
  const api: Api = {
    config: vi.fn(async () => ({ siteKey: "key", corpusVersion: "v1", limits: { day: 10, month: 50, siteDay: 200, siteNeurons: 8000 }, topics: [{ id: "viem-phoi", vi: "Viêm phổi", en: "Pneumonia", findingIds: ["pneumonia"] }] })),
    openSession: vi.fn(async () => undefined),
    quota: vi.fn(async () => ({ dayLeft: 10, monthLeft: 50, resetsAt: 1 })),
    feedback: vi.fn(async () => undefined),
    ask: vi.fn(async (req, _onStage, signal) => {
      asked.push(req);
      return (replies.shift() ?? (async () => answer(`trả lời ${asked.length}`)))(req, signal);
    }),
  };
  const solve = vi.fn(async (_siteKey: string) => "token");
  return { chat: createChat({ api, solve }), api, solve, asked };
}
const failing = (code: ConstructorParameters<typeof ChatError>[0], resetsAt?: number) => async () => {
  throw new ChatError(code, resetsAt);
};
const hanging = () => (_req: ChatRequest, signal: AbortSignal) =>
  new Promise<ChatAnswer>((_, reject) => signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));

describe("chat state", () => {
  it("opens once, on the first need: config, Turnstile, session, quota", async () => {
    const { chat, api, solve } = setup();
    expect(api.config).not.toHaveBeenCalled();
    await Promise.all([chat.open(), chat.open()]);
    await chat.send("a");
    expect(solve).toHaveBeenCalledTimes(1);
    expect(solve).toHaveBeenCalledWith("key");
    expect(api.openSession).toHaveBeenCalledTimes(1);
  });

  it("a network failure keeps the question and allows retry", async () => {
    const { chat } = setup([failing("network")]);
    await chat.send("Viêm phổi là gì?");
    const [turn] = chat.get().turns;
    expect([turn?.question, turn?.error?.code]).toEqual(["Viêm phổi là gì?", "network"]);
    await chat.retry(turn!.id);
    expect(chat.get().turns).toHaveLength(1);
    expect(chat.get().turns[0]?.answer?.kind).toBe("answer");
  });

  it("a session that ran out is solved again and the question sent once more, only once", async () => {
    const { chat, solve, asked } = setup([failing("session_required")]);
    await chat.send("a");
    expect([solve.mock.calls.length, asked.length]).toEqual([2, 2]);
    expect(chat.get().turns[0]?.answer).toBeDefined();
    const twice = setup([failing("session_required"), failing("session_required")]);
    await twice.chat.send("a");
    expect(twice.asked).toHaveLength(2);
    expect(twice.chat.get().turns[0]?.error?.code).toBe("session_required");
  });

  it("a session that could not be opened is tried again next time", async () => {
    const { chat, solve } = setup();
    solve.mockRejectedValueOnce(new ChatError("network"));
    await chat.send("a");
    expect(chat.get().turns[0]?.error?.code).toBe("network");
    await chat.retry(chat.get().turns[0]!.id);
    expect(chat.get().turns[0]?.answer).toBeDefined();
  });

  it("a late answer to an aborted question changes nothing", async () => {
    let release!: (a: ChatAnswer) => void;
    const { chat, asked } = setup([() => new Promise<ChatAnswer>((resolve) => (release = resolve))]);
    const first = chat.send("một");
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    await chat.send("hai");
    release(answer("trễ"));
    await first;
    expect(chat.get().turns.map((t) => [t.question, t.answer?.text])).toEqual([["hai", "trả lời 2"]]);
  });

  it("retrying an older question drops the one still waiting, and leaves no turn without an end", async () => {
    const { chat, asked } = setup([failing("network"), hanging()]);
    await chat.send("một");
    const waiting = chat.send("hai");
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    await chat.retry(chat.get().turns[0]!.id);
    await waiting;
    expect(chat.get().turns.map((t) => [t.question, t.answer?.text, t.error?.code])).toEqual([["một", "trả lời 3", undefined]]);
  });

  it("stops waiting after a minute and says the connection failed", async () => {
    vi.useFakeTimers();
    try {
      const { chat } = setup([hanging()]);
      const sent = chat.send("a");
      await vi.advanceTimersByTimeAsync(60_000);
      await sent;
      expect(chat.get().turns[0]?.error?.code).toBe("network");
    } finally {
      vi.useRealTimers();
    }
  });

  it("history keeps the last 2 answered pairs, never a refusal or a fixed reply", async () => {
    const { chat, asked } = setup([async () => answer("A"), async () => answer("gọi 115", "emergency"), async () => answer("B"), async () => answer("C")]);
    for (const q of ["a", "cấp cứu", "b", "c"]) await chat.send(q);
    await chat.send("d");
    expect(asked[0]).toEqual({ question: "a" });
    expect(asked[4]?.history).toEqual([
      { question: "b", answer: "B" },
      { question: "c", answer: "C" },
    ]);
  });

  it("a question from a finding carries the question and the finding, nothing else", async () => {
    const { chat, asked } = setup();
    await chat.send("Viêm phổi là gì?", "pneumonia");
    expect(asked[0]).toStrictEqual({ question: "Viêm phổi là gì?", findingId: "pneumonia" });
  });

  it("a used-up quota shows zero turns and its reset time", async () => {
    const { chat } = setup([failing("quota_day", 123)]);
    await chat.send("a");
    expect(chat.get().quota).toEqual({ dayLeft: 0, monthLeft: 50, resetsAt: 123 });
  });

  it("an answer with no readable counter keeps the last known count", async () => {
    const { chat } = setup([async () => ({ ...answer("x", "emergency"), quota: { dayLeft: 0, monthLeft: 0, resetsAt: 0 } })]);
    await chat.send("a");
    expect(chat.get().quota?.dayLeft).toBe(10);
  });

  it("a suggestion makes no request", () => {
    const { chat, api, solve } = setup();
    chat.suggest({ topicId: "viem-phoi", question: "q", answer: "a [1]", citations: [] });
    expect(chat.get().turns[0]?.answer?.text).toBe("a [1]");
    for (const call of [api.config, api.openSession, api.quota, api.ask, api.feedback, solve]) expect(call).not.toHaveBeenCalled();
  });

  it("a vote is sent once, with the topic of the finding; without a topic there is nothing to vote on", async () => {
    const { chat, api } = setup();
    await chat.send("a");
    expect(chat.get().turns[0]?.topicId).toBeUndefined();
    await chat.send("b", "pneumonia");
    const turn = chat.get().turns[1]!;
    await chat.vote(turn.id, "useful");
    await chat.vote(turn.id, "not_useful");
    expect(api.feedback).toHaveBeenCalledTimes(1);
    expect(api.feedback).toHaveBeenCalledWith("viem-phoi", "useful");
  });

  it("stops waiting when Turnstile never answers, and retry solves again", async () => {
    vi.useFakeTimers();
    try {
      const { chat, solve } = setup();
      solve.mockImplementationOnce(() => new Promise<string>(() => undefined));
      const sent = chat.send("a");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(chat.get().turns[0]?.error?.code).toBe("network");
      await sent;
      await chat.retry(chat.get().turns[0]!.id);
      expect(solve).toHaveBeenCalledTimes(2);
      expect(chat.get().turns[0]?.answer).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a vote after the session ran out opens a new one and is sent again", async () => {
    const { chat, api, solve } = setup();
    await chat.send("b", "pneumonia");
    vi.mocked(api.feedback).mockRejectedValueOnce(new ChatError("session_required"));
    await chat.vote(chat.get().turns[0]!.id, "useful");
    expect([solve.mock.calls.length, vi.mocked(api.feedback).mock.calls.length]).toEqual([2, 2]);
    expect(chat.get().turns[0]?.vote).toBe("useful");
  });
});
