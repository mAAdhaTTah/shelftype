import type { LeafBehavior } from "./types";

export const text: LeafBehavior = {
  expected: "text",
  normalize(_field, value, fail) {
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }
    return fail("text");
  },
  hint: () => "text",
  example: () => '"text"',
  // Text is taken as given, spaces and all.
  fromCli: (_field, raw) => raw,
};
