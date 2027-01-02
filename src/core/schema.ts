/**
 * The type-definition format.
 *
 * A type is a folder of markdown files, named after the type:
 *
 *     person/type.md       frontmatter is the schema (plain data); the body
 *                          is free-form documentation
 *     person/template.md   the body every new object starts from
 *     person/header.md     content shown above every object's own content
 *     person/footer.md     content shown below it
 *
 * Only `type.md` is required.
 *
 * This module is pure: it turns the text of those files into a validated
 * `TypeDef` and a list of problems, and knows nothing of Obsidian.
 */

import { momentPlaceholders } from "./template";

export const FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "boolean",
  "date",
  "datetime",
  "select",
  "link",
  "list",
  "object",
  "tags",
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const PERIODICITIES = [
  "daily",
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
] as const;
export type Periodicity = (typeof PERIODICITIES)[number];

/** How a link field on a periodic type relates to the note's own period. */
export const RELATIONS = [
  "previous",
  "next",
  "week",
  "month",
  "quarter",
  "year",
] as const;
export type Relation = (typeof RELATIONS)[number];

export const ACTION_KINDS = [
  "remove-tag",
  "add-tag",
  "set",
  "command",
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export interface SelectOption {
  value: string;
  label: string;
}

export type LinkQuery =
  | { base: string; view: string }
  | {
      filters?: unknown;
      sort?: { property: string; direction: "ASC" | "DESC" }[];
      formulas?: Record<string, string>;
    };

export interface FieldDef {
  name: string;
  type: FieldType;
  label: string;
  description?: string;
  required: boolean;
  /** Initial value. Strings may hold placeholders such as `{{date}}`. */
  default?: unknown;
  min?: number;
  max?: number;
  step?: number;
  /** `select`: the allowed values. */
  options?: SelectOption[];
  /** `link`: the type the link points at. */
  to?: string;
  /** null disables suggestions when a query was supplied but invalid. */
  query?: LinkQuery | null;
  /** File extensions to suggest. An invalid filter leaves no candidates. */
  extensions?: string[];
  /** `link` on a periodic type: computed from the note's period. */
  relation?: Relation;
  /** `list`: what each item is. */
  of?: FieldDef;
  /** `object`: the keys of the object. */
  fields?: FieldDef[];
}

export interface ActionDef {
  id: string;
  label: string;
  do: ActionKind;
  /** `remove-tag` and `add-tag`. */
  tag?: string;
  /** `set`. */
  field?: string;
  value?: unknown;
  /** `command`: an Obsidian command ID. */
  command?: string;
  /** Button style: `primary` or `default`. */
  style: "primary" | "default";
}

/**
 * What happens when an edit changes the fields a note's name is made from.
 * `ask`: the fields panel offers to rename the note. `auto`: it is renamed
 * as the edit is made. `never`: neither, though the rename command still
 * works.
 */
export const RENAME_MODES = ["ask", "auto", "never"] as const;
export type RenameMode = (typeof RENAME_MODES)[number];

export interface TypeDef {
  /** Identifier, used in command IDs and on the CLI. */
  name: string;
  label: string;
  plural: string;
  description?: string;
  icon?: string;
  /** The tag that makes a note an object of this type. */
  tag: string;
  /** Extra tags given to new objects. */
  tags: string[];
  /** Where new objects go, and where empty notes get this type applied. */
  folder: string;
  /**
   * Filename pattern for new objects, with `{{field}}` placeholders. A type
   * with neither a filename nor a period is a mixin: it cannot be created on
   * its own, only added to a note that already has a primary type.
   */
  filename: string;
  /** Set on types whose notes are named by Periodic Notes. */
  periodic?: Periodicity;
  /** What happens when a field the filename uses changes: see `RenameMode`. */
  rename: RenameMode;
  fields: FieldDef[];
  /** Names of the fields the creation form asks for. */
  form: string[];
  actions: ActionDef[];
  /** The body of a new object. */
  template: string;
  /** Content shown above an object's own content. */
  header: string;
  /** Content shown below it. */
  footer: string;
}

/** The files that sit beside `type.md`, by what they are for. */
export const PART_NAMES = ["template", "header", "footer"] as const;
export type PartName = (typeof PART_NAMES)[number];
export type TypeParts = Partial<Record<PartName, string>>;

/** Something wrong in a type definition: where, what, and how to fix it. */
export interface Problem {
  /** The place in the definition, as a path of keys. Empty for the file. */
  at: string;
  /** The line in the file, counting from 1, when it could be found. */
  line?: number;
  /** What is wrong, and what Shelftype does about it. */
  problem: string;
  /** What to change. */
  fix: string;
}

/** A type named by a link field, to be checked once every type is read. */
export interface TypeReference {
  hasQuery?: boolean;
  type: string;
  at: string;
  line?: number;
}

export interface ParsedTypeDef {
  type: TypeDef | null;
  problems: Problem[];
  /** The types this definition's link fields point at. */
  references: TypeReference[];
}

type Raw = Record<string, unknown>;

const isRecord = (v: unknown): v is Raw =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() !== ""
    ? v.trim()
    : typeof v === "number"
      ? String(v)
      : undefined;

const NAME_RE = /^[a-z0-9][a-z0-9_-]*$/i;
/** What a type's name may be: it becomes part of command IDs. */
export const TYPE_NAME_RE = NAME_RE;
/** What a field's name may be: the same rule as a type's. */
export const FIELD_NAME_RE = NAME_RE;

export function humanize(name: string): string {
  const words = name.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** Split a markdown file into its frontmatter text and its body. */
export function splitFrontmatter(text: string): {
  frontmatter: string | null;
  body: string;
} {
  const match = FRONTMATTER_RE.exec(text);
  return {
    frontmatter: match ? (match[1] ?? "") : null,
    body: match ? text.slice(match[0].length) : text,
  };
}

/** Tidy a part file: no blank lines at the start, no whitespace at the end. */
const trimPart = (text: string): string =>
  text.replace(/^(?:[ \t]*\r?\n)+/, "").replace(/\s+$/, "");

const TYPE_KEYS = [
  "name",
  "label",
  "plural",
  "description",
  "icon",
  "tag",
  "tags",
  "folder",
  "filename",
  "periodic",
  "rename",
  "fields",
  "form",
  "actions",
];
/** Keys Obsidian itself gives meaning to, which a definition may carry. */
const OBSIDIAN_KEYS = ["aliases", "cssclasses"];
const FIELD_KEYS = [
  "name",
  "type",
  "label",
  "description",
  "required",
  "default",
  "min",
  "max",
  "step",
  "options",
  "to",
  "query",
  "extensions",
  "relation",
  "of",
  "fields",
];
const ACTION_KEYS = [
  "id",
  "label",
  "do",
  "style",
  "tag",
  "field",
  "value",
  "command",
];
/** Placeholders that are not fields: see `template.ts`. */
const BUILT_IN_PLACEHOLDERS = ["title", "type", "date", "time"];

const list = (items: readonly string[]) => items.join(", ");

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        (row[j] ?? 0) + 1,
        (next[j - 1] ?? 0) + 1,
        (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

/** The known word a mistyped one was probably meant to be. */
export function nearest(
  word: string,
  known: readonly string[],
): string | undefined {
  const scored = known
    .map(k => ({ k, d: distance(word.toLowerCase(), k.toLowerCase()) }))
    .sort((a, b) => a.d - b.d)[0];
  return scored &&
    scored.d <=
      (word.length <= 4 ? 1 : Math.max(2, Math.floor(word.length / 3)))
    ? scored.k
    : undefined;
}

const oneOf = (wrong: string, known: readonly string[]): string => {
  const guess = nearest(wrong, known);
  return guess
    ? `Did you mean "${guess}"? The choices are: ${list(known)}.`
    : `Use one of: ${list(known)}.`;
};

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A stretch of the file, by line number from 1. */
interface Span {
  line?: number;
  end?: number;
}

/**
 * Finds the line a part of the definition is on. YAML parsers do not say, so
 * this reads the text the way a person would scan it. It is a best effort:
 * when it cannot tell, the problem is reported without a line.
 */
class Lines {
  private lines: string[];

  constructor(text: string) {
    this.lines = text.split(/\r?\n/);
  }

  private find(re: RegExp, span: Span): number | undefined {
    if (span.line === undefined) return undefined;
    const end = Math.min(span.end ?? this.lines.length, this.lines.length);
    for (let i = span.line; i <= end; i++) {
      if (re.test(this.lines[i - 1] ?? "")) return i;
    }
    return undefined;
  }

  private indent(line: number): number {
    const text = this.lines[line - 1] ?? "";
    return text.length - text.trimStart().length;
  }

  /** The whole frontmatter block. */
  frontmatter(): Span {
    const end = this.lines.findIndex((l, i) => i > 0 && l.trim() === "---");
    return { line: 1, end: end === -1 ? this.lines.length : end };
  }

  /** The lines a block starting at `line` runs to. */
  private block(line: number, topLevel: boolean): Span {
    const base = this.indent(line);
    for (let i = line + 1; i <= this.lines.length; i++) {
      const text = this.lines[i - 1] ?? "";
      if (text.trim() === "" || text.trimStart().startsWith("#")) continue;
      const closes = topLevel ? /^[^\s-]/.test(text) : this.indent(i) <= base;
      if (text.trim() === "---" || closes) return { line, end: i - 1 };
    }
    return { line, end: this.lines.length };
  }

  /** A `key:` inside a span, and the block under it. */
  key(span: Span, key: string, topLevel = false): Span {
    const re = new RegExp(
      `^${topLevel ? "" : "\\s*(?:-\\s+)?"}["']?${escapeRe(key)}["']?\\s*:`,
    );
    const line = this.find(re, span);
    return line === undefined
      ? { ...span, end: span.line }
      : this.block(line, topLevel);
  }

  /** The list item that names `name`: `- name: x`, `- id: x` or `- x`. */
  item(span: Span, name: string): Span {
    const n = `["']?${escapeRe(name)}["']?`;
    const re = new RegExp(
      `^\\s*-\\s+(?:(?:name|id)\\s*:\\s*)?${n}\\s*(?:#.*)?$|^\\s*-\\s*\\{.*\\b(?:name|id)\\s*:\\s*${n}\\s*[,}]`,
    );
    const from = span.line === undefined ? undefined : span.line + 1;
    const line = this.find(re, { line: from, end: span.end });
    return line === undefined
      ? { ...span, end: span.line }
      : this.block(line, false);
  }
}

/** Where the parser is: the path of keys so far, and the lines they span. */
interface Ctx {
  at: string;
  span: Span;
  lines: Lines;
  problems: Problem[];
  references: TypeReference[];
}

const report = (ctx: Ctx, problem: string, fix: string, key?: string): void => {
  const line = (key === undefined ? ctx.span : ctx.lines.key(ctx.span, key))
    .line;
  ctx.problems.push({
    at:
      key === undefined || ctx.at.endsWith(key)
        ? ctx.at
        : `${ctx.at} › ${key}`.replace(/^ › /, ""),
    ...(line === undefined ? {} : { line }),
    problem,
    fix,
  });
};

function unknownKeys(
  ctx: Ctx,
  raw: Raw,
  known: readonly string[],
  what: string,
  extra: readonly string[] = [],
): void {
  for (const key of Object.keys(raw)) {
    if (known.includes(key) || extra.includes(key)) continue;
    const guess = nearest(key, known);
    report(
      ctx,
      `"${key}" is not a setting of ${what}, so it is ignored.`,
      guess
        ? `Rename it to "${guess}" if that is what was meant. ${what.charAt(0).toUpperCase() + what.slice(1)} can have: ${list(known)}.`
        : `Remove it, or check its spelling. ${what.charAt(0).toUpperCase() + what.slice(1)} can have: ${list(known)}.`,
      key,
    );
  }
}

function parseOptions(raw: unknown, ctx: Ctx): SelectOption[] {
  const out: SelectOption[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (isRecord(item)) {
        const value = str(item.value);
        if (value === undefined) {
          report(
            ctx,
            "An option has no value, so it is left out.",
            'Give each option a value: "- value: zoom" with an optional "label: Zoom", or write the option as plain text ("- zoom").',
            "options",
          );
          continue;
        }
        out.push({ value, label: str(item.label) ?? humanize(value) });
      } else {
        const value = str(item);
        if (value !== undefined) out.push({ value, label: humanize(value) });
      }
    }
  } else if (isRecord(raw)) {
    // A mapping of value to label.
    for (const [value, label] of Object.entries(raw)) {
      out.push({ value, label: str(label) ?? humanize(value) });
    }
  }
  if (out.length === 0) {
    report(
      ctx,
      "A select field has no options, so it can never be given a value.",
      'Add "options:" to the field, as a list of values ("- zoom") or as value: label pairs ("zoom: Zoom").',
      raw === undefined ? undefined : "options",
    );
  }
  return out;
}

function nonBlank(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validFilter(value: unknown): boolean {
  if (nonBlank(value)) return true;
  if (!isRecord(value) || Object.keys(value).length !== 1) return false;
  const children = value.and ?? value.or ?? value.not;
  return (
    Array.isArray(children) &&
    children.length > 0 &&
    children.every(validFilter)
  );
}

function validLinkQuery(raw: unknown): raw is LinkQuery {
  if (!isRecord(raw)) return false;
  const keys = Object.keys(raw);
  if ("base" in raw || "view" in raw) {
    return (
      keys.length === 2 &&
      nonBlank(raw.base) &&
      raw.base.endsWith(".base") &&
      nonBlank(raw.view)
    );
  }
  return (
    keys.every(key => ["filters", "sort", "formulas"].includes(key)) &&
    ("filters" in raw || "sort" in raw) &&
    (raw.filters === undefined || validFilter(raw.filters)) &&
    (raw.formulas === undefined ||
      (isRecord(raw.formulas) &&
        Object.values(raw.formulas).every(nonBlank))) &&
    (raw.sort === undefined ||
      (Array.isArray(raw.sort) &&
        raw.sort.length > 0 &&
        raw.sort.every(
          item =>
            isRecord(item) &&
            Object.keys(item).length === 2 &&
            nonBlank(item.property) &&
            (item.direction === "ASC" || item.direction === "DESC"),
        )))
  );
}

function parseField(
  raw: unknown,
  parent: Ctx,
  nameless = false,
): FieldDef | null {
  // Shorthands: a bare string is a list item's type (`of: text`), or
  // elsewhere the name of a text field.
  if (typeof raw === "string") raw = nameless ? { type: raw } : { name: raw };
  if (!isRecord(raw)) {
    report(
      parent,
      `A field is written as ${JSON.stringify(raw)}, which is neither a name nor a set of keys, so it is left out.`,
      'Write a field as its name ("- title") or as keys ("- name: title" with "type:", "required:" and so on under it).',
    );
    return null;
  }
  const name = nameless ? "item" : str(raw.name);
  if (name === undefined) {
    report(
      parent,
      `A field has no name (its keys are: ${list(Object.keys(raw)) || "none"}), so it is left out.`,
      'Add "name:" to it. The name is the frontmatter key the field is stored under.',
    );
    return null;
  }
  const ctx: Ctx = nameless
    ? parent
    : {
        ...parent,
        at: `${parent.at} › ${name}`,
        span: parent.lines.item(parent.span, name),
      };
  unknownKeys(ctx, raw, FIELD_KEYS, "a field");
  const type = (str(raw.type) ?? "text") as FieldType;
  if (!FIELD_TYPES.includes(type)) {
    report(
      ctx,
      `"${type}" is not a field type, so the field is left out.`,
      oneOf(type, FIELD_TYPES),
      nameless ? undefined : "type",
    );
    return null;
  }
  if (raw.required !== undefined && typeof raw.required !== "boolean") {
    report(
      ctx,
      `"required" is ${JSON.stringify(raw.required)}, which is not true or false, so the field is treated as optional.`,
      'Write "required: true" or "required: false", without quotes.',
      "required",
    );
  }
  const field: FieldDef = {
    name,
    type,
    label: str(raw.label) ?? humanize(name),
    required: raw.required === true,
  };
  const description = str(raw.description);
  if (description !== undefined) field.description = description;
  if (raw.default !== undefined && raw.default !== null) {
    field.default = raw.default;
  }
  for (const key of ["min", "max", "step"] as const) {
    const value = raw[key];
    if (value === undefined) continue;
    if (type !== "number") {
      report(
        ctx,
        `Only number fields support "${key}".`,
        `Remove "${key}" or use "type: number".`,
        key,
      );
    } else if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      (key === "step" && value <= 0)
    ) {
      report(
        ctx,
        `Invalid "${key}" is ignored.`,
        `Use ${key === "step" ? "a positive" : "a"} finite number without quotes.`,
        key,
      );
    } else {
      field[key] = value;
    }
  }
  if (
    field.min !== undefined &&
    field.max !== undefined &&
    field.min > field.max
  ) {
    report(
      ctx,
      '"min" exceeds "max", so both bounds are ignored.',
      'Set "min" to a number at or below "max".',
      "max",
    );
    delete field.min;
    delete field.max;
  }
  if (type === "select") field.options = parseOptions(raw.options, ctx);
  if (raw.extensions !== undefined) {
    const extensions = raw.extensions;
    if (type !== "link") {
      report(
        ctx,
        'Only link fields support "extensions".',
        'For a list, put "extensions" under "of" alongside "type: link".',
        "extensions",
      );
    } else if (
      raw.to !== undefined ||
      raw.query !== undefined ||
      raw.relation !== undefined
    ) {
      field.extensions = [];
      report(
        ctx,
        "Conflicting link settings. Suggestions are disabled.",
        'Use "extensions" without "to", "query" or "relation".',
        "extensions",
      );
    } else if (
      Array.isArray(extensions) &&
      extensions.length &&
      extensions.every(
        (ext): ext is string =>
          typeof ext === "string" && /^\.?[a-z0-9]+$/i.test(ext),
      )
    ) {
      field.extensions = extensions.map(ext =>
        ext.replace(/^\./, "").toLowerCase(),
      );
    } else {
      field.extensions = [];
      report(
        ctx,
        "Invalid file extensions. Suggestions are disabled.",
        'Use a nonempty list such as "extensions: [png, jpg, webp]".',
        "extensions",
      );
    }
  }
  if (raw.query !== undefined) {
    if (type !== "link") {
      report(
        ctx,
        'Only link fields support "query".',
        'For a list, put "query" under "of" alongside "type: link".',
        "query",
      );
    } else if (validLinkQuery(raw.query)) {
      field.query = raw.query;
    } else {
      field.query = null;
      report(
        ctx,
        "Invalid link query. Suggestions are disabled.",
        'Use Bases "filters" or "sort", or specify both "base" and "view".',
        "query",
      );
    }
  }
  if (type === "link") {
    const to = str(raw.to);
    if (to !== undefined) {
      field.to = to;
      const line = ctx.lines.key(ctx.span, "to").line;
      ctx.references.push({
        type: to,
        ...(raw.query !== undefined ? { hasQuery: true } : {}),
        at: `${ctx.at} › to`,
        ...(line === undefined ? {} : { line }),
      });
    }
    const relation = str(raw.relation);
    if (relation !== undefined) {
      if (RELATIONS.includes(relation as Relation)) {
        field.relation = relation as Relation;
      } else {
        report(
          ctx,
          `"${relation}" is not a relation, so the link is not filled in automatically.`,
          oneOf(relation, RELATIONS),
          "relation",
        );
      }
    }
  }
  if (type === "list") {
    const items: Ctx = {
      ...ctx,
      at: `${ctx.at} › of`,
      span: ctx.lines.key(ctx.span, "of"),
    };
    field.of = parseField(raw.of ?? "text", items, true) ?? {
      name: "item",
      type: "text",
      label: "Item",
      required: false,
    };
    if (field.of.type === "list" || field.of.type === "tags") {
      report(
        items,
        `A list of ${field.of.type} is not supported, so the field is left out.`,
        `Set "of:" to one of: ${list(FIELD_TYPES.filter(t => t !== "list" && t !== "tags"))}. For rows with several values, use "of:" with "type: object" and its own "fields:".`,
      );
      return null;
    }
  }
  if (type === "object") {
    field.fields = parseFields(raw.fields, ctx);
    if (field.fields.length === 0) {
      report(
        ctx,
        "An object field has no fields of its own, so there is nothing to fill in.",
        'Add "fields:" under it, listing the object\'s keys the same way a type lists its fields.',
        raw.fields === undefined ? undefined : "fields",
      );
    }
  }
  return field;
}

function parseFields(raw: unknown, parent: Ctx): FieldDef[] {
  if (raw === undefined || raw === null) return [];
  const ctx: Ctx = {
    ...parent,
    at: parent.at === "" ? "fields" : `${parent.at} › fields`,
    span: parent.lines.key(parent.span, "fields", parent.at === ""),
  };
  if (!Array.isArray(raw)) {
    report(
      ctx,
      `"fields" is ${isRecord(raw) ? "a set of keys" : JSON.stringify(raw)}, not a list, so none of the fields are read.`,
      'Write each field on its own line starting with "- ", for example "- title" or "- name: title".',
    );
    return [];
  }
  const out: FieldDef[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const field = parseField(item, ctx);
    if (!field) continue;
    if (seen.has(field.name)) {
      report(
        ctx,
        `The field "${field.name}" is defined twice. The first definition is used and the later one is left out.`,
        "Remove one of the two, or rename it: a field's name is its frontmatter key, so it must be unique.",
      );
      continue;
    }
    seen.add(field.name);
    out.push(field);
  }
  return out;
}

function parseActions(raw: unknown, parent: Ctx): ActionDef[] {
  if (raw === undefined || raw === null) return [];
  const ctx: Ctx = {
    ...parent,
    at: "actions",
    span: parent.lines.key(parent.span, "actions", true),
  };
  if (!Array.isArray(raw)) {
    report(
      ctx,
      `"actions" is ${isRecord(raw) ? "a set of keys" : JSON.stringify(raw)}, not a list, so none of the actions are read.`,
      'Write each action as a list item: "- id: remove-from-inbox" with "do:" and its other keys under it.',
    );
    return [];
  }
  const out: ActionDef[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item)) {
      report(
        ctx,
        `An action is written as ${JSON.stringify(item)}, not as a set of keys, so it is left out.`,
        'Write it as "- id: <id>" with "do: <kind>" under it. The kinds are: ' +
          `${list(ACTION_KINDS)}.`,
      );
      continue;
    }
    const id = str(item.id);
    if (id === undefined || !NAME_RE.test(id)) {
      report(
        ctx,
        id === undefined
          ? `An action has no id (its keys are: ${list(Object.keys(item)) || "none"}), so it is left out.`
          : `The action id "${id}" has characters other than letters, digits, - and _, so the action is left out.`,
        'Give it an id such as "remove-from-inbox". The button\'s text comes from "label:".',
      );
      continue;
    }
    const action_: Ctx = {
      ...ctx,
      at: `actions › ${id}`,
      span: ctx.lines.item(ctx.span, id),
    };
    unknownKeys(action_, item, ACTION_KEYS, "an action");
    if (seen.has(id)) {
      report(
        action_,
        `The action "${id}" is defined twice. The first definition is used and the later one is left out.`,
        "Remove one of the two, or give it a different id.",
      );
      continue;
    }
    const kind = str(item.do) as ActionKind | undefined;
    if (kind === undefined || !ACTION_KINDS.includes(kind)) {
      report(
        action_,
        kind === undefined
          ? 'The action has no "do", so it has nothing to run and is left out.'
          : `"${kind}" is not something an action can do, so the action is left out.`,
        kind === undefined
          ? `Add "do:" with one of: ${list(ACTION_KINDS)}.`
          : oneOf(kind, ACTION_KINDS),
        kind === undefined ? undefined : "do",
      );
      continue;
    }
    const action: ActionDef = {
      id,
      label: str(item.label) ?? humanize(id),
      do: kind,
      style: item.style === "default" ? "default" : "primary",
    };
    const tag = str(item.tag)?.replace(/^#/, "");
    const field = str(item.field);
    const command = str(item.command);
    if (tag !== undefined) action.tag = tag;
    if (field !== undefined) action.field = field;
    if (command !== undefined) action.command = command;
    if (item.value !== undefined) action.value = item.value;
    const needs: [boolean, string, string][] = [
      [
        (kind === "remove-tag" || kind === "add-tag") && !action.tag,
        "tag",
        `Add "tag:" with the tag to ${kind === "add-tag" ? "add" : "remove"}, for example "tag: inbox".`,
      ],
      [
        kind === "set" && !action.field,
        "field",
        'Add "field:" with the name of the field to set, and "value:" with what to set it to.',
      ],
      [
        kind === "command" && !action.command,
        "command",
        'Add "command:" with the ID of the Obsidian command to run, for example "command: daily-notes".',
      ],
    ];
    const missing = needs.find(([is]) => is);
    if (missing) {
      report(
        action_,
        `A "${kind}" action needs "${missing[1]}", which is missing, so the action is left out.`,
        missing[2],
      );
      continue;
    }
    seen.add(id);
    out.push(action);
  }
  return out;
}

const stringList = (raw: unknown): string[] =>
  (Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw])
    .map(str)
    .filter((v): v is string => v !== undefined);

