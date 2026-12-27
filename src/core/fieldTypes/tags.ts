import type { LeafBehavior } from "./types";

/** Only marks where the note's tags go: it holds no value of its own. */
export const tags: LeafBehavior = {
  expected: "tags",
  normalize: () => undefined,
  hint: () => "",
  example: () => '""',
};
