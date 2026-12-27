/**
 * What each field type (`text`, `date`, `list`, …) knows about its values.
 * Every field type has one entry in `FIELD_TYPE_BEHAVIORS` (see
 * `index.ts`), typed by `FieldType`, so a new type does not build until it
 * says how to read, write, describe and check its values. Pure.
 *
 * A field type is a leaf, which holds one value, or a container, which
 * holds other fields' values: a list's items or an object's keys. Code that
 * goes through values (normalizing, checking, link checks) asks a container
 * for its parts instead of knowing its shape. See `../fields.ts`.
 */
import type { FieldDef } from "../schema";

/** What a field type can ask of the fields it holds. */
export interface Fields {
  hint(field: FieldDef): string;
  example(field: FieldDef): string;
}

/** A problem a field type finds in a value, before it is put in a note. */
export interface FieldTypeProblem {
  kind: "option" | "shape";
  problem: string;
  fix: string;
}

interface Behavior {
  /** What a value of the type is, as a problem names it: "a date". */
  expected: string;
  /** A short, concrete description of how to write a value on the CLI. */
  hint(field: FieldDef, fields: Fields): string;
  /** A value to show in an example command, quoted for a shell. */
  example(field: FieldDef, fields: Fields): string;
  /**
   * Turn a CLI string into a value with its JSON shape, which is then
   * normalized. Throws a `ValueError` for a string that cannot be read.
   * Without it, the trimmed string is used.
   */
  fromCli?(field: FieldDef, raw: string, fields: Fields): unknown;
}

export interface LeafBehavior extends Behavior {
  /**
   * Check and tidy a value that has its JSON shape, never null or
   * undefined. `fail` throws a `ValueError` naming the field.
   */
  normalize(
    field: FieldDef,
    value: unknown,
    fail: (expected: string) => never,
  ): unknown;
  /**
   * The problem with a saved value, when the type says more than "this is
   * not <expected>", as select does. When given, it replaces that check.
   */
  problem?(field: FieldDef, value: unknown): FieldTypeProblem | undefined;
}

/** One part of a container's value: a list item or an object key. */
export interface Part {
  key: string | number;
  /** The field the part is a value of, or undefined for an unknown key. */
  field?: FieldDef;
  value: unknown;
  /** Where the part is, from the note's field: `phones[2].kind`. */
  at: string;
}

export interface ContainerBehavior extends Behavior {
  /** What a value must be, as a CLI error says it: "a list". */
  noun: string;
  /**
   * The parts of a value, in its own order, with the names of the keys it
   * may have. Undefined when the value does not have the container's shape.
   */
  split(
    field: FieldDef,
    value: unknown,
    at: string,
  ): { parts: Part[]; keys: string[] } | undefined;
  /** Put parts back together, each with its key and new value. */
  join(parts: [key: string | number, value: unknown][]): unknown;
  /** The problem with a value that does not have the container's shape. */
  wrongShape(field: FieldDef, value: unknown, fields: Fields): FieldTypeProblem;
}

export type FieldTypeBehavior = LeafBehavior | ContainerBehavior;

export const isContainer = (
  behavior: FieldTypeBehavior,
): behavior is ContainerBehavior => "split" in behavior;

/** A value as a problem quotes it. */
export const shown = (value: unknown): string =>
  typeof value === "string" ? `"${value}"` : JSON.stringify(value);
