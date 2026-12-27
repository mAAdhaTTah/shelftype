/**
 * Helpers for values in frontmatter that do not depend on a field's kind:
 * links, emptiness, tags and key order. Pure. What each kind of field does
 * with its values is in `fields.ts` and `kinds/`.
 */
import type { TypeDef } from "./schema";

export class ValueError extends Error {}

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
