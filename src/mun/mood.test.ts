import { describe, expect, it } from "vitest";
import type { ChatTurn } from "../chat/state";
import { moodMs, munState, reaction, ROUTINES } from "./mood";

const turn = (extra: Partial<ChatTurn> = {}): ChatTurn => ({ id: 1, question: "q", ...extra });
const answer = { kind: "answer" as const, text: "a", citations: [] };

describe("munState", () => {
  it("shows what the page is doing", () => {
    const at = (phase: "idle" | "working" | "done" | "error", busy = false) => munState({ mood: null, phase, busy });
    expect([at("idle"), at("working"), at("done"), at("error"), at("done", true), at("working", true)]).toEqual(["wait", "listen", "ready", "oops", "think", "listen"]);
  });

  it("waits at the confirm question as it does before a file", () => {
    expect(munState({ mood: null, phase: "confirm", busy: false })).toBe(munState({ mood: null, phase: "idle", busy: false }));
  });

  it("a passing mood wins", () => {
    expect(munState({ mood: "meow", phase: "working", busy: true })).toBe("meow");
  });

  it("sleep and routines give way to real work; a press or a stroke still shows", () => {
    for (const mood of ["sleep", "wash", "walk"] as const) {
      expect([munState({ mood, phase: "working", busy: false }), munState({ mood, phase: "done", busy: true }), munState({ mood, phase: "error", busy: false })]).toEqual(["listen", "think", "oops"]);
    }
    expect(munState({ mood: "pet", phase: "working", busy: false })).toBe("pet");
  });

  it("every routine and reaction ends by itself, sleep does not", () => {
    expect([moodMs("pet"), moodMs("meow"), moodMs("walk"), moodMs("nod"), moodMs("sleep"), moodMs("sad")]).toEqual([2600, 900, 3600, 1600, 0, 3200]);
    for (const routine of ROUTINES) expect(moodMs(routine)).toBeGreaterThan(0);
  });
});

describe("reaction", () => {
  it("nods when a question that was waiting gets its answer", () => {
    expect(reaction([turn()], [turn({ answer })])).toBe("nod");
  });

  it("stays still for a warning or a refusal: there are no sources to point at", () => {
    for (const kind of ["emergency", "no_source", "out_of_scope"] as const) expect(reaction([turn()], [turn({ answer: { ...answer, kind } })])).toBeNull();
  });

  it("does nothing for a suggestion, which arrives already answered, or for a failure", () => {
    expect(reaction([], [turn({ answer })])).toBeNull();
    expect(reaction([turn()], [turn({ error: { code: "network" } })])).toBeNull();
    expect(reaction([turn({ answer })], [turn({ answer })])).toBeNull();
  });

  it("is pleased by a useful vote and sorry about the other", () => {
    expect(reaction([turn({ answer })], [turn({ answer, vote: "useful" })])).toBe("pet");
    expect(reaction([turn({ answer })], [turn({ answer, vote: "not_useful" })])).toBe("sad");
    expect(reaction([turn({ answer, vote: "useful" })], [turn({ answer })])).toBeNull();
  });
});
