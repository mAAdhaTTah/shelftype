/**
 * The agent interface: subcommands on the Obsidian CLI.
 *
 *   obsidian shelftype                 what Shelftype is and how to use it
 *   obsidian shelftype:types           list the types
 *   obsidian shelftype:describe        one type in full
 *   obsidian shelftype:new:<type>      create an object, every field a flag
 *                                      (values.<name>, apart from the options)
 *   obsidian shelftype:apply:<type>    give an existing note the type
 *   obsidian shelftype:set:<type>      set fields of a note that has the type
 *   obsidian shelftype:new-type        start a new type definition
 *   obsidian shelftype:check           problems in the type definitions
 *   obsidian shelftype:docs            the type-definition format
 *
 * One `new` command per type means `obsidian help` shows each type's real
 * flags. Flags are fixed when a command is registered, so when a definition
 * changes its command is taken back and registered again.
 */
import type { App, CliData, CliFlags, Plugin, TFile } from "obsidian";
import {
  applyObjectDescription,
  applyObjectFlags,
  setObjectDescription,
  setObjectFlags,
  describeTypeJson,
  describeTypeText,
  fieldFlag,
  newObjectDescription,
  newObjectFlags,
  type FlagSpec,
} from "./core/describe";
import { inputFields, isCreatable, type TypeDef } from "./core/schema";
import typeDefinitionDocs from "../docs/type-definitions.md";
import { checkReport, type NewTypeOptions } from "./core/problems";
import { parseValue, ValueError } from "./core/values";
import type { ApplyTypeOptions, ObjectService } from "./objects";
import { unregisterCliHandler } from "./internals";
import type { TypeRegistry } from "./registry";

interface Deps {
  app: App;
  objects: ObjectService;
  registry: TypeRegistry;
}

const fail = (message: string) => `Error: ${message}`;

function overview(deps: Deps): string {
  const types = deps.registry.all();
  return [
    "Shelftype makes notes typed objects. Each type defines its fields, folder, body template and form.",
    "",
    "Commands:",
    "  shelftype:types                 List the types (format=json for full schemas)",
    "  shelftype:describe type=<name>  Show a type's fields, value formats and an example",
    "  shelftype:new:<type>            Create an object; each field is a values.<name> flag",
    "  shelftype:apply:<type> path=<note>  Give an existing note a type; fields as for new",
    "  shelftype:set:<type> path=<note>    Set fields of a note of the type; values.<name>= clears one",
    "  shelftype:new-type name=<name>  Start a new type: writes a starter type.md",
    "  shelftype:check                 Report problems in the type definitions",
    "  shelftype:docs                  Print the type-definition format",
    "",
    `Types: ${types.map(t => t.name).join(", ") || "(none defined)"}`,
    `Type definitions live in: ${deps.registry.folder}/`,
  ].join("\n");
}

function listTypes(deps: Deps, params: CliData): string {
  const types = deps.registry.all();
  if (params.format === "json") {
    return JSON.stringify(
      types.map(t => describeTypeJson(t, deps.objects.folderOf(t))),
      null,
      2,
    );
  }
  if (types.length === 0) {
    return `No types are defined. A type is a folder holding a type.md, inside ${deps.registry.folder}/. Run shelftype:new-type name=<name> to start one, shelftype:docs for the format, or shelftype:check if there should be types already.`;
  }
  const rows = types.map(type => {
    const fields = inputFields(type)
      .map(f => (f.required ? `${f.name}*` : f.name))
      .join(", ");
    const create = isCreatable(type)
      ? `shelftype:new:${type.name}`
      : "(mixin: added to existing notes)";
    return `${type.name}\t${type.label}\t${deps.objects.folderOf(type)}\t${create}\t${fields}`;
  });
  return [
    "name\tlabel\tfolder\tcreate with\tfields (* required)",
    ...rows,
    "",
    "Run shelftype:describe type=<name> for value formats and an example.",
  ].join("\n");
}

function describe(deps: Deps, params: CliData): string {
  const name = params.type;
  const type = name ? deps.registry.get(name) : undefined;
  if (!type) {
    const known = deps.registry
      .all()
      .map(t => t.name)
      .join(", ");
    const types =
      known === "" ? "No types are defined." : `The types are: ${known}.`;
    return fail(
      name
        ? `type: there is no type named "${name}". ${types} If "${name}" has a definition, run shelftype:check to see why it did not load.`
        : `type: give the type to describe, as type=<name>. ${types}`,
    );
  }
  const folder = deps.objects.folderOf(type);
  return params.format === "json"
    ? JSON.stringify(describeTypeJson(type, folder), null, 2)
    : describeTypeText(type, folder);
}

