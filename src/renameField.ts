/**
 * Renaming a field of a type everywhere it is stored: the key in each note
 * of the type, the field in `type.md` (with its form entry, the actions
 * that set it and its `{{placeholders}}`), and its placeholders in the files
 * beside it. Other places that mention the old name, such as a Bases
 * filter, are listed for a person to check, not changed.
 */
import { parseYaml, TFile, type App } from "obsidian";
import {
  mentions,
  renameFieldInDefinition,
  renameKey,
  renamePlaceholders,
  type Reference,
} from "./core/fieldRename";
import {
  FIELD_NAME_RE,
  PART_NAMES,
  splitFrontmatter,
  type TypeDef,
  type TypeParts,
} from "./core/schema";
import { isEmpty, ValueError } from "./core/values";
import type { ObjectService } from "./objects";
import type { TypeRegistry } from "./registry";

export interface RenameFieldOptions {
  /** Work out what would change, and change nothing. */
  dryRun?: boolean;
}

export interface RenameFieldResult {
  /** The notes whose key was renamed, or would be. */
  notes: string[];
  /** The definition files that were changed, or would be. */
  definitions: string[];
  /** Lines that still mention the old name, for a person to check. */
  references: Reference[];
}

interface Deps {
  app: App;
  objects: ObjectService;
  registry: TypeRegistry;
}

export async function renameField(
  { app, objects, registry }: Deps,
  type: TypeDef,
  from: string,
  to: string,
  options: RenameFieldOptions = {},
): Promise<RenameFieldResult> {
  const names = type.fields.map(f => f.name);
  if (!FIELD_NAME_RE.test(to)) {
    throw new ValueError(
      `to: "${to}" cannot be a field's name. Use letters, digits, - and _, starting with a letter or digit.`,
    );
  }
  if (to === from) {
    throw new ValueError(`to: the field is already called "${from}".`);
  }
  const hasFrom = names.includes(from);
  const hasTo = names.includes(to);
  if (hasFrom && hasTo) {
    throw new ValueError(
      `to: the type "${type.name}" already has a field named "${to}". Pick another name.`,
    );
  }
  if (!hasFrom && !hasTo) {
    throw new ValueError(
      `from: the type "${type.name}" has no field named "${from}". Its fields are: ${names.join(", ") || "(none)"}.`,
    );
  }
  if (type.fields.find(f => f.name === from)?.type === "tags") {
    throw new ValueError(
      `from: "${from}" marks where the note's tags go, and tags are always stored as "tags", so it cannot be renamed.`,
    );
  }

  // The definition, unless an earlier run already renamed the field there.
  const definitionPath = registry.definitionPath(type.name);
  const definition = definitionPath
    ? app.vault.getFileByPath(definitionPath)
    : null;
  if (!definition) {
    throw new ValueError(
      `the definition of "${type.name}" could not be found. Run shelftype:check.`,
    );
  }
  const writes = new Map<TFile, string>();
  const text = await app.vault.read(definition);
  let newText = text;
  if (hasFrom) {
    const parts: TypeParts = {};
    for (const part of PART_NAMES) {
      const file = sibling(app, definition, `${part}.md`);
      if (!file) continue;
      const before = await app.vault.read(file);
      parts[part] = before;
      const after = renamePlaceholders(before, from, to);
      if (after !== before) writes.set(file, after);
    }
    newText = renameFieldInDefinition(
      text,
      definition.parent?.name ?? type.name,
      from,
      to,
      parseYaml,
      parts,
    );
    writes.set(definition, newText);
  }

  // The notes, every one checked before any is changed.
  const notes: TFile[] = [];
  const conflicts: string[] = [];
  for (const file of objects.notesOf(type)) {
    let frontmatter: Record<string, unknown>;
    try {
      frontmatter = await objects.readFrontmatter(file);
    } catch (error) {
      conflicts.push((error as Error).message);
      continue;
    }
    if (!(from in frontmatter)) continue;
    const other = objects
      .typesOf(file)
      .find(t => t !== type && t.fields.some(f => f.name === from));
    if (other) {
      conflicts.push(
        `${file.path}: its type "${other.name}" also has a field "${from}", which would lose its value. Rename the field in ${registry.definitionPath(other.name) ?? `the type.md of "${other.name}"`} by hand first; this command then moves the values.`,
      );
      continue;
    }
    if (!isEmpty(frontmatter[from]) && !isEmpty(frontmatter[to])) {
      conflicts.push(
        `${file.path}: it has values under both "${from}" and "${to}". Keep one: clear the other, then run the command again.`,
      );
      continue;
    }
    notes.push(file);
  }
  if (conflicts.length > 0) {
    throw new ValueError(
      [
        ...conflicts,
        conflicts.length === 1
          ? "Nothing was changed."
          : `Nothing was changed. Fix all ${conflicts.length} notes.`,
      ].join("\n"),
    );
  }

  const references: Reference[] = [];
  for (const other of registry.all()) {
    const path = registry.definitionPath(other.name);
    const file = path ? app.vault.getFileByPath(path) : null;
    if (!path || !file) continue;
    const content = file === definition ? newText : await app.vault.read(file);
    const frontmatter = splitFrontmatter(content).frontmatter ?? "";
    // Frontmatter starts on the file's second line.
    references.push(
      ...mentions(path, frontmatter, from).map(r => ({
        ...r,
        line: r.line + 1,
      })),
    );
  }
  for (const part of PART_NAMES) {
    const file = sibling(app, definition, `${part}.md`);
    if (!file) continue;
    const content = writes.get(file) ?? (await app.vault.read(file));
    references.push(...mentions(file.path, content, from));
  }
  for (const file of app.vault.getFiles()) {
    if (file.extension !== "base") continue;
    references.push(...mentions(file.path, await app.vault.read(file), from));
  }

  const result: RenameFieldResult = {
    notes: notes.map(f => f.path).sort((a, b) => a.localeCompare(b)),
    definitions: [...writes.keys()].map(f => f.path),
    references,
  };
  if (options.dryRun) return result;

  for (const file of notes) {
    await app.fileManager.processFrontMatter(
      file,
      (frontmatter: Record<string, unknown>) =>
        renameKey(frontmatter, from, to),
    );
  }
  // type.md last: until it changes, running again picks up where this
  // stopped.
  for (const [file, content] of writes) {
    if (file !== definition) await app.vault.modify(file, content);
  }
  if (writes.has(definition)) await app.vault.modify(definition, newText);
  return result;
}

function sibling(app: App, file: TFile, name: string): TFile | null {
  const folder = file.parent?.path ?? "";
  return app.vault.getFileByPath(folder === "" ? name : `${folder}/${name}`);
}
