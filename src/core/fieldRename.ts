/**
 * Renaming a field of a type: in its definition's text, in the files beside
 * it, and in the frontmatter of its notes. Pure.
 *
 * The definition is edited as text, line by line, so its comments and
 * layout survive. The result is parsed again and compared with the old
 * definition: if anything but the name changed, the rename is refused and
 * nothing is written.
 */
import { parseTypeDefinition, type TypeDef, type TypeParts } from "./schema";
import { ValueError } from "./values";

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `{{old}}` and `{{old:format}}` become `{{new}}` and `{{new:format}}`. */
export function renamePlaceholders(
  text: string,
  from: string,
  to: string,
): string {
  const re = new RegExp(
    `\\{\\{(\\s*)${escapeRe(from)}(\\s*(?::[^}]*)?)\\}\\}`,
    "g",
  );
  return text.replace(re, (_, before: string, after: string) => {
    return `{{${before}${to}${after}}}`;
  });
}

/**
 * Rename a frontmatter key in place, so it keeps its position. An empty
 * value already under the new name gives way to the old key's value.
 * Mutates `frontmatter`, as Obsidian's `processFrontMatter` expects.
 */
export function renameKey(
  frontmatter: Record<string, unknown>,
  from: string,
  to: string,
): void {
  if (!(from in frontmatter)) return;
  const entries = Object.entries(frontmatter).filter(([key]) => key !== to);
  for (const key of Object.keys(frontmatter)) delete frontmatter[key];
  for (const [key, value] of entries) {
    frontmatter[key === from ? to : key] = value;
  }
}

/** A line of the definition and what it says, by line number from 1. */
export interface Reference {
  path: string;
  line: number;
  text: string;
}

/**
 * Lines that still mention the old name as a word once the rename is done,
 * such as a Bases filter on the property. They are reported, not changed.
 */
export function mentions(
  path: string,
  text: string,
  name: string,
): Reference[] {
  const re = new RegExp(`(?<![\\w-])${escapeRe(name)}(?![\\w-])`);
  return text
    .split("\n")
    .map((line, i) => ({ path, line: i + 1, text: line.trim() }))
    .filter(ref => re.test(ref.text));
}

interface Block {
  /** Index of the line holding the key. */
  start: number;
  /** Index after the block's last line. */
  end: number;
  /** What follows the key on its own line, such as a flow list. */
  inline: string;
}