async function createFromCli(
  deps: Deps,
  typeName: string,
  params: CliData,
): Promise<string> {
  // Read the definition as it is now, not as it was at registration.
  const type = typeNamed(deps, typeName);
  if (typeof type === "string") return type;
  try {
    const values = fieldValues(type, params, newObjectFlags(type));
    const options: { date?: string; content?: string } = {};
    if (type.periodic && params.date !== undefined) options.date = params.date;
    if (params.content !== undefined) options.content = params.content;
    const file: TFile = await deps.objects.create(type, values, options);
    if (params.open !== undefined) {
      await deps.app.workspace.getLeaf(false).openFile(file);
    }
    return file.path;
  } catch (error) {
    const message = (error as Error).message;
    return fail(
      error instanceof ValueError
        ? `${message}\nRun shelftype:describe type=${typeName} for every field's format and an example.`
        : message,
    );
  }
}

/**
 * Field values from a command's `values.<name>` flags. A flag the command
 * does not have is an error, so a field given by its bare name is not
 * silently dropped.
 */
function fieldValues(
  type: TypeDef,
  params: CliData,
  flags: Record<string, FlagSpec>,
  { clear = false } = {},
): Record<string, unknown> {
  const unknown = Object.keys(params).filter(key => !(key in flags));
  if (unknown.length > 0) {
    const names = new Set(inputFields(type).map(f => f.name));
    throw new ValueError(
      unknown
        .map(key =>
          names.has(key)
            ? `${key}: fields are given as values.<name> flags. Write ${fieldFlag(key)}=… instead.`
            : `${key}: not a flag of this command.`,
        )
        .join("\n"),
    );
  }
  const values: Record<string, unknown> = {};
  for (const field of inputFields(type)) {
    const flag = fieldFlag(field.name);
    const raw = params[flag];
    if (raw === undefined || !(flag in flags)) continue;
    // With `clear`, an empty value removes the field, whatever its type.
    values[field.name] =
      clear && raw.trim() === "" ? null : parseValue(field, raw);
  }
  return values;
}

/** One of an option flag's values, or an error naming them. */
function choice<T extends string>(
  name: string,
  raw: string | undefined,
  allowed: readonly T[],
): T | undefined {
  if (raw === undefined) return undefined;
  if ((allowed as readonly string[]).includes(raw)) return raw as T;
  throw new ValueError(
    `${name}: expected one of ${allowed.join(", ")}, got "${raw}".`,
  );
}

/** The note a command's `path` flag names, or the error to print. */
function noteAt(deps: Deps, params: CliData): TFile | string {
  const path = params.path;
  if (path === undefined || path === "true") {
    return fail("path: give the note, as path=<vault path to the note>.");
  }
  const file = deps.app.vault.getFileByPath(path.replace(/^\/+/, ""));
  return file ?? fail(`path: there is no note at ${path}.`);
}

/** The type a per-type command was registered for, or the error to print. */
function typeNamed(deps: Deps, typeName: string): TypeDef | string {
  return (
    deps.registry.get(typeName) ??
    fail(
      `the type "${typeName}" is no longer defined: its definition was removed or stopped loading. Run shelftype:check to see why, and shelftype:types for the types there are.`,
    )
  );
}

async function setFromCli(
  deps: Deps,
  typeName: string,
  params: CliData,
): Promise<string> {
  const type = typeNamed(deps, typeName);
  if (typeof type === "string") return type;
  const file = noteAt(deps, params);
  if (typeof file === "string") return file;
  try {
    const values = fieldValues(type, params, setObjectFlags(type), {
      clear: true,
    });
    await deps.objects.setValues(type, file, values);
    if (params.open !== undefined) {
      await deps.app.workspace.getLeaf(false).openFile(file);
    }
    return file.path;
  } catch (error) {
    const message = (error as Error).message;
    return fail(
      error instanceof ValueError
        ? `${message}\nRun shelftype:describe type=${typeName} for every field's format.`
        : message,
    );
  }
}

async function applyFromCli(
  deps: Deps,
  typeName: string,
  params: CliData,
): Promise<string> {
  const type = typeNamed(deps, typeName);
  if (typeof type === "string") return type;
  const file = noteAt(deps, params);
  if (typeof file === "string") return file;
  try {
    const values = fieldValues(type, params, applyObjectFlags(type));
    const options: ApplyTypeOptions = { values };
    const frontmatter = choice("frontmatter", params.frontmatter, [
      "overwrite",
      "fill-empty",
    ] as const);
    const body = choice("body", params.body, ["template", "keep"] as const);
    const location = choice("location", params.location, [
      "move",
      "rename",
      "keep",
    ] as const);
    const templater = choice("templater", params.templater, [
      "true",
      "false",
    ] as const);
    if (frontmatter) options.frontmatter = frontmatter;
    if (body) options.body = body;
    if (location) options.location = location;
    if (templater) options.templater = templater === "true";
    const result = await deps.objects.applyType(type, file, options);
    if (params.open !== undefined) {
      await deps.app.workspace.getLeaf(false).openFile(file);
    }
    return result.path;
  } catch (error) {
    const message = (error as Error).message;
    return fail(
      error instanceof ValueError
        ? `${message}\nRun shelftype:describe type=${typeName} for every field's format.`
        : message,
    );
  }
}

