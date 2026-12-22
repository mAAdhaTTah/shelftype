/**
 * Placeholder filling for body templates, filename patterns and field
 * defaults. Pure.
 *
 * A placeholder is `{{name}}` or `{{name:format}}`. Names are field names
 * plus the built-ins `title`, `type`, `date` and `time`. A placeholder that
 * names nothing known is left as written, so text meant for another tool
 * (Templater, the Google Calendar plugin) passes through untouched.
 */

/** The subset of a moment that this module needs. */
export interface DateLike {
  format(format: string): string;
}

export interface TemplateContext {
  /** Field values, by field name. */
  values: Record<string, unknown>;
  /** The note's basename. Absent while the filename is being worked out. */
  title?: string;
  /** The type's name. */
  type: string;
  /** The note's date: its period's start on a periodic type, else today. */
  date: DateLike;
  /** The moment of creation. */
  now: DateLike;
}

const PLACEHOLDER_RE = /\{\{\s*([A-Za-z0-9_-]+)\s*(?::([^}]*))?\}\}/g;

/** Render a field value as it should read in running text. */
export function valueToText(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (Array.isArray(value)) return value.map(valueToText).join(", ");
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

export function fillPlaceholders(text: string, ctx: TemplateContext): string {
  return text.replace(
    PLACEHOLDER_RE,
    (whole, name: string, format?: string) => {
      if (Object.prototype.hasOwnProperty.call(ctx.values, name)) {
        return valueToText(ctx.values[name]);
      }
      switch (name) {
        case "title":
          return ctx.title ?? whole;
        case "type":
          return ctx.type;
        case "date":
          return ctx.date.format(format?.trim() || "YYYY-MM-DD");
        case "time":
          return ctx.now.format(format?.trim() || "HH:mm");
        default:
          return whole;
      }
    },
  );
}

/** True when the text still holds a Templater tag. */
export function hasTemplaterTag(text: string): boolean {
  return /<%[\s\S]*?%>/.test(text);
}

/**
 * Fill a filename pattern. Placeholders with no value become empty rather
 * than staying in the name, and characters Obsidian or the filesystem reject
 * become `-` (so a title of `1:1 Sam` gives `1-1 Sam`).
 */
export function fillFilename(pattern: string, ctx: TemplateContext): string {
  const filled = fillPlaceholders(pattern, ctx).replace(PLACEHOLDER_RE, "");
  return sanitizeFilename(filled);
}

export function sanitizeFilename(name: string): string {
  return name
    .replace(/\[\[([^\]|]*)(?:\|[^\]]*)?\]\]/g, "$1")
    .replace(/[\\/:*?"<>|#^[\]]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "");
}

/**
 * The placeholders in a filename pattern that stand for the moment a note
 * is made rather than for anything the note holds: `{{time}}`, and
 * `{{date}}` when no field is named `date`. A name that uses one cannot be
 * worked out again from the note's fields later.
 */
export function momentPlaceholders(
  pattern: string,
  fieldNames: readonly string[],
): string[] {
  const found = new Set<string>();
  for (const match of pattern.matchAll(PLACEHOLDER_RE)) {
    const name = match[1] ?? "";
    if ((name === "date" || name === "time") && !fieldNames.includes(name)) {
      found.add(name);
    }
  }
  return [...found];
}
