// What Mun shows. Nothing here ever looks at a score.
import type { ChatTurn } from "../chat/state";
import type { State } from "../state";

export type Mood = "sleep" | "pet" | "meow" | "walk" | "heart" | "temp" | "wash" | "write" | "torch" | "nod" | "sad";
export type MunState = Mood | "wait" | "listen" | "ready" | "think" | "oops";

/** Done one after another while nothing is happening. */
export const ROUTINES = ["walk", "heart", "temp", "wash", "write", "torch"] as const;

const MS: Partial<Record<Mood, number>> = { pet: 2600, meow: 900, walk: 3600, nod: 1600, sleep: 0 };

/** How long a mood lasts; 0: until Mun is woken. */
export const moodMs = (mood: Mood): number => MS[mood] ?? 3200;

export function munState({ mood, phase, busy }: { mood: Mood | null; phase: State["phase"]; busy: boolean }): MunState {
  const doing = phase === "working" ? "listen" : phase === "error" ? "oops" : busy ? "think" : null;
  // idle pastimes give way to real work; a press, a stroke or a reaction is an answer to the reader
  if (mood && !(doing && (mood === "sleep" || (ROUTINES as readonly Mood[]).includes(mood)))) return mood;
  return doing ?? (phase === "done" ? "ready" : "wait");
}

/** What a change in the conversation is worth: an answer that had to be waited for, or a vote. */
export function reaction(prev: readonly ChatTurn[], next: readonly ChatTurn[]): "nod" | "pet" | "sad" | null {
  for (const turn of next) {
    const was = prev.find((p) => p.id === turn.id);
    if (!was) continue;
    // a warning or a refusal has no sources to point at
    if (!was.answer && !was.error && turn.answer?.kind === "answer") return "nod";
    if (!was.vote && turn.vote) return turn.vote === "useful" ? "pet" : "sad";
  }
  return null;
}
