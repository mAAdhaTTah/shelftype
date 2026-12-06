/**
 * The agent interface: subcommands on the Obsidian CLI.
 *
 *   obsidian shelftype                 what Shelftype is and how to use it
 *   obsidian shelftype:types           list the types
 *   obsidian shelftype:describe        one type in full
 *   obsidian shelftype:new:<type>      create an object, every field a flag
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
import { parseValue } from "./core/values";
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
    return `No types defined. Add definition files to ${deps.registry.folder}/`;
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
    return fail(
      name
        ? `no type "${name}". Types: ${known}`
        : `give type=<name>. Types: ${known}`,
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
  if (!type) return fail(`the type "${typeName}" is no longer defined`);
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
