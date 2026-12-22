// Cloudflare Turnstile, loaded only when the chat is first used (CSP and tt-policy.js allow exactly this URL).
import { ChatError } from "./api";

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface Turnstile {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  remove(widgetId: string): void;
}
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let loading: Promise<void> | undefined;

function load(): Promise<void> {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = undefined;
      script.remove();
      reject(new ChatError("network"));
    };
    document.head.append(script);
  });
  return loading;
}

/** One token; the widget shows only if Cloudflare wants an interaction. */
export async function solve(container: HTMLElement, siteKey: string): Promise<string> {
  await load();
  const turnstile = window.turnstile;
  if (!turnstile) throw new ChatError("network");
  let widget: string | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      widget = turnstile.render(container, {
        sitekey: siteKey,
        appearance: "interaction-only",
        callback: resolve,
        "error-callback": () => reject(new ChatError("network")),
      });
    });
  } finally {
    if (widget !== undefined) turnstile.remove(widget);
  }
}
