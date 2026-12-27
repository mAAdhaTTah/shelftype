/**
 * Checking a note's values against the fields its types define now. A type
 * can change after notes were made from it, so an older note may hold a
 * select value that is no longer an option, miss a field that has become
 * required, or hold a value of another shape. Pure.
 *
 * These are reported, never enforced: the fields panel keeps a value it
 * cannot show, and shows what is wrong with it under the field.
 */
import { nearest, type FieldDef, type Problem } from "./schema";
import { valueToText } from "./template";
import { isEmpty, normalizeValue, valueHint, ValueError } from "./values";

/** A problem with the value of one of a note's fields. */
export interface FieldProblem extends Problem {
  /** What kind of problem it is, for styling and for its fix button. */
  kind: string;
  /** The name of the note's field the problem is in. */
  field: string;
}

export type ValueProblemKind = "required" | "option" | "shape" | "key";

export interface ValueProblem extends FieldProblem {
  kind: ValueProblemKind;
}

const EXPECTED: Partial<Record<FieldDef["type"], string>> = {
  text: "text",
  textarea: "text",
  number: "a number",
  boolean: "true or false",
  date: "a date",
  datetime: "a date and time",
  link: "a link to a note",
  list: "a list",
  object: "a set of keys",
};

const shown = (value: unknown): string =>
  typeof value === "string" ? `"${value}"` : JSON.stringify(value);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The problems with a note's values, field by field. Fields Shelftype
 * computes and the `tags` marker are left out; links are checked against
 * their targets elsewhere (see `links.ts`).
 */
export function valueProblems(
  fields: FieldDef[],
  values: Record<string, unknown>,
): ValueProblem[] {
  const out: ValueProblem[] = [];
  for (const field of fields) {
    if (field.type === "tags" || field.relation) continue;
    const value = values[field.name];
    if (isEmpty(value)) {
      if (field.required) {
        out.push({
          kind: "required",
          field: field.name,
          at: field.name,
          problem: "This field is required, and the note has no value for it.",
          fix:
            field.default === undefined
              ? "Give it a value."
              : "Give it a value, or fill in its default.",
        });
      }
      continue;
    }
    out.push(...check(field, value, field.name, field.name));
  }
  return out;
}

function check(
  field: FieldDef,
  value: unknown,
  top: string,
  at: string,
): ValueProblem[] {
  const problem = (
    kind: ValueProblemKind,
    text: string,
    fix: string,
  ): ValueProblem => ({ kind, field: top, at, problem: text, fix });
  switch (field.type) {
    case "list": {
      if (!Array.isArray(value)) {
        return [
          problem(
            "shape",
            `${shown(value)} is a single value, not a list.`,
            'Make it a list: one item per line, each starting with "- ". Editing the field in the fields panel does this.',
          ),
        ];
      }
      const item = field.of;
      if (!item) return [];
      return value.flatMap((v, i) =>
        isEmpty(v)
          ? []
          : check({ ...item, name: field.name }, v, top, `${at}[${i + 1}]`),
      );
    }
    case "object": {
      if (!isRecord(value)) {
        return [
          problem(
            "shape",
            `${shown(value)} is not ${EXPECTED.object}.`,
            `Write it as ${valueHint(field)}.`,
          ),
        ];
      }
      const known = field.fields ?? [];
      const names = known.map(f => f.name);
      const out: ValueProblem[] = [];
      for (const sub of known) {
        const v = value[sub.name];
        if (!isEmpty(v)) out.push(...check(sub, v, top, `${at}.${sub.name}`));
      }
      for (const key of Object.keys(value)) {
        if (names.includes(key)) continue;
        const guess = nearest(key, names);
        out.push(
          problem(
            "key",
            `"${key}" is not one of its keys, so the fields panel does not show it.`,
            `${guess ? `Rename it to "${guess}", or remove it` : "Remove it"}. Its keys are: ${names.join(", ") || "(none)"}.`,
          ),
        );
      }
      return out;
    }
    case "select": {
      const options = field.options ?? [];
      const values = options.map(o => o.value);
      if (typeof value === "string" && values.includes(value)) return [];
      const text = valueToText(value);
      const byLabel = options.find(
        o => o.label.toLowerCase() === text.trim().toLowerCase(),
      );
      const guess = byLabel?.value ?? nearest(text, values);
      return [
        problem(
          "option",
          `${shown(value)} is not one of the options.`,
          `${guess ? `Did you mean "${guess}"? ` : ""}Pick one of: ${values.join(", ")}.`,
        ),
      ];
    }
    case "tags":
      return [];
    default:
      try {
        normalizeValue(field, value);
        return [];
      } catch (error) {
        if (!(error instanceof ValueError)) throw error;
        return [
          problem(
            "shape",
            `${shown(value)} is not ${EXPECTED[field.type] ?? field.type}.`,
            `Set it again in the fields panel, or write it as ${valueHint(field)}.`,
          ),
        ];
      }
  }
}
