import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ChatError } from "./api";

const answer = { kind: "answer", text: "Sốt và ho [1].", citations: [], cached: false, quota: { dayLeft: 9, monthLeft: 49, resetsAt: 1 } };
const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

/** A response whose body arrives in pieces of `size` bytes, so events and characters are cut apart. */
function streamed(text: string, size: number): Response {
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size));
      c.close();
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

const serve = (response: () => Response | Promise<Response>) => vi.stubGlobal("fetch", vi.fn(async () => response()));
const ask = (onStage: (s: string) => void = () => undefined) => api.ask({ question: "a" }, onStage, new AbortController().signal);
const failure = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => undefined,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(ChatError);
  return (e as ChatError).code;
};

afterEach(() => vi.unstubAllGlobals());

describe("api.ask", () => {
  const whole = event("status", { stage: "searching" }) + event("status", { stage: "writing" }) + event("answer", answer);

  it("reads events split across chunks and inside a UTF-8 character", async () => {
    for (const size of [1, 3, 7, 10_000]) {
      serve(() => streamed(whole, size));
      const stages: string[] = [];
      await expect(ask((s) => stages.push(s))).resolves.toEqual(answer);
      expect(stages).toEqual(["searching", "writing"]);
    }
  });

  it("a stream that ends without an answer is a network failure", async () => {
    serve(() => streamed(event("status", { stage: "searching" }), 8));
    expect(await failure(ask())).toBe("network");
  });

  it("an error event keeps its code and reset time", async () => {
    serve(() => streamed(event("error", { code: "quota_day", resetsAt: 5 }), 4));
    const e = (await ask().catch((x: unknown) => x)) as ChatError;
    expect([e.code, e.resetsAt]).toEqual(["quota_day", 5]);
  });

  it("problem+json keeps its code", async () => {
    serve(() => Response.json({ code: "rate_limited", status: 429 }, { status: 429 }));
    expect(await failure(ask())).toBe("rate_limited");
  });

  it("no connection, or a reply that is not ours, is a network failure", async () => {
    serve(() => Promise.reject(new TypeError("offline")));
    expect(await failure(ask())).toBe("network");
    serve(() => new Response("<html>", { status: 500 }));
    expect(await failure(ask())).toBe("network");
  });
});
