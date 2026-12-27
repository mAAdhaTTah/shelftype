import type { LeafKind } from "./types";

/** Only marks where the note's tags go: it holds no value of its own. */
export const tags: LeafKind = {
  expected: "tags",
  normalize: () => undefined,
  hint: () => "",
  example: () => '""',
};
