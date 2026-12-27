import type { LeafKind } from "./types";

export const number: LeafKind = {
  expected: "a number",
  normalize(_field, value, fail) {
    if (typeof value === "string" && value.trim() === "") return undefined;
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? n : fail("a number");
  },
  hint: () => "number",
  example: () => "1",
};
