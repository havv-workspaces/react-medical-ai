// Another sequence on screen: MR values have no common scale, so each is shown in its own range.
import type { Controls } from "../ct/state";
import type { Volume } from "../ct/types";

export const showing = (controls: Controls, { range }: Volume): Controls => ({ ...controls, preset: "custom", win: range, home: range });