/** A top-level key of the frontmatter, `lines[1..close)`, and its block. */
function topLevel(lines: string[], close: number, key: string): Block | null {
  const re = new RegExp(`^["']?${escapeRe(key)}["']?\\s*:(.*)$`);
  for (let i = 1; i < close; i++) {
    const match = re.exec(lines[i] ?? "");
    if (!match) continue;
    let end = i + 1;
    while (end < close && !/^[^\s#-]/.test(lines[end] ?? "")) end++;
    return { start: i, end, inline: (match[1] ?? "").trim() };
  }
  return null;
}

const NAME = (name: string) => `(["']?)${escapeRe(name)}\\2`;
const TAIL = `(\\s*(?:#.*)?)$`;

/**
 * Rename the top-level list item that names `from` in a block, as
 * `- from`, `- name: from`, a `name: from` under the item, or a flow item
 * `- { name: from, … }`. Returns how many lines were changed.
 */
function renameItem(
  lines: string[],
  block: Block,
  from: string,
  to: string,
  key: string | null,
): number {
  let dash = -1;
  let keys = -1;
  let changed = 0;
  for (let i = block.start + 1; i < block.end; i++) {
    const line = lines[i] ?? "";
    const item = /^(\s*)-(\s+)/.exec(line);
    if (item && (dash === -1 || (item[1] ?? "").length === dash)) {
      dash = (item[1] ?? "").length;
      keys = dash + 1 + (item[2] ?? "").length;
      const bare = new RegExp(`^(\\s*-\\s+)${NAME(from)}${TAIL}`);
      const named = key
        ? new RegExp(`^(\\s*-\\s+${key}\\s*:\\s*)${NAME(from)}${TAIL}`)
        : null;
      const flow = key
        ? new RegExp(
            `^(\\s*-\\s*\\{.*\\b${key}\\s*:\\s*)${NAME(from)}(?=\\s*[,}])`,
          )
        : null;
      for (const [re, tail] of [
        [bare, "$3"],
        [named, "$3"],
        [flow, ""],
      ] as const) {
        if (re?.test(line)) {
          lines[i] = line.replace(re, `$1$2${to}$2${tail}`);
          changed++;
          break;
        }
      }
      continue;
    }
    if (!key || keys === -1) continue;
    const indent = line.length - line.trimStart().length;
    if (indent !== keys) continue;
    const re = new RegExp(`^(\\s*${key}\\s*:\\s*)${NAME(from)}${TAIL}`);
    if (re.test(line)) {
      lines[i] = line.replace(re, `$1$2${to}$2$3`);
      changed++;
    }
  }
  return changed;
}

/** Rename `from` in a flow list such as `[a, from, b]`. */
const renameInFlow = (text: string, from: string, to: string): string =>
  text.replace(
    new RegExp(`([\\[,]\\s*)${NAME(from)}(?=\\s*[,\\]])`, "g"),
    `$1$2${to}$2`,
  );

/** What the parts of a definition a rename touches look like, to compare. */
function shape(
  type: TypeDef,
  renamed: string,
  from?: string,
  to?: string,
): string {
  const rename = (name: string | undefined) =>
    from !== undefined && name === from ? to : name;
  const text = JSON.stringify({
    filename: type.filename,
    fields: type.fields.map(f =>
      // A label made from the name follows the new name.
      f.name === renamed ? { ...f, name: rename(f.name), label: "" } : f,
    ),
    form: type.form.map(rename),
    actions: type.actions.map(a =>
      a.field === undefined ? a : { ...a, field: rename(a.field) },
    ),
  });
  return from !== undefined && to !== undefined
    ? renamePlaceholders(text, from, to)
    : text;
}

/**
 * The text of `type.md` with the field `from` renamed to `to`: the field's
 * entry under `fields`, its place in `form`, the `field:` of actions that
 * set it, and `{{from}}` placeholders in the frontmatter. Throws a
 * `ValueError` when it cannot be done safely, saying why.
 */
export function renameFieldInDefinition(
  text: string,
  folderName: string,
  from: string,
  to: string,
  parseYaml: (yaml: string) => unknown,
  parts: TypeParts = {},
): string {
  const before = parseTypeDefinition(text, folderName, parseYaml, parts).type;
  if (!before) {
    throw new ValueError(
      "the type's definition does not load, so it cannot be edited safely. Run shelftype:check and fix it first.",
    );
  }
  const lines = text.split("\n");
  const close = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  if (lines[0]?.trim() !== "---" || close === -1) {
    throw new ValueError("type.md has no frontmatter block to edit.");
  }
  const handEdit = `Rename the field in type.md by hand, then run the command again to move the notes' values.`;

  const fields = topLevel(lines, close, "fields");
  if (!fields || fields.inline !== "") {
    throw new ValueError(
      `type.md does not list its fields as a block under "fields:", which is the only layout this command edits. ${handEdit}`,
    );
  }
  const found = renameItem(lines, fields, from, to, "name");
  if (found !== 1) {
    throw new ValueError(
      `the entry for "${from}" could not be found in type.md${found > 1 ? " just once" : ""}. ${handEdit}`,
    );
  }

  const form = topLevel(lines, close, "form");
  if (form) {
    if (form.inline !== "") {
      lines[form.start] = renameInFlow(lines[form.start] ?? "", from, to);
    } else {
      renameItem(lines, form, from, to, null);
    }
  }

  const actions = topLevel(lines, close, "actions");
  if (actions) {
    const own = new RegExp(
      `^(\\s*(?:-\\s+)?field\\s*:\\s*)${NAME(from)}${TAIL}`,
    );
    const flow = new RegExp(
      `(\\bfield\\s*:\\s*)${NAME(from)}(?=\\s*[,}])`,
      "g",
    );
    for (let i = actions.start + 1; i < actions.end; i++) {
      const line = lines[i] ?? "";
      lines[i] = line
        .replace(own, `$1$2${to}$2$3`)
        .replace(flow, `$1$2${to}$2`);
    }
  }

  for (let i = 1; i < close; i++) {
    lines[i] = renamePlaceholders(lines[i] ?? "", from, to);
  }

  const result = lines.join("\n");
  const after = parseTypeDefinition(result, folderName, parseYaml, parts).type;
  if (!after || shape(after, to) !== shape(before, from, from, to)) {
    throw new ValueError(
      `renaming "${from}" in type.md would change more than its name, so nothing was changed. ${handEdit}`,
    );
  }
  return result;
}
