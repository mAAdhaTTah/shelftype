import { nearest } from "../schema";
import { valueToText } from "../template";
import { shown, type LeafBehavior } from "./types";

export const select: LeafBehavior = {
  expected: "one of the options",
  normalize(field, value, fail) {
    if (value === "") return undefined;
    if (typeof value !== "string") return fail("an option");
    const text = value.trim();
    const option = field.options?.find(
      o => o.value === text || o.label.toLowerCase() === text.toLowerCase(),
    );
    return option
      ? option.value
      : fail(`one of ${field.options?.map(o => o.value).join(", ")}`);
  },
  // A saved value must be an option's value exactly: a label, which the
  // CLI accepts, is not what the fields panel can show.
  problem(field, value) {
    const options = field.options ?? [];
    const values = options.map(o => o.value);
    if (typeof value === "string" && values.includes(value)) return undefined;
    const text = valueToText(value);
    const byLabel = options.find(
      o => o.label.toLowerCase() === text.trim().toLowerCase(),
    );
    const guess = byLabel?.value ?? nearest(text, values);
    return {
      kind: "option",
      problem: `${shown(value)} is not one of the options.`,
      fix: `${guess ? `Did you mean "${guess}"? ` : ""}Pick one of: ${values.join(", ")}.`,
    };
  },
  hint: field => (field.options ?? []).map(o => o.value).join("|"),
  example: field => field.options?.[0]?.value ?? "value",
};
