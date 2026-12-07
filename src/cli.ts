/**
 * The agent interface: subcommands on the Obsidian CLI.
 *
 *   obsidian shelftype                 what Shelftype is and how to use it
 *   obsidian shelftype:types           list the types
 *   obsidian shelftype:describe        one type in full
 *   obsidian shelftype:new:<type>      create an object, every field a flag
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
  describeTypeJson,
  describeTypeText,
  newObjectDescription,
  newObjectFlags,
} from "./core/describe";
import { inputFields, isCreatable, type TypeDef } from "./core/schema";
import typeDefinitionDocs from "../docs/type-definitions.md";
import { checkReport, type NewTypeOptions } from "./core/problems";
import { parseValue, ValueError } from "./core/values";
import type { ObjectService } from "./objects";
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
    "  shelftype:new:<type>            Create an object; each field is a flag",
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
  const type = deps.registry.get(typeName);
  if (!type) {
    return fail(
      `the type "${typeName}" is no longer defined: its definition was removed or stopped loading. Run shelftype:check to see why, and shelftype:types for the types there are.`,
    );
  }
  try {
    const values: Record<string, unknown> = {};
    for (const field of inputFields(type)) {
      const raw = params[field.name];
      if (raw === undefined) continue;
      if (type.periodic && field.name === "date") continue;
      values[field.name] = parseValue(field, raw);
    }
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
  // One `new` command per creatable type, kept in step with the definitions.
  const registered = new Map<
    string,
    { signature: string; handler: (params: CliData) => Promise<string> }
  >();
  const sync = () => {
    const wanted = new Map(
      deps.registry
        .all()
        .filter(isCreatable)
        .map(type => [type.name, type]),
    );
    for (const [name, entry] of registered) {
      const type = wanted.get(name);
      const signature = type ? commandSignature(type) : "";
      if (signature === entry.signature) continue;
      if (
        unregisterCliHandler(deps.app, `shelftype:new:${name}`, entry.handler)
      ) {
        registered.delete(name);
      }
    }
    for (const [name, type] of wanted) {
      if (registered.has(name)) continue;
      const handler = (params: CliData) => createFromCli(deps, name, params);
      register(
        `shelftype:new:${name}`,
        newObjectDescription(type),
        newObjectFlags(type),
        handler,
      );
      registered.set(name, { signature: commandSignature(type), handler });
    }
  };
  sync();
  plugin.registerEvent(deps.registry.on("change", sync));
}

/** What `obsidian help` shows for a type's command; a change means re-register. */
const commandSignature = (type: TypeDef): string =>
  JSON.stringify([newObjectDescription(type), newObjectFlags(type)]);
