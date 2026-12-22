/**
 * What the CLI says about types. Pure, so the wording is unit-tested and an
 * agent's view of a type cannot drift from the schema.
 */
import {
  inputFields,
  isCreatable,
  type FieldDef,
  type TypeDef,
} from "./schema";
import { valueHint } from "./values";

export interface FlagSpec {
  value?: string;
  description: string;
  required?: boolean;
}

const fieldSummary = (field: FieldDef): string => {
  const kind =
    field.type === "list"
      ? `list of ${field.of?.type === "link" && field.of.to ? `links to ${field.of.to}` : (field.of?.type ?? "text")}`
      : field.type === "link" && field.to
        ? `link to ${field.to}`
        : field.type;
  return field.description
    ? `${field.label} (${kind}). ${field.description}`
    : `${field.label} (${kind})`;
};

/**
 * A field's CLI flag: `values.<name>`, as values are given to `applyType`, so
 * it never meets an option's name.
 */
export const fieldFlag = (name: string) => `values.${name}`;

/** A field's flag spec. `required` only where the command insists on it. */
function fieldFlagSpec(field: FieldDef, required: boolean): FlagSpec {
  const flag: FlagSpec = { description: fieldSummary(field) };
  // A boolean is a bare flag; everything else takes a value.
  if (field.type !== "boolean") flag.value = `<${valueHint(field)}>`;
  if (required) flag.required = true;
  return flag;
}

/** The flags of `shelftype:new:<type>`: options, then `values.<name>` ones. */
export function newObjectFlags(type: TypeDef): Record<string, FlagSpec> {
  const flags: Record<string, FlagSpec> = {};
  if (type.periodic) {
    flags.date = {
      value: "<YYYY-MM-DD>",
      description: `Any date in the ${type.label.toLowerCase()} note's period (default: today)`,
    };
  }
  flags.content = {
    value: "<markdown>",
    description: "Text to add after the type's body template",
  };
  flags.open = { description: "Open the new note in Obsidian" };
  flags.with = {
    value: "<type,type>",
    description:
      "Other types the note is too, such as web. Their fields are values.<name> flags as well",
  };
  for (const field of inputFields(type)) {
    if (type.periodic && field.name === "date") continue;
    // A required field with a default need not be given.
    flags[fieldFlag(field.name)] = fieldFlagSpec(
      field,
      field.required && field.default === undefined,
    );
  }
  return flags;
}

/** The flags of `shelftype:apply:<type>`: options, then `values.<name>` ones. */
export function applyObjectFlags(type: TypeDef): Record<string, FlagSpec> {
  const flags: Record<string, FlagSpec> = {
    path: {
      value: "<path>",
      description: "The note to give the type, as a vault path",
      required: true,
    },
    frontmatter: {
      value: "<overwrite|fill-empty>",
      description:
        "overwrite (default): given values replace the note's. fill-empty: they only fill empty keys",
    },
    body: {
      value: "<template|keep>",
      description:
        "template (default): add the type's body template if the note's body is empty. keep: leave the body alone",
    },
    location: isCreatable(type)
      ? {
          value: "<move|rename|keep>",
          description:
            "move (default): into the type's folder, named by its filename pattern. rename: name it, in place. keep: leave it where it is",
        }
      : {
          value: "<keep>",
          description: "keep (default): a mixin has no folder or filename",
        },
    templater: {
      value: "<true|false>",
      description:
        "Run Templater tags in the body template it adds (default: true)",
    },
    open: { description: "Open the note in Obsidian" },
  };
  // Values merge into a note that may have them, so none is required.
  for (const field of inputFields(type)) {
    flags[fieldFlag(field.name)] = fieldFlagSpec(field, false);
  }
  return flags;
}

/** The flags of `shelftype:set:<type>`: the note, then `values.<name>` ones. */
export function setObjectFlags(type: TypeDef): Record<string, FlagSpec> {
  const flags: Record<string, FlagSpec> = {
    path: {
      value: "<path>",
      description: `The ${type.label.toLowerCase()} note to change, as a vault path`,
      required: true,
    },
    location: {
      value: "<rename|move|keep>",
      description:
        "Rename the note from its new fields: in place, or into its type's folder. Default: rename if its primary type has rename: auto, otherwise keep",
    },
    open: { description: "Open the note in Obsidian" },
  };
  // Only the fields given change, so none is required.
  for (const field of inputFields(type)) {
    flags[fieldFlag(field.name)] = fieldFlagSpec(field, false);
  }
  return flags;
}

export function setObjectDescription(type: TypeDef): string {
  return `Set fields of an existing ${type.label.toLowerCase()} note and change nothing else, unless location asks to rename it. An empty value clears a field. Prints the note's path`;
}

export function applyObjectDescription(type: TypeDef): string {
  return `Give an existing note the ${type.label.toLowerCase()} type: values, tags, body template, folder and name, with no form. Prints the note's path`;
}

export function newObjectDescription(type: TypeDef): string {
  const where = type.periodic
    ? `named by its date`
    : `at ${type.folder ? `${type.folder}/` : ""}${type.filename}.md`;
  return `Create a new ${type.label.toLowerCase()} note ${where}, with no form. Prints the new path`;
}