async function newType(deps: Deps, params: CliData): Promise<string> {
  if (params.name === undefined || params.name === "true") {
    return fail(
      'name: give the new type a name, as name=<name>, for example name=book. Optional: folder=<where its notes go> and filename=<pattern, such as "{{title}}">.',
    );
  }
  try {
    const options: NewTypeOptions = { name: params.name };
    if (params.folder !== undefined) options.folder = params.folder;
    if (params.filename !== undefined) options.filename = params.filename;
    const file = await deps.registry.createType(options);
    return [
      file.path,
      "",
      `The type "${params.name.trim()}" is defined and loaded. Edit that file to add fields; it reloads when saved.`,
      "Run shelftype:docs for the format, and shelftype:check after editing.",
    ].join("\n");
  } catch (error) {
    return fail((error as Error).message);
  }
}

export function registerCli(plugin: Plugin, deps: Deps): void {
  // The CLI arrived in Obsidian 1.12.2 and is desktop-only.
  if (typeof plugin.registerCliHandler !== "function") return;
  const register = (
    command: string,
    description: string,
    flags: CliFlags | null,
    handler: (params: CliData) => string | Promise<string>,
  ) => {
    try {
      plugin.registerCliHandler(command, description, flags, handler);
    } catch (error) {
      console.error(`Shelftype: could not register ${command}`, error);
    }
  };

  register(
    "shelftype",
    "Typed objects. Explains the commands and lists the types",
    null,
    () => overview(deps),
  );
  register(
    "shelftype:types",
    "List the object types, their folders and fields",
    {
      format: {
        value: "<text|json>",
        description:
          "Output format (default: text). json gives every type's full schema",
      },
    },
    params => listTypes(deps, params),
  );
  register(
    "shelftype:describe",
    "Show one type's fields, value formats, actions and an example command",
    {
      type: {
        value: "<name>",
        description: "Type name, as listed by shelftype:types",
        required: true,
      },
      format: {
        value: "<text|json>",
        description: "Output format (default: text)",
      },
    },
    params => describe(deps, params),
  );
  register(
    "shelftype:new-type",
    "Start a new type: creates its folder and a starter type.md, and prints the path",
    {
      name: {
        value: "<name>",
        description:
          "The type's name: letters, digits, - and _. Also its tag and its folder's name",
        required: true,
      },
      folder: {
        value: "<path>",
        description:
          "Folder its notes go in, such as objects/books (default: the vault root)",
      },
      filename: {
        value: "<pattern>",
        description:
          'Name of a new note, with {{field}} placeholders (default: "{{title}}"). Each placeholder becomes a required field',
      },
    },
    params => newType(deps, params),
  );
  register(
    "shelftype:check",
    "Report problems in the type definitions: the file and line, what is wrong, and the fix",
    null,
    async () => {
      // Read the files as they are now, not as of the last reload.
      await deps.registry.load();
      return checkReport(
        deps.registry.problems,
        deps.registry.all().map(t => t.name),
        deps.registry.folder,
      );
    },
  );
  register(
    "shelftype:docs",
    "Print the type-definition format: the files of a type, every setting and field type, with examples",
    null,
    () => typeDefinitionDocs,
  );
  // One `new` command per creatable type, and `apply` and `set` per type,
  // kept in step with the definitions.
  const commands = [
    {
      prefix: "shelftype:new:",
      wants: isCreatable,
      describe: newObjectDescription,
      flags: newObjectFlags,
      run: createFromCli,
    },
    {
      prefix: "shelftype:apply:",
      wants: () => true,
      describe: applyObjectDescription,
      flags: applyObjectFlags,
      run: applyFromCli,
    },
    {
      prefix: "shelftype:set:",
      wants: () => true,
      describe: setObjectDescription,
      flags: setObjectFlags,
      run: setFromCli,
    },
  ];
  // What `obsidian help` shows for a command; a change means re-register.
  const registered = new Map<
    string,
    { signature: string; handler: (params: CliData) => Promise<string> }
  >();
  const sync = () => {
    for (const command of commands) {
      const signature = (type: TypeDef) =>
        JSON.stringify([command.describe(type), command.flags(type)]);
      const wanted = new Map(
        deps.registry
          .all()
          .filter(command.wants)
          .map(type => [type.name, type]),
      );
      for (const [id, entry] of registered) {
        if (!id.startsWith(command.prefix)) continue;
        const type = wanted.get(id.slice(command.prefix.length));
        if (type && signature(type) === entry.signature) continue;
        if (unregisterCliHandler(deps.app, id, entry.handler)) {
          registered.delete(id);
        }
      }
      for (const [name, type] of wanted) {
        const id = `${command.prefix}${name}`;
        if (registered.has(id)) continue;
        const handler = (params: CliData) => command.run(deps, name, params);
        register(id, command.describe(type), command.flags(type), handler);
        registered.set(id, { signature: signature(type), handler });
      }
    }
  };
  sync();
  plugin.registerEvent(deps.registry.on("change", sync));
}
