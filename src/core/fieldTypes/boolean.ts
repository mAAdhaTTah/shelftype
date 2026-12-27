import type { LeafBehavior } from "./types";

export const boolean: LeafBehavior = {
  expected: "true or false",
  normalize(_field, value, fail) {
    if (typeof value === "boolean") return value;
    if (value === "true") return true;
    if (value === "false") return false;
    return fail("true or false");
  },
  hint: () => "true|false",
  example: () => "true",
};
