import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CxrErrorCode } from "../cxr/types";
import { makeT } from "../i18n";
import { Answer } from "./Answer";
import { ChatPanel } from "./ChatPanel";
import type { Chat, ChatState } from "./state";

const t = makeT("vi");

const controller = (state: ChatState): Chat => ({
  get: () => state,
  subscribe: () => () => undefined,
  open: async () => undefined,
  send: async () => undefined,
  retry: async () => undefined,
  vote: async () => undefined,
  suggest: () => undefined,
});

const panel = (state: ChatState, lang: "vi" | "en" = "vi", findingId?: string) =>
  renderToStaticMarkup(<ChatPanel t={makeT(lang)} lang={lang} phase="idle" findingId={findingId} chat={controller(state)} />);

describe("answers", () => {
  it("renders whatever the text is as text, and links only https", () => {
    const html = renderToStaticMarkup(
      <Answer
        t={t}
        text={'<img src=x onerror="alert(1)"> [1][2]'}
        citations={[
          { n: 1, title: "<b>x</b>", url: "javascript:alert(1)" },
          { n: 2, title: "Hai", url: "https://example.org/a", pageStart: 12, pageEnd: 13 },
        ]}
      />,
    );
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>x");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("&lt;img");
    expect(html).toContain('<a href="https://example.org/a" rel="noopener noreferrer" target="_blank">Hai</a>');
    expect(html).toContain("trang 12-13");
    expect(html.match(/<a /g)).toHaveLength(1);
  });
});

describe("ChatPanel", () => {
  it("says Mun is an AI, and asks for no personal details next to the box", () => {
    expect(panel({ turns: [] })).toContain("Mun là trợ lý AI.");
    expect(panel({ turns: [] })).toMatch(/Đừng nhập tên hay thông tin cá nhân\.<\/p><form class="chat__form"/);
    expect(panel({ turns: [] }, "en")).toContain("Mun is an AI assistant.");
    expect(panel({ turns: [] }, "en")).toContain("Do not type names or personal details.");
  });

  it("Mun blames the file only when the file was the problem", () => {
    const line = (errorCode: CxrErrorCode, lang: "vi" | "en" = "vi") =>
      renderToStaticMarkup(<ChatPanel t={makeT(lang)} lang={lang} phase="error" errorCode={errorCode} findingId={undefined} chat={controller({ turns: [] })} />);
    expect(line("corrupt")).toContain("tệp này chưa mở được");
    for (const code of ["model_unavailable", "model_corrupt", "inference_failed"] as const) {
      expect(line(code), code).toContain("Ơ, Mun chưa tính được điểm. Bạn thử lại nhé.");
      expect(line(code, "en"), code).toContain("Hmm, Mun could not work out the scores. Try again.");
    }
  });

  it("is opened by Mun, and starts closed", () => {
    const html = panel({ turns: [] });
    expect(html).toMatch(/<button[^>]*aria-label="Hỏi Mun"[^>]*aria-expanded="false"/);
    expect(html).toContain('data-open="false"');
  });

  it("offers to ask about the selected finding", () => {
    expect(panel({ turns: [] })).not.toContain("Hỏi về");
    expect(panel({ turns: [] }, "vi", "pneumonia")).toContain("Hỏi về &quot;Viêm phổi&quot;");
  });

  it("at 0 turns it says when they come back and the composer still works", () => {
    const html = panel({ turns: [], quota: { dayLeft: 0, monthLeft: 40, resetsAt: Date.parse("2026-12-23T00:00:00Z") } });
    expect(html).toContain("Hết lượt");
    expect(html).toMatch(/<textarea[^>]*maxLength="500"/i);
    expect(html).not.toMatch(/<textarea[^>]*disabled/);
  });

  it("shows the turns left once known, and nothing before", () => {
    expect(panel({ turns: [] })).not.toContain("câu hôm nay");
    expect(panel({ turns: [], quota: { dayLeft: 8, monthLeft: 40, resetsAt: 1 } })).toContain("Còn 8 câu hôm nay");
  });

  it("shows the stage in a status line, and a failed question with retry", () => {
    const waiting = panel({ turns: [{ id: 1, question: "Hỏi một", stage: "searching" }] });
    expect(waiting).toMatch(/role="status"[^>]*>Đang tìm tài liệu/);
    const failed = panel({ turns: [{ id: 1, question: "Hỏi một", error: { code: "network" } }] });
    expect(failed).toContain("Hỏi một");
    expect(failed).toContain("Thử lại");
  });

  it("hides suggestions while there are none, and tells an English reader the answers are Vietnamese", () => {
    expect(panel({ turns: [] })).not.toContain("Câu hỏi gợi ý");
    expect(panel({ turns: [] }, "en")).toContain("Answers are in Vietnamese.");
  });
});
