import type { LeafBehavior } from "./types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/;

export const date: LeafBehavior = {
  expected: "a date",
  normalize(_field, value, fail) {
    if (value === "") return undefined;
    return typeof value === "string" && DATE_RE.test(value.trim())
      ? value.trim()
      : fail("a date as YYYY-MM-DD");
  },
  hint: () => "YYYY-MM-DD",
  example: () => "2026-01-31",
};

export const datetime: LeafBehavior = {
  expected: "a date and time",
  normalize(_field, value, fail) {
    if (value === "") return undefined;
    return typeof value === "string" && DATETIME_RE.test(value.trim())
      ? value.trim().replace("T", " ")
      : fail("a date and time as YYYY-MM-DD HH:mm");
  },
  hint: () => "YYYY-MM-DD HH:mm",
  example: () => '"2026-01-31 09:00"',
};