const exampleValue = (field: FieldDef): string => {
  switch (field.type) {
    case "number":
      return "1";
    case "boolean":
      return "true";
    case "date":
      return "2026-01-31";
    case "datetime":
      return '"2026-01-31 09:00"';
    case "select":
      return field.options?.[0]?.value ?? "value";
    case "link":
      return '"Note name"';
    case "list":
      return field.of?.type === "object"
        ? `'[${exampleValue(field.of)}]'`
        : field.of?.type === "link"
          ? '"First note,Second note"'
          : '"one,two"';
    case "object":
      return `{${(field.fields ?? [])
        .map(
          f =>
            `"${f.name}":${JSON.stringify(exampleValue(f).replace(/^["']|["']$/g, ""))}`,
        )
        .join(",")}}`;
    default:
      return '"text"';
  }
};

export function exampleCommand(type: TypeDef): string {
  const fields = inputFields(type).filter(
    f => !(type.periodic && f.name === "date"),
  );
  const shown = fields.filter(f => f.required || type.form.includes(f.name));
  const parts = (shown.length > 0 ? shown : fields.slice(0, 2)).map(f =>
    f.type === "boolean"
      ? fieldFlag(f.name)
      : `${fieldFlag(f.name)}=${exampleValue(f)}`,
  );
  if (type.periodic) parts.unshift("date=2026-01-31");
  return [`obsidian shelftype:new:${type.name}`, ...parts].join(" ");
}

export function describeTypeJson(type: TypeDef, folder: string): unknown {
  const fieldJson = (field: FieldDef): Record<string, unknown> => {
    const out: Record<string, unknown> = {
      name: field.name,
      type: field.type,
      label: field.label,
    };
    if (field.description) out.description = field.description;
    if (field.required) out.required = true;
    if (field.default !== undefined) out.default = field.default;
    if (field.options) out.options = field.options.map(o => o.value);
    if (field.to) out.to = field.to;
    if (field.query !== undefined) out.query = field.query;
    if (field.relation) out.computed = field.relation;
    if (field.of) {
      const { name: _name, label: _label, ...item } = fieldJson(field.of);
      out.of = item;
    }
    if (field.fields) out.fields = field.fields.map(fieldJson);
    if (field.type !== "tags" && !field.relation) {
      out.value = valueHint(field);
    }
    return out;
  };
  return {
    name: type.name,
    label: type.label,
    plural: type.plural,
    ...(type.description ? { description: type.description } : {}),
    tag: type.tag,
    tags: [...new Set([...type.tags, type.tag])],
    folder,
    ...(type.periodic
      ? { periodic: type.periodic }
      : { filename: type.filename, rename: type.rename }),
    fields: type.fields.filter(f => f.type !== "tags").map(fieldJson),
    form: type.form,
    actions: type.actions.map(a => ({ id: a.id, label: a.label, do: a.do })),
    create: {
      command: `shelftype:new:${type.name}`,
      example: exampleCommand(type),
    },
    apply: { command: `shelftype:apply:${type.name}` },
    set: { command: `shelftype:set:${type.name}` },
    list: { command: `shelftype:list type=${type.name}` },
  };
}

export function describeTypeText(type: TypeDef, folder: string): string {
  const lines: string[] = [];
  lines.push(`${type.name}: ${type.label} (plural: ${type.plural})`);
  if (type.description) lines.push(type.description);
  lines.push("");
  lines.push(`Identified by tag: #${type.tag}`);
  lines.push(
    `New notes get tags: ${[...new Set([...type.tags, type.tag])].join(", ")}`,
  );
  lines.push(`Folder: ${folder || "(vault root)"}`);
  lines.push(
    type.periodic
      ? `Filename: the ${type.periodic} period of the note's date`
      : `Filename: ${type.filename}.md (rename: ${type.rename})`,
  );
  lines.push("");
  lines.push("Fields:");
  for (const field of type.fields) {
    if (field.type === "tags") continue;
    const notes: string[] = [];
    if (field.required) notes.push("required");
    if (field.relation) notes.push(`set by Shelftype (${field.relation})`);
    if (field.default !== undefined) {
      notes.push(`default ${JSON.stringify(field.default)}`);
    }
    const hint = field.relation ? "" : `  value: ${valueHint(field)}`;
    lines.push(
      `  ${field.name}  ${fieldSummary(field)}${notes.length ? ` [${notes.join("; ")}]` : ""}${hint}`,
    );
  }
  if (type.actions.length > 0) {
    lines.push("");
    lines.push(
      "Actions (buttons on the note; run one with obsidian shelftype:action path=<note> id=<id>):",
    );
    for (const action of type.actions) {
      lines.push(`  ${action.id}  ${action.label}`);
    }
  }
  lines.push("");
  lines.push("Create one:");
  lines.push(`  ${exampleCommand(type)}`);
  lines.push(
    `Give an existing note this type: obsidian shelftype:apply:${type.name} path=<note> plus values.<name> flags.`,
  );
  if (isCreatable(type)) {
    lines.push(
      `Create it as other types too: add with=<type,type>, and values.<name> flags for their fields.`,
    );
  }
  lines.push(
    `List its notes: obsidian shelftype:list type=${type.name}, with fields=<a,b> for columns. Read one: obsidian shelftype:get path=<note>.`,
  );
  lines.push(
    `Change fields of one of its notes: obsidian shelftype:set:${type.name} path=<note> plus values.<name> flags; values.<name>= clears a field.`,
  );
  lines.push(
    "Each field is a values.<name> flag. Lists take comma-separated items or a JSON array; lists of objects and objects take JSON. Links take a note name.",
  );
  return lines.join("\n");
}
