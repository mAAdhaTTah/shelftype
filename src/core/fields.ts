/**
 * Field values: turning what a person or agent supplies into what goes in
 * frontmatter, keeping what does not fit, and describing how to write a
 * value. Pure.
 *
 * What each kind of field does is in `kinds/`. This module only goes
 * through values: into a list's items and an object's keys, the same way
 * for every operation, by asking the container for its parts.
 *
 * The CLI passes every flag as a string, so each kind has a string
 * convention, documented by `valueHint` and shown by `shelftype:describe`:
 *
 * - text, textarea: the string as given
 * - number: a number
 * - boolean: `true` or `false` (a bare flag means true)
 * - date: `YYYY-MM-DD`; datetime: `YYYY-MM-DD HH:mm`
 * - select: one of the option values
 * - link: a note name, with or without `[[ ]]`
 * - list: a JSON array, or comma-separated items when the items are simple
 * - object: a JSON object
 */
import { isContainer, kindOf, type ContainerKind, type Part } from "./kinds";
import type { Fields } from "./kinds/types";
import type { FieldDef } from "./schema";
import { ValueError } from "./values";

/** How kinds reach the fields they hold. */
export const fields: Fields = {
  hint: field => valueHint(field),
  example: field => exampleValue(field),
};

/** A short, concrete description of how to write this field's value. */
export function valueHint(field: FieldDef): string {
  return kindOf(field).hint(field, fields);
}

/** A value for an example command, quoted for a shell. */
export function exampleValue(field: FieldDef): string {
  return kindOf(field).example(field, fields);
}

/**
 * The parts of a container field's value, or undefined when it does not
 * have the container's shape. Undefined `parts` for a field that is not a
 * container.
 */
export function partsOf(
  field: FieldDef,
  value: unknown,
  at: string = field.name,
):
  | { kind: ContainerKind; parts: Part[]; keys: string[] }
  | { kind: ContainerKind; parts?: undefined }
  | undefined {
  const kind = kindOf(field);
  if (!isContainer(kind)) return undefined;
  const split = kind.split(field, value, at);
  return split ? { kind, ...split } : { kind };
}

/** Check and tidy a value that already has its JSON shape. */
export function normalizeValue(field: FieldDef, value: unknown): unknown {
  const fail = (expected: string): never => {
    throw new ValueError(
      `${field.name}: expected ${expected}, got ${JSON.stringify(value)}`,
    );
  };
  if (value === undefined || value === null) return undefined;
  const kind = kindOf(field);
  if (!isContainer(kind)) return kind.normalize(field, value, fail);
  const split = kind.split(field, value, field.name);
  if (!split) return fail(`${kind.noun}, written as ${valueHint(field)}`);
  return kind.join(
    split.parts.map(p => {
      if (!p.field) {
        throw new ValueError(
          `${field.name}: "${p.key}" is not one of its keys. Remove it, or use one of: ${split.keys.join(", ")}`,
        );
      }
      return [p.key, normalizeValue(p.field, p.value)];
    }),
  );
}

/**
 * Tidy a value as `normalizeValue` does, but keep any part that does not
 * fit as it is, instead of failing: an item of a list, a key of an object,
 * or the whole value. The fields panel saves this way, so an edit to one
 * part of a value never loses or blocks the parts that were already there.
 */
export function normalizeKeeping(field: FieldDef, value: unknown): unknown {
  try {
    return normalizeValue(field, value);
  } catch (error) {
    if (!(error instanceof ValueError)) throw error;
  }
  const container = partsOf(field, value);
  if (!container?.parts) return value;
  return container.kind.join(
    container.parts.map(p => [
      p.key,
      p.field ? normalizeKeeping(p.field, p.value) : p.value,
    ]),
  );
}

/** Turn a CLI string into a field value. */
export function parseValue(field: FieldDef, raw: string): unknown {
  const kind = kindOf(field);
  const value = kind.fromCli ? kind.fromCli(field, raw, fields) : raw.trim();
  return normalizeValue(field, value);
}
