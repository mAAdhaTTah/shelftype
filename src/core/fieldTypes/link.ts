import { toLink } from "../values";
import type { LeafBehavior } from "./types";

export const link: LeafBehavior = {
  expected: "a link to a note",
  normalize(_field, value, fail) {
    if (value === "") return undefined;
    return typeof value === "string"
      ? toLink(value)
      : fail("a note's name, such as Ada Lovelace");
  },
  hint: field => (field.to ? `${field.to} name` : "note name"),
  example: () => '"Note name"',
};
