import { afterEach, expect, it, vi } from "vitest";
import { solve } from "./turnstile";

afterEach(() => vi.unstubAllGlobals());

it("removes a widget that never answered before showing a new one", async () => {
  const turnstile = { render: vi.fn().mockReturnValueOnce("first").mockImplementationOnce((_: unknown, o: { callback: (token: string) => void }) => (queueMicrotask(() => o.callback("token")), "second")), remove: vi.fn() };
  const script: { onload?: () => void } = {};
  vi.stubGlobal("window", { turnstile });
  vi.stubGlobal("document", { createElement: () => script, head: { append: () => queueMicrotask(() => script.onload?.()) } });
  const box = {} as HTMLElement;
  void solve(box, "key");
  await vi.waitFor(() => expect(turnstile.render).toHaveBeenCalledTimes(1));
  await expect(solve(box, "key")).resolves.toBe("token");
  expect(turnstile.remove.mock.calls).toEqual([["first"], ["second"]]);
});
