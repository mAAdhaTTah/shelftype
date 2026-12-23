/**
 * Field values: turning what a person or agent supplies into what goes in
 * frontmatter. Pure.
 *
 * The CLI passes every flag as a string, so each field type has a string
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
import type { FieldDef, TypeDef } from "./schema";

export class ValueError extends Error {}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/;

export function toLink(name: string): string {
  const inner = name
    .trim()
    .replace(/^\[\[/, "")
    .replace(/\]\]$/, "")
    .replace(/\.md$/, "");
  return `[[${inner}]]`;
}

export function linkTarget(link: string): string {
  const inner = link.trim().replace(/^\[\[/, "").replace(/\]\]$/, "");
  return (inner.split("|")[0] ?? "").split("#")[0] ?? "";
}

export function isEmpty(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

/** Check and tidy a value that already has its JSON shape. */
export function normalizeValue(field: FieldDef, value: unknown): unknown {
  const fail = (expected: string): never => {
    throw new ValueError(
      `${field.name}: expected ${expected}, got ${JSON.stringify(value)}`,
    );
  };
  if (value === undefined || value === null) return undefined;
  switch (field.type) {
    case "text":
    case "textarea":
      if (typeof value === "string") return value;
      if (typeof value === "number" || typeof value === "boolean") {
        return String(value);
      }
      return fail("text");
    case "number": {
      if (typeof value === "string" && value.trim() === "") return undefined;
      const n = typeof value === "number" ? value : Number(value);
      return Number.isFinite(n) ? n : fail("a number");
    }
    case "boolean":
      if (typeof value === "boolean") return value;
      if (value === "true") return true;
      if (value === "false") return false;
      return fail("true or false");
    case "date":
      if (value === "") return undefined;
      return typeof value === "string" && DATE_RE.test(value.trim())
        ? value.trim()
        : fail("a date as YYYY-MM-DD");
    case "datetime":
      if (value === "") return undefined;
      return typeof value === "string" && DATETIME_RE.test(value.trim())
        ? value.trim().replace("T", " ")
        : fail("a date and time as YYYY-MM-DD HH:mm");
    case "select": {
      if (value === "") return undefined;
      if (typeof value !== "string") return fail("an option");
      const text = value.trim();
      const option = field.options?.find(
        o => o.value === text || o.label.toLowerCase() === text.toLowerCase(),
      );
      return option
        ? option.value
        : fail(`one of ${field.options?.map(o => o.value).join(", ")}`);
    }
    case "link":
      if (value === "") return undefined;
      return typeof value === "string"
        ? toLink(value)
        : fail("a note's name, such as Ada Lovelace");
    case "list": {
      const item = field.of;
      if (!Array.isArray(value) || !item) {
        return fail(`a list, written as ${valueHint(field)}`);
      }
      return value
        .map(v => normalizeValue({ ...item, name: field.name }, v))
        .filter(v => !isEmpty(v));
    }
    case "object": {
      if (typeof value !== "object" || Array.isArray(value)) {
        return fail(`an object, written as ${valueHint(field)}`);
      }
      const input = value as Record<string, unknown>;
      const known = field.fields ?? [];
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(input)) {
        const sub = known.find(f => f.name === key);
        if (!sub) {
          throw new ValueError(
            `${field.name}: "${key}" is not one of its keys. Remove it, or use one of: ${known.map(f => f.name).join(", ")}`,
          );
        }
        const v = normalizeValue(
          { ...sub, name: `${field.name}.${key}` },
          input[key],
        );
        if (v !== undefined) out[key] = v;
      }
      return out;
    }
    case "tags":
      return undefined;
  }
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
  if (field.type === "list" && Array.isArray(value) && field.of) {
    const item = { ...field.of, name: field.name };
    return value.map(v => normalizeKeeping(item, v)).filter(v => !isEmpty(v));
  }
  if (
    field.type === "object" &&
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  ) {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      const sub = field.fields?.find(f => f.name === key);
      const kept = sub ? normalizeKeeping(sub, v) : v;
      if (kept !== undefined) out[key] = kept;
    }
    return out;
  }
  return value;
}

