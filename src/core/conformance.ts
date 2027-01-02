/**
 * Checking a note's values against the fields its types define now. A type
 * can change after notes were made from it, so an older note may hold a
 * select value that is no longer an option, miss a field that has become
 * required, or hold a value of another shape. Pure.
 *
 * These are reported, never enforced: the fields panel keeps a value it
 * cannot show, and shows what is wrong with it under the field.
 */
import { fields, normalizeValue, valueHint } from "./fields";
import { isContainer, behaviorOf, shown } from "./fieldTypes";
import { nearest, type FieldDef, type Problem } from "./schema";
import { isEmpty, ValueError } from "./values";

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

/**
 * The problems with a note's values, field by field. Fields Shelftype
 * computes and the `tags` marker are left out; links are checked against
 * their targets elsewhere (see `links.ts`).
 */
export function valueProblems(
  fields: FieldDef[],
  values: Record<string, unknown>,
  handledByEditor?: (field: FieldDef, value: unknown) => boolean,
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
    out.push(...check(field, value, field.name, field.name, handledByEditor));
  }
  return out;
}

function check(
  field: FieldDef,
  value: unknown,
  top: string,
  at: string,
  handledByEditor?: (field: FieldDef, value: unknown) => boolean,
): ValueProblem[] {
  if (handledByEditor?.(field, value)) return [];
  const problem = (found: {
    kind: ValueProblemKind;
    problem: string;
    fix: string;
  }): ValueProblem => ({ ...found, field: top, at });
  const behavior = behaviorOf(field);
  if (isContainer(behavior)) {
    const split = behavior.split(field, value, at);
    if (!split) return [problem(behavior.wrongShape(field, value, fields))];
    const { parts, keys } = split;
    // The parts the field defines first, then the keys it does not.
    return [
      ...parts.flatMap(p =>
        p.field && !isEmpty(p.value)
          ? check(p.field, p.value, top, p.at, handledByEditor)
          : [],
      ),
      ...parts
        .filter(p => !p.field)
        .map(p => {
          const key = String(p.key);
          const guess = nearest(key, keys);
          return problem({
            kind: "key",
            problem: `"${key}" is not one of its keys, so the fields panel does not show it.`,
            fix: `${guess ? `Rename it to "${guess}", or remove it` : "Remove it"}. Its keys are: ${keys.join(", ") || "(none)"}.`,
          });
        }),
    ];
  }
  if (behavior.problem) {
    const found = behavior.problem(field, value);
    return found ? [problem(found)] : [];
  }
  try {
    normalizeValue(field, value);
    return [];
  } catch (error) {
    if (!(error instanceof ValueError)) throw error;
    return [
      problem({
        kind: "shape",
        problem: `${shown(value)} is not ${behavior.expected}.`,
        fix: `Set it again in the fields panel, or write it as ${valueHint(field)}.`,
      }),
    ];
  }
}
