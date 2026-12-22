// The public API of medical-ai-gateway, through the web Worker. Same origin only.
import type { ChatAnswer, ChatRequest, ConfigView, ErrorCode, QuotaView, Stage, Vote } from "../../vendor/contracts/api";

export type ChatErrorCode = ErrorCode | "network";

export class ChatError extends Error {
  readonly code: ChatErrorCode;
  readonly resetsAt: number | undefined;
  constructor(code: ChatErrorCode, resetsAt?: number) {
    super(code);
    this.code = code;
    this.resetsAt = resetsAt;
  }
}

const aborted = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

async function call(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch (e) {
    if (aborted(e)) throw e;
    throw new ChatError("network");
  }
  if (res.ok) return res;
  const problem = (await res.json().catch(() => null)) as { code?: ErrorCode } | null;
  throw new ChatError(problem?.code ?? "network");
}

const post = (body: unknown, signal?: AbortSignal): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
  ...(signal ? { signal } : {}),
});

/** `status` events, then one `answer` or `error`. A stream that stops before that is a lost connection. */
async function ask(req: ChatRequest, onStage: (stage: Stage) => void, signal: AbortSignal): Promise<ChatAnswer> {
  const res = await call("/api/chat", post(req, signal));
  const reader = res.body?.getReader();
  if (!reader) throw new ChatError("network");
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    let chunk;
    try {
      chunk = await reader.read();
    } catch (e) {
      if (aborted(e)) throw e;
      throw new ChatError("network");
    }
    if (chunk.done) throw new ChatError("network");
    buffer += decoder.decode(chunk.value, { stream: true });
    for (let end = buffer.indexOf("\n\n"); end >= 0; end = buffer.indexOf("\n\n")) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const name = /^event: (.*)$/m.exec(block)?.[1];
      const data = JSON.parse(/^data: (.*)$/m.exec(block)?.[1] ?? "null");
      if (name === "status") onStage(data.stage);
      else if (name === "answer") return data as ChatAnswer;
      else if (name === "error") throw new ChatError(data.code, data.resetsAt ?? undefined);
    }
  }
}

export const api = {
  ask,
  config: async (): Promise<ConfigView> => (await call("/api/config")).json() as Promise<ConfigView>,
  openSession: async (turnstileToken: string): Promise<void> => void (await call("/api/session", post({ turnstileToken }))),
  quota: async (): Promise<QuotaView> => (await call("/api/quota")).json() as Promise<QuotaView>,
  feedback: async (topicId: string, vote: Vote): Promise<void> => void (await call("/api/feedback", post({ topicId, vote }))),
};

export type Api = typeof api;
