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

export interface FieldDef {
  name: string;
  type: FieldType;
  label: string;
  description?: string;
  required: boolean;
  /** Initial value. Strings may hold placeholders such as `{{date}}`. */
  default?: unknown;
  /** `select`: the allowed values. */
  options?: SelectOption[];
  /** `link`: the type the link points at. */
  to?: string;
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

export interface ParsedTypeDef {
  type: TypeDef | null;
  problems: string[];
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

function parseOptions(
  raw: unknown,
  where: string,
  problems: string[],
): SelectOption[] {
  const out: SelectOption[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (isRecord(item)) {
        const value = str(item.value);
        if (value === undefined) {
          problems.push(`${where}: an option has no value`);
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
  if (out.length === 0) problems.push(`${where}: select needs options`);
  return out;
}

function parseField(
  raw: unknown,
  where: string,
  problems: string[],
  nameless = false,
): FieldDef | null {
  // Shorthands: a bare string is a list item's type (`of: text`), or
  // elsewhere the name of a text field.
  if (typeof raw === "string") raw = nameless ? { type: raw } : { name: raw };
  if (!isRecord(raw)) {
    problems.push(`${where}: expected a mapping`);
    return null;
  }
  const name = nameless ? "item" : str(raw.name);
  if (name === undefined) {
    problems.push(`${where}: field has no name`);
    return null;
  }
  const at = nameless ? where : `${where} "${name}"`;
  const type = (str(raw.type) ?? "text") as FieldType;
  if (!FIELD_TYPES.includes(type)) {
    problems.push(
      `${at}: unknown type "${type}" (use one of ${FIELD_TYPES.join(", ")})`,
    );
    return null;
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
  if (type === "select") {
    field.options = parseOptions(raw.options, at, problems);
  }
  if (type === "link") {
    const to = str(raw.to);
    if (to !== undefined) field.to = to;
    const relation = str(raw.relation);
    if (relation !== undefined) {
      if (RELATIONS.includes(relation as Relation)) {
        field.relation = relation as Relation;
      } else {
        problems.push(
          `${at}: unknown relation "${relation}" (use one of ${RELATIONS.join(", ")})`,
        );
      }
    }
  }
  if (type === "list") {
    field.of = parseField(raw.of ?? "text", `${at} items`, problems, true) ?? {
      name: "item",
      type: "text",
      label: "Item",
      required: false,
    };
    if (field.of.type === "list" || field.of.type === "tags") {
      problems.push(`${at}: a list of ${field.of.type} is not supported`);
      return null;
    }
  }
  if (type === "object") {
    field.fields = parseFields(raw.fields, at, problems);
    if (field.fields.length === 0) {
      problems.push(`${at}: object needs fields`);
    }
  }
  return field;
}

function parseFields(
  raw: unknown,
  where: string,
  problems: string[],
): FieldDef[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    problems.push(`${where}: fields must be a list`);
    return [];
  }
  const out: FieldDef[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const field = parseField(item, `${where} field`, problems);
    if (!field) continue;
    if (seen.has(field.name)) {
      problems.push(`${where}: duplicate field "${field.name}"`);
      continue;
    }
    seen.add(field.name);
    out.push(field);
  }
  return out;
}

function parseActions(raw: unknown, problems: string[]): ActionDef[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    problems.push("actions must be a list");
    return [];
  }
  const out: ActionDef[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      problems.push("action: expected a mapping");
      continue;
    }
    const id = str(item.id);
    const kind = str(item.do) as ActionKind | undefined;
    if (id === undefined || !NAME_RE.test(id)) {
      problems.push("action: needs an id of letters, digits, - and _");
      continue;
    }
    if (kind === undefined || !ACTION_KINDS.includes(kind)) {
      problems.push(
        `action "${id}": "do" must be one of ${ACTION_KINDS.join(", ")}`,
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
    if ((kind === "remove-tag" || kind === "add-tag") && !action.tag) {
      problems.push(`action "${id}": ${kind} needs a tag`);
      continue;
    }
    if (kind === "set" && !action.field) {
      problems.push(`action "${id}": set needs a field`);
      continue;
    }
    if (kind === "command" && !action.command) {
      problems.push(`action "${id}": command needs a command ID`);
      continue;
    }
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
 */
export function parseTypeDefinition(
  text: string,
  folderName: string,
  parseYaml: (yaml: string) => unknown,
  parts: TypeParts = {},
): ParsedTypeDef {
  const problems: string[] = [];
  const { frontmatter } = splitFrontmatter(text);
  if (frontmatter === null) {
    return { type: null, problems: ["no frontmatter"] };
  }
  let raw: unknown;
  try {
    raw = parseYaml(frontmatter);
  } catch (error) {
    return {
      type: null,
      problems: [`invalid YAML: ${(error as Error).message}`],
    };
  }
  if (!isRecord(raw)) {
    return { type: null, problems: ["frontmatter must be a mapping"] };
  }

  const name = str(raw.name) ?? folderName;
  if (!NAME_RE.test(name)) {
    return {
      type: null,
      problems: [
        `type name "${name}" must be letters, digits, - and _ (it is used in command IDs)`,
      ],
    };
  }
  const label = str(raw.label) ?? humanize(name);
  const type: TypeDef = {
    name,
    label,
    plural: str(raw.plural) ?? `${label}s`,
    tag: (str(raw.tag) ?? name).replace(/^#/, ""),
    tags: stringList(raw.tags).map(t => t.replace(/^#/, "")),
    folder: (str(raw.folder) ?? "").replace(/^\/+|\/+$/g, ""),
    filename: str(raw.filename) ?? "",
    fields: parseFields(raw.fields, "type", problems),
    form: [],
    actions: parseActions(raw.actions, problems),
    template: "",
    header: trimPart(parts.header ?? ""),
    footer: trimPart(parts.footer ?? ""),
  };
  // A new object's frontmatter comes from the fields, so the template is
  // body only. A frontmatter block in it would end up as a second one.
  const template = splitFrontmatter(parts.template ?? "");
  if (template.frontmatter !== null) {
    problems.push(
      "template.md has frontmatter, which is ignored: a new note's frontmatter comes from the type's fields",
    );
  }
  type.template = trimPart(template.body);
  const description = str(raw.description);
  if (description !== undefined) type.description = description;
  const icon = str(raw.icon);
  if (icon !== undefined) type.icon = icon;

  const periodic = str(raw.periodic);
  if (periodic !== undefined) {
    if (PERIODICITIES.includes(periodic as Periodicity)) {
      type.periodic = periodic as Periodicity;
    } else {
      problems.push(
        `unknown periodic "${periodic}" (use one of ${PERIODICITIES.join(", ")})`,
      );
    }
  }
  for (const field of type.fields) {
    if (field.relation && !type.periodic) {
      problems.push(
        `field "${field.name}": relation only works on a periodic type`,
      );
      delete field.relation;
    }
  }

  const editable = inputFields(type).map(f => f.name);
  if (raw.form === undefined || raw.form === null) {
    type.form = editable;
  } else {
    for (const fieldName of stringList(raw.form)) {
      if (editable.includes(fieldName)) type.form.push(fieldName);
      else problems.push(`form: "${fieldName}" is not an editable field`);
    }
  }
  return { type, problems };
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