/**
 * Parse a type definition.
 *
 * @param text the whole of `type.md`
 * @param folderName the type folder's name, the default type name
 * @param parseYaml a YAML parser (Obsidian's in the app)
 * @param parts the text of the files beside `type.md`
 * @param checks lookups that need the app; a check left out is skipped
 * @param checks.isIcon whether a name is an icon Obsidian can draw
 */
export function parseTypeDefinition(
  text: string,
  folderName: string,
  parseYaml: (yaml: string) => unknown,
  parts: TypeParts = {},
  checks: { isIcon?: (name: string) => boolean } = {},
): ParsedTypeDef {
  const problems: Problem[] = [];
  const lines = new Lines(text);
  const NOT_LOADED = "The type is not loaded.";
  const { frontmatter } = splitFrontmatter(text);
  if (frontmatter === null) {
    return {
      type: null,
      references: [],
      problems: [
        {
          at: "",
          line: 1,
          problem: `The file has no frontmatter block, and that is where a type is defined. ${NOT_LOADED}`,
          fix: 'Start the file with a line of "---", then the type\'s settings (folder, filename, fields), then another line of "---". An empty block ("---" twice) is enough for a type with no fields.',
        },
      ],
    };
  }
  let raw: unknown;
  try {
    raw = parseYaml(frontmatter) ?? {};
  } catch (error) {
    // YAML parsers report a line within the block; the file has one more
    // above it, the opening "---".
    const thrown = error as {
      mark?: { line?: number };
      linePos?: { line?: number }[];
    };
    const inBlock =
      typeof thrown.mark?.line === "number"
        ? thrown.mark.line + 1
        : thrown.linePos?.[0]?.line;
    // The parser's own line number counts from the block, so it is dropped
    // in favour of the file's.
    const message = ((error as Error).message.split("\n")[0] ?? "")
      .replace(/\s*(?:at|on|in)? ?\(?line \d+,? ?col(?:umn)? \d+\)?:?/i, "")
      .replace(/[.:\s]+$/, "");
    return {
      type: null,
      references: [],
      problems: [
        {
          at: "",
          ...(typeof inBlock === "number" ? { line: inBlock + 1 } : {}),
          problem: `The frontmatter is not valid YAML: ${message}. ${NOT_LOADED}`,
          fix: "Check the indentation around that line: keys under a list item line up with the first key after its dash, and spaces are used, never tabs. Text with a colon or a curly brace in it needs quotes.",
        },
      ],
    };
  }
  if (!isRecord(raw)) {
    return {
      type: null,
      references: [],
      problems: [
        {
          at: "",
          line: 2,
          problem: `The frontmatter is ${Array.isArray(raw) ? "a list" : "a single value"}, not a set of keys. ${NOT_LOADED}`,
          fix: 'Write the type\'s settings as "key: value" lines, such as "folder: objects/people".',
        },
      ],
    };
  }
  const references: TypeReference[] = [];
  const ctx: Ctx = {
    at: "",
    span: lines.frontmatter(),
    lines,
    problems,
    references,
  };

  const name = str(raw.name) ?? folderName;
  if (!NAME_RE.test(name)) {
    const fromFolder = str(raw.name) === undefined;
    return {
      type: null,
      references: [],
      problems: [
        {
          at: fromFolder ? "" : "name",
          ...(fromFolder
            ? {}
            : { line: lines.key(ctx.span, "name", true).line }),
          problem: `The type's name, "${name}", has characters other than letters, digits, - and _. The name is used in command IDs and CLI commands. ${NOT_LOADED}`,
          fix: fromFolder
            ? 'The name comes from the folder. Rename the folder, or add "name:" to the frontmatter with a name such as "book-note". Use "label:" for the name people see.'
            : 'Change "name:" to something such as "book-note". Use "label:" for the name people see.',
        },
      ],
    };
  }
  unknownKeys(ctx, raw, TYPE_KEYS, "a type", OBSIDIAN_KEYS);
  const label = str(raw.label) ?? humanize(name);
  const type: TypeDef = {
    name,
    label,
    plural: str(raw.plural) ?? `${label}s`,
    tag: (str(raw.tag) ?? name).replace(/^#/, ""),
    tags: stringList(raw.tags).map(t => t.replace(/^#/, "")),
    folder: (str(raw.folder) ?? "").replace(/^\/+|\/+$/g, ""),
    filename: str(raw.filename) ?? "",
    rename: "ask",
    fields: parseFields(raw.fields, ctx),
    form: [],
    actions: parseActions(raw.actions, ctx),
    template: "",
    header: trimPart(parts.header ?? ""),
    footer: trimPart(parts.footer ?? ""),
  };
  // A new object's frontmatter comes from the fields, so the template is
  // body only. A frontmatter block in it would end up as a second one.
  const template = splitFrontmatter(parts.template ?? "");
  if (template.frontmatter !== null) {
    problems.push({
      at: "template.md",
      line: 1,
      problem:
        "template.md starts with a frontmatter block, which is ignored: a new note's frontmatter is written from the type's fields.",
      fix: 'Delete the block from template.md, from the first "---" to the second. To give a new note a starting value, set "default:" on the field in type.md.',
    });
  }
  type.template = trimPart(template.body);
  const description = str(raw.description);
  if (description !== undefined) type.description = description;
  const icon = str(raw.icon);
  if (icon !== undefined) {
    if (checks.isIcon?.(icon) ?? true) {
      type.icon = icon;
    } else {
      report(
        ctx,
        `"${icon}" is not a Lucide icon name, so the type has no icon.`,
        "Use a Lucide icon name, such as `calendar`. The full list is at lucide.dev/icons.",
        "icon",
      );
    }
  }

  const periodic = str(raw.periodic);
  if (periodic !== undefined) {
    if (PERIODICITIES.includes(periodic as Periodicity)) {
      type.periodic = periodic as Periodicity;
    } else {
      report(
        ctx,
        `"${periodic}" is not a period, so the type is not treated as periodic.`,
        oneOf(periodic, PERIODICITIES),
        "periodic",
      );
    }
  }
  const rename = str(raw.rename);
  if (rename !== undefined) {
    if (RENAME_MODES.includes(rename as RenameMode)) {
      type.rename = rename as RenameMode;
    } else {
      report(
        ctx,
        `"${rename}" is not a way to rename notes, so "ask" is used.`,
        oneOf(rename, RENAME_MODES),
        "rename",
      );
    }
  }
  const fieldsSpan = lines.key(ctx.span, "fields", true);
  const fieldCtx = (fieldName: string): Ctx => ({
    ...ctx,
    at: `fields › ${fieldName}`,
    span: lines.item(fieldsSpan, fieldName),
  });
  for (const field of type.fields) {
    if (field.relation && !type.periodic) {
      report(
        fieldCtx(field.name),
        `The field has "relation: ${field.relation}", which only works on a periodic type, so the link is not filled in automatically.`,
        `Add "periodic:" to the type (one of: ${list(PERIODICITIES)}), or remove "relation" from the field.`,
        "relation",
      );
      delete field.relation;
    }
  }

  const placeholders = [
    ...type.filename.matchAll(/\{\{\s*([A-Za-z0-9_-]+)\s*(?::[^}]*)?\}\}/g),
  ].map(m => m[1] ?? "");
  const fieldNames = type.fields.map(f => f.name);
  for (const placeholder of placeholders) {
    if (
      fieldNames.includes(placeholder) ||
      BUILT_IN_PLACEHOLDERS.includes(placeholder)
    ) {
      continue;
    }
    report(
      ctx,
      `The filename uses {{${placeholder}}}, which is not one of the type's fields, so it would appear in a note's name as written.`,
      `${nearest(placeholder, fieldNames) ? `Did you mean {{${nearest(placeholder, fieldNames)}}}? ` : ""}A filename can use the type's fields (${list(fieldNames) || "none are defined"}) and {{date}}, {{time}} and {{type}}.`,
      "filename",
    );
  }

  if (rename !== undefined && type.rename !== "never") {
    const moments = momentPlaceholders(type.filename, fieldNames);
    const why = type.periodic
      ? "Periodic Notes names the notes of a periodic type"
      : !isCreatable(type)
        ? "a mixin has no filename: a note is named by its primary type"
        : moments.length > 0
          ? `the filename uses ${moments.map(m => `{{${m}}}`).join(" and ")}, the moment a note was made, so its name cannot be worked out again from its fields`
          : undefined;
    if (why) {
      report(
        ctx,
        `"rename: ${type.rename}" has no effect: ${why}.`,
        type.periodic || !isCreatable(type)
          ? 'Remove "rename".'
          : `Remove "rename", or name notes by fields only: add a date field for {{date}} to read.`,
        "rename",
      );
    }
  }

  const editable = inputFields(type).map(f => f.name);
  if (raw.form === undefined || raw.form === null) {
    type.form = editable;
  } else {
    for (const fieldName of stringList(raw.form)) {
      if (editable.includes(fieldName)) {
        type.form.push(fieldName);
        continue;
      }
      const computed = type.fields.find(f => f.name === fieldName);
      const guess = nearest(fieldName, editable);
      report(
        ctx,
        computed
          ? `The form lists "${fieldName}", which Shelftype fills in by itself, so it is left out of the form.`
          : `The form lists "${fieldName}", which is not one of the type's fields, so it is left out of the form.`,
        computed
          ? `Remove "${fieldName}" from "form".`
          : `${guess ? `Did you mean "${guess}"? ` : ""}"form" can list: ${list(editable) || "nothing, as the type has no fields to fill in"}.`,
        "form",
      );
    }
  }
  return { type, problems, references };
}

/** Whether notes of this type can be created, as opposed to a mixin. */
export function isCreatable(type: TypeDef): boolean {
  return type.periodic !== undefined || type.filename !== "";
}

/**
 * Merge the fields of several types for one note. Types come in resolution
 * order (primary first); a name defined twice keeps its first definition.
 */
export function mergeFields(types: TypeDef[]): FieldDef[] {
  const out: FieldDef[] = [];
  const seen = new Set<string>();
  for (const type of types) {
    for (const field of type.fields) {
      if (field.type === "tags" || seen.has(field.name)) continue;
      seen.add(field.name);
      out.push(field);
    }
  }
  return out;
}

/** Merge actions the same way: by ID, first definition wins. */
export function mergeActions(types: TypeDef[]): ActionDef[] {
  const out: ActionDef[] = [];
  const seen = new Set<string>();
  for (const type of types) {
    for (const action of type.actions) {
      if (seen.has(action.id)) continue;
      seen.add(action.id);
      out.push(action);
    }
  }
  return out;
}

/**
 * Order the types a note carries. The primary type is the one whose folder
 * holds the note (the deepest such folder if several match); the rest follow
 * in the order of the note's tags. With no folder match, tag order decides.
 */
export function orderTypes(
  candidates: { type: TypeDef; folder: string }[],
  notePath: string,
  noteTags: string[],
): TypeDef[] {
  const tagIndex = (t: TypeDef) => {
    const i = noteTags.indexOf(t.tag);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  const depth = (folder: string) =>
    folder !== "" && notePath.startsWith(`${folder}/`)
      ? folder.split("/").length
      : 0;
  return candidates
    .filter(c => noteTags.includes(c.type.tag))
    .sort(
      (a, b) =>
        depth(b.folder) - depth(a.folder) ||
        tagIndex(a.type) - tagIndex(b.type),
    )
    .map(c => c.type);
}

/** Fields a person or agent supplies, as opposed to ones Shelftype computes. */
export function inputFields(type: Pick<TypeDef, "fields">): FieldDef[] {
  return type.fields.filter(f => f.type !== "tags" && !f.relation);
}

export function findField(type: TypeDef, name: string): FieldDef | undefined {
  return type.fields.find(f => f.name === name);
}