/** Turn a CLI string into a field value. */
export function parseValue(field: FieldDef, raw: string): unknown {
  const text = raw.trim();
  if (field.type === "list") {
    let items: unknown;
    if (text.startsWith("[") && !text.startsWith("[[")) {
      try {
        items = JSON.parse(text);
      } catch (error) {
        throw new ValueError(
          `${field.name}: the value starts with [ but is not a valid JSON array (${(error as Error).message}). Write it as ${valueHint(field)}`,
        );
      }
    } else if (field.of?.type === "object") {
      throw new ValueError(
        `${field.name}: expected a JSON array of objects, such as ${valueHint(field)}`,
      );
    } else {
      items = text === "" ? [] : text.split(",").map(s => s.trim());
    }
    return normalizeValue(field, items);
  }
  if (field.type === "object") {
    try {
      return normalizeValue(field, JSON.parse(text));
    } catch (error) {
      if (error instanceof ValueError) throw error;
      throw new ValueError(
        `${field.name}: expected a JSON object, such as ${valueHint(field)}`,
      );
    }
  }
  if (field.type === "text" || field.type === "textarea") return raw;
  return normalizeValue(field, text);
}

/** A short, concrete description of how to write this field's value. */
export function valueHint(field: FieldDef): string {
  switch (field.type) {
    case "text":
    case "textarea":
      return "text";
    case "number":
      return "number";
    case "boolean":
      return "true|false";
    case "date":
      return "YYYY-MM-DD";
    case "datetime":
      return "YYYY-MM-DD HH:mm";
    case "select":
      return (field.options ?? []).map(o => o.value).join("|");
    case "link":
      return field.to ? `${field.to} name` : "note name";
    case "list": {
      const item = field.of;
      if (item?.type === "object") return `[${valueHint(item)},...]`;
      return `${item ? valueHint(item) : "text"},... or JSON array`;
    }
    case "object":
      return `{${(field.fields ?? [])
        .map(f => `"${f.name}":"${valueHint(f)}"`)
        .join(",")}}`;
    case "tags":
      return "";
  }
}

/**
 * Lay out a new object's frontmatter: keys in field order, the tags where a
 * `tags` field sits (first if there is none), and empty values left out.
 */
export function buildFrontmatter(
  type: TypeDef,
  values: Record<string, unknown>,
): Record<string, unknown> {
  const tags = [...new Set([...type.tags, type.tag])];
  const out: Record<string, unknown> = {};
  if (!type.fields.some(f => f.type === "tags")) out.tags = tags;
  for (const field of type.fields) {
    if (field.type === "tags") {
      out.tags = tags;
    } else if (!isEmpty(values[field.name])) {
      out[field.name] = values[field.name];
    }
  }
  return out;
}

/** A frontmatter `tags` value with the given tags added, without `#`. */
export function withTags(raw: unknown, add: string[]): string[] {
  const tags = (
    Array.isArray(raw)
      ? raw
      : typeof raw === "string"
        ? raw.split(/[\s,]+/)
        : []
  )
    .map(t => String(t as string).replace(/^#/, ""))
    .filter(t => t !== "");
  for (const tag of add) if (!tags.includes(tag)) tags.push(tag);
  return tags;
}

/**
 * Keys in the type's field order, tags where its `tags` field sits (first
 * if there is none), when every key belongs to the type. A note with keys of
 * its own keeps its order, with new keys after.
 */
export function inTypeOrder(
  type: TypeDef,
  frontmatter: Record<string, unknown>,
): Record<string, unknown> {
  const names = new Set(["tags", ...type.fields.map(f => f.name)]);
  if (!Object.keys(frontmatter).every(key => names.has(key))) {
    return frontmatter;
  }
  const out: Record<string, unknown> = {};
  if (!type.fields.some(f => f.type === "tags")) out.tags = frontmatter.tags;
  for (const field of type.fields) {
    const key = field.type === "tags" ? "tags" : field.name;
    if (key in frontmatter) out[key] = frontmatter[key];
  }
  return out;
}
