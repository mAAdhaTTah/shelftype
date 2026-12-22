/**
 * What the CLI says about objects: one note (`get`) and the notes of a type
 * (`list`). Pure, so the output an agent parses is unit-tested.
 */
import { isEmpty } from "./values";

/** One note as `shelftype:get` shows it. */
export interface ObjectView {
  path: string;
  /** Type names, primary first. */
  types: string[];
  /** Every field the note's types define, in type order. */
  fields: { name: string; label: string; value: unknown }[];
  actions: { id: string; label: string; applies: boolean }[];
  /** What is wrong with the note's links, by field. */
  problems: { field: string; problem: string; fix: string }[];
}

/** One row of `shelftype:list`. */
export interface ObjectRow {
  path: string;
  values: Record<string, unknown>;
}

/**
 * A value on one line: text as written, lists of plain values joined with
 * ", ", anything else as JSON. Tabs and line breaks become spaces, so a
 * value never breaks a row.
 */
export function valueText(value: unknown): string {
  let text: string;
  if (isEmpty(value)) text = "";
  else if (typeof value === "string") text = value;
  else if (typeof value === "number" || typeof value === "boolean") {
    text = String(value);
  } else if (
    Array.isArray(value) &&
    value.every(v => ["string", "number", "boolean"].includes(typeof v))
  ) {
    text = value.map(String).join(", ");
  } else text = JSON.stringify(value);
  return text.replace(/[\t\r\n]+/g, " ");
}

export function objectJson(view: ObjectView): unknown {
  const fields: Record<string, unknown> = {};
  for (const field of view.fields) fields[field.name] = field.value ?? null;
  return {
    path: view.path,
    types: view.types,
    fields,
    actions: view.actions,
    problems: view.problems,
  };
}

export function objectText(view: ObjectView): string {
  const lines = [view.path, `Types: ${view.types.join(", ") || "(none)"}`];
  if (view.types.length === 0) {
    lines.push(
      "The note's tags match no type, so it has no fields. Give it one with shelftype:apply:<type>.",
    );
    return lines.join("\n");
  }
  lines.push("", "Fields:");
  for (const field of view.fields) {
    const value = isEmpty(field.value) ? "(empty)" : valueText(field.value);
    lines.push(`  ${field.name}\t${value}`);
  }
  if (view.actions.length > 0) {
    lines.push("", "Actions (run with shelftype:action id=<id>):");
    for (const action of view.actions) {
      const note = action.applies ? "" : "\t(would change nothing)";
      lines.push(`  ${action.id}\t${action.label}${note}`);
    }
  }
  if (view.problems.length > 0) {
    lines.push("", "Problems with links:");
    for (const p of view.problems) {
      lines.push(`  ${p.field}\t${p.problem} ${p.fix}`);
    }
  }
  return lines.join("\n");
}

/** A header row, then one tab-separated row per note. */
export function listText(rows: ObjectRow[], fields: string[]): string {
  return [
    ["path", ...fields].join("\t"),
    ...rows.map(row =>
      [row.path, ...fields.map(name => valueText(row.values[name]))].join("\t"),
    ),
  ].join("\n");
}

/** One object per note, with the listed fields; a missing value is null. */
export function listJson(rows: ObjectRow[], fields: string[]): unknown {
  return rows.map(row => {
    const values: Record<string, unknown> = {};
    for (const name of fields) values[name] = row.values[name] ?? null;
    return { path: row.path, values };
  });
}
