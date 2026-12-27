/**
 * The agent interface: subcommands on the Obsidian CLI.
 *
 *   obsidian shelftype                 what Shelftype is and how to use it
 *   obsidian shelftype:types           list the types
 *   obsidian shelftype:describe        one type in full
 *   obsidian shelftype:new:<type>      create an object, every field a flag
 *                                      (values.<name>, apart from the options);
 *                                      with=<types> makes it other types too
 *   obsidian shelftype:apply:<type>    give an existing note the type
 *   obsidian shelftype:set:<type>      set fields of a note that has the type
 *   obsidian shelftype:refile          rename a note from its fields
 *   obsidian shelftype:get             a note's types, field values and actions
 *   obsidian shelftype:action          run one of a note's actions
 *   obsidian shelftype:list            the notes of a type, with chosen fields
 *   obsidian shelftype:remove-type     take a type off a note
 *   obsidian shelftype:new-type        start a new type definition
 *   obsidian shelftype:check           problems in the type definitions
 *   obsidian shelftype:check-notes     notes whose values do not fit their type
 *   obsidian shelftype:rename-field    rename a field in a type and its notes
 *   obsidian shelftype:fill-defaults   fill in defaults on existing notes
 *   obsidian shelftype:docs            the type-definition format
 *
 * One `new` command per type means `obsidian help` shows each type's real
 * flags. Flags are fixed when a command is registered, so when a definition
 * changes its command is taken back and registered again.
 */
import {
  parseFrontMatterTags,
  type App,
  type CliData,
  type CliFlags,
  type Plugin,
  type TFile,
} from "obsidian";
import { actionApplies, runAction } from "./actions";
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
import { combineTypes } from "./core/compose";
import {
  inputFields,
  isCreatable,
  mergeActions,
  mergeFields,
  type TypeDef,
} from "./core/schema";
import {
  listJson,
  listText,
  objectJson,
  objectText,
  type ObjectRow,
  type ObjectView,
} from "./core/view";
import typeDefinitionDocs from "../docs/type-definitions.md";
import { linkProblemText, type LinkProblem } from "./core/links";
import { valueProblems } from "./core/conformance";
import {
  checkReport,
  formatProblem,
  type NewTypeOptions,
} from "./core/problems";
import { renameField } from "./renameField";
import { parseValue } from "./core/fields";
import { ValueError } from "./core/values";
import type {
  ApplyTypeOptions,
  CreateOptions,
  ObjectService,
  RefileOptions,
} from "./objects";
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
    "  shelftype:new:<type> with=<types>  Create an object that is other types too",
    "  shelftype:apply:<type> path=<note>  Give an existing note a type; fields as for new",
    "  shelftype:set:<type> path=<note>    Set fields of a note of the type; values.<name>= clears one",
    "  shelftype:refile path=<note>    Rename a note from its fields, by its type's filename",
    "  shelftype:get path=<note>       Show a note's types, field values and actions",
    "  shelftype:action path=<note> id=<id>  Run one of a note's actions",
    "  shelftype:list type=<name>      List the notes of a type (fields=a,b to choose columns)",
    "  shelftype:remove-type path=<note> type=<name>  Take a type off a note",
    "  shelftype:new-type name=<name>  Start a new type: writes a starter type.md",
    "  shelftype:check                 Report problems in the type definitions",
    "  shelftype:check-notes [type=<name>]  Report notes whose values do not fit their type",
    "  shelftype:rename-field type=<name> from=<field> to=<field>  Rename a field in a type and its notes",
    "  shelftype:fill-defaults type=<name>  Fill in defaults on notes that have no value for them",
    "  shelftype:docs                  Print the type-definition format",
    "",
    "Run obsidian help <command> for a command's flags.",
    "",
    "Output:",
    "  A command that writes prints the note's path, or a line starting Error: and changes nothing.",
    "  A link to a note without the field's `to` type is an error. A link to a note that does not exist",
    "  is saved, and a line starting Warning: follows the path.",
    "  format=json, where a command takes it, prints JSON for scripts.",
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

/** The type a `type` flag names, or the error to print. */
function typeFlag(deps: Deps, params: CliData, verb: string): TypeDef | string {
  const name = params.type === "true" ? undefined : params.type;
  const type = name ? deps.registry.get(name) : undefined;
  if (type) return type;
  const known = deps.registry
    .all()
    .map(t => t.name)
    .join(", ");
  const types =
    known === "" ? "No types are defined." : `The types are: ${known}.`;
  return fail(
    name
      ? `type: there is no type named "${name}". ${types} If "${name}" has a definition, run shelftype:check to see why it did not load.`
      : `type: give the type to ${verb}, as type=<name>. ${types}`,
  );
}

function describe(deps: Deps, params: CliData): string {
  const type = typeFlag(deps, params, "describe");
  if (typeof type === "string") return type;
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
    const added = typesNamed(deps, params.with);
    // Fields of the added types are values.<name> flags too.
    const combined = combineTypes(type, added);
    const values = fieldValues(combined, params, newObjectFlags(combined));
    refuseWrongTypes(deps.objects.linkProblems(inputFields(combined), values));
    const options: CreateOptions = {};
    if (added.length > 0) options.with = added;
    if (type.periodic && params.date !== undefined) options.date = params.date;
    if (params.content !== undefined) options.content = params.content;
    // A periodic note that exists is given back, as the New command opens it.
    const { file, existed } = await deps.objects.createOrOpen(
      type,
      values,
      options,
    );
    if (params.open !== undefined) {
      await deps.app.workspace.getLeaf(false).openFile(file);
    }
    if (existed) {
      return `${file.path}\nThis ${type.label.toLowerCase()} note already existed, so it was left as it was: no values or content were added.`;
    }
    return withWarnings(
      file.path,
      deps.objects.linkProblems(inputFields(combined), values, file.path),
    );
  } catch (error) {
    const message = (error as Error).message;
    return fail(
      error instanceof ValueError
        ? `${message}\nRun shelftype:describe type=${typeName} for every field's format and an example.`
        : message,
    );
  }
}

/** The types a `with` flag names, as `web` or `web,effort`. */
function typesNamed(deps: Deps, raw: string | undefined): TypeDef[] {
  if (raw === undefined) return [];
  if (raw === "true") {
    throw new ValueError(
      "with: give the other types, as with=<type> or with=<type,type>.",
    );
  }
  return raw
    .split(",")
    .map(name => name.trim())
    .filter(name => name !== "")
    .map(name => {
      const type = deps.registry.get(name);
      if (type) return type;
      throw new ValueError(
        `with: there is no type named "${name}". The types are: ${
          deps.registry
            .all()
            .map(t => t.name)
            .join(", ") || "(none)"
        }.`,
      );
    });
}

/**
 * Refuse links to notes of the wrong type: an agent cannot see a warning
 * before it acts, and a wrong type is almost always a mistaken name. A link
 * to a note that does not exist yet is allowed, with a warning.
 */
function refuseWrongTypes(problems: LinkProblem[]): void {
  const wrong = problems.filter(p => p.kind === "type");
  if (wrong.length === 0) return;
  throw new Error(
    [
      ...wrong.map(linkProblemText),
      wrong.length === 1
        ? "Nothing was changed."
        : `Nothing was changed. Fix all ${wrong.length} links.`,
    ].join("\n"),
  );
}

/** A command's output, then a warning line per link to a missing note. */
function withWarnings(output: string, problems: LinkProblem[]): string {
  const missing = problems.filter(p => p.kind === "missing");
  return [output, ...missing.map(p => `Warning: ${linkProblemText(p)}`)].join(
    "\n",
  );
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
    const location = choice("location", params.location, [
      "rename",
      "move",
      "keep",
    ] as const);
    const problems = deps.objects.linkProblems(
      inputFields(type),
      values,
      file.path,
    );
    refuseWrongTypes(problems);
    await deps.objects.setValues(type, file, values, location);
    if (params.open !== undefined) {
      await deps.app.workspace.getLeaf(false).openFile(file);
    }
    return withWarnings(file.path, problems);
  } catch (error) {
    const message = (error as Error).message;
    return fail(
      error instanceof ValueError
        ? `${message}\nRun shelftype:describe type=${typeName} for every field's format.`
        : message,
    );
  }
}

/** The tags in frontmatter read from disk, without `#`. */
const tagsIn = (frontmatter: Record<string, unknown>) =>
  (parseFrontMatterTags(frontmatter) ?? []).map(t => t.replace(/^#/, ""));

async function getObject(deps: Deps, params: CliData): Promise<string> {
  const file = noteAt(deps, params);
  if (typeof file === "string") return file;
  try {
    const format = choice("format", params.format, ["text", "json"] as const);
    // From disk, so a change made just before shows.
    const values = await deps.objects.readFrontmatter(file);
    const types = deps.objects.typesOf(file);
    const tags = tagsIn(values);
    const view: ObjectView = {
      path: file.path,
      types: types.map(t => t.name),
      fields: mergeFields(types).map(f => ({
        name: f.name,
        label: f.label,
        value: values[f.name],
      })),
      actions: mergeActions(types).map(a => ({
        id: a.id,
        label: a.label,
        applies: actionApplies(a, tags),
      })),
      problems: deps.objects
        .noteLinkProblems(file, values)
        .map(({ field, problem, fix }) => ({ field, problem, fix })),
    };
    return format === "json"
      ? JSON.stringify(objectJson(view), null, 2)
      : objectText(view);
  } catch (error) {
    return fail((error as Error).message);
  }
}

async function actionFromCli(deps: Deps, params: CliData): Promise<string> {
  const file = noteAt(deps, params);
  if (typeof file === "string") return file;
  const actions = mergeActions(deps.objects.typesOf(file));
  const known =
    actions.length === 0
      ? "Its types have no actions."
      : `Its actions are: ${actions.map(a => a.id).join(", ")}.`;
  const id = params.id;
  if (id === undefined || id === "true") {
    return fail(`id: give the action to run, as id=<id>. ${known}`);
  }
  const action = actions.find(a => a.id === id);
  if (!action) {
    return fail(`id: ${file.path} has no action "${id}". ${known}`);
  }
  try {
    const tags = tagsIn(await deps.objects.readFrontmatter(file));
    if (!actionApplies(action, tags)) {
      return `Nothing to do: the "${action.label}" action would not change ${file.path}.`;
    }
    await runAction(deps.app, file, action);
    if (action.do === "set") await deps.objects.renameIfAuto(file);
    return file.path;
  } catch (error) {
    return fail((error as Error).message);
  }
}

function listObjects(deps: Deps, params: CliData): string {
  const type = typeFlag(deps, params, "list");
  if (typeof type === "string") return type;
  try {
    const format = choice("format", params.format, ["text", "json"] as const);
    const all = type.fields.filter(f => f.type !== "tags").map(f => f.name);
    let fields: string[];
    if (params.fields !== undefined && params.fields !== "true") {
      fields = params.fields
        .split(",")
        .map(name => name.trim())
        .filter(name => name !== "");
      const unknown = fields.filter(name => !all.includes(name));
      if (unknown.length > 0) {
        throw new ValueError(
          `fields: the type "${type.name}" has no field ${unknown.map(n => `"${n}"`).join(", ")}. Its fields are: ${all.join(", ") || "(none)"}.`,
        );
      }
    } else {
      // Text shows the form's fields; JSON shows them all.
      fields = format === "json" ? all : type.form;
    }
    const rows: ObjectRow[] = deps.objects
      .notesOf(type)
      .sort((a, b) => a.path.localeCompare(b.path))
      .map(file => ({
        path: file.path,
        values: deps.app.metadataCache.getFileCache(file)?.frontmatter ?? {},
      }));
    return format === "json"
      ? JSON.stringify(listJson(rows, fields), null, 2)
      : listText(rows, fields);
  } catch (error) {
    return fail((error as Error).message);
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
    const problems = deps.objects.linkProblems(
      inputFields(type),
      values,
      file.path,
    );
    refuseWrongTypes(problems);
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
    return withWarnings(result.path, problems);
  } catch (error) {
    const message = (error as Error).message;
    return fail(
      error instanceof ValueError
        ? `${message}\nRun shelftype:describe type=${typeName} for every field's format.`
        : message,
    );
  }
}

async function refileFromCli(deps: Deps, params: CliData): Promise<string> {
  const file = noteAt(deps, params);
  if (typeof file === "string") return file;
  try {
    const location = choice("location", params.location, [
      "rename",
      "move",
    ] as const);
    const dryRun = params["dry-run"] !== undefined;
    const options: RefileOptions = { dryRun };
    if (location) options.location = location;
    const result = await deps.objects.refile(file, options);
    if (!result.changed) {
      return `Nothing to do: ${result.from} already has the name its fields give it.`;
    }
    return dryRun
      ? `Would rename ${result.from} to ${result.path}`
      : `${result.from} -> ${result.path}`;
  } catch (error) {
    return fail((error as Error).message);
  }
}

async function removeType(deps: Deps, params: CliData): Promise<string> {
  const file = noteAt(deps, params);
  if (typeof file === "string") return file;
  if (params.type === undefined || params.type === "true") {
    return fail("type: give the type to take off, as type=<name>.");
  }
  const type = deps.registry.get(params.type);
  if (!type) {
    return fail(
      `type: there is no type named "${params.type}". The types are: ${
        deps.registry
          .all()
          .map(t => t.name)
          .join(", ") || "(none)"
      }.`,
    );
  }
  try {
    const fields = choice("fields", params.fields, ["keep", "remove"] as const);
    const result = await deps.objects.removeType(
      type,
      file,
      fields ? { fields } : {},
    );
    if (result.fields.length === 0) return result.path;
    const names = result.fields.join(", ");
    return [
      result.path,
      fields === "remove"
        ? `Deleted ${names}: only ${type.name} defined ${result.fields.length === 1 ? "it" : "them"}.`
        : `Kept ${names}, which only ${type.name} defined. Run again with fields=remove to delete ${result.fields.length === 1 ? "it" : "them"}.`,
    ].join("\n");
  } catch (error) {
    return fail((error as Error).message);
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

/** Notes whose values do not fit the fields their types define now. */
function checkNotes(deps: Deps, params: CliData): string {
  const only =
    params.type === undefined ? undefined : typeFlag(deps, params, "check");
  if (typeof only === "string") return only;
  const { app, objects } = deps;
  const files = only
    ? objects.notesOf(only)
    : app.vault.getMarkdownFiles().filter(f => objects.typesOf(f).length > 0);
  files.sort((a, b) => a.path.localeCompare(b.path));
  const found: {
    path: string;
    field: string;
    at: string;
    kind: string;
    problem: string;
    fix: string;
  }[] = [];
  for (const file of files) {
    const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    const fields = only ? only.fields : objects.fieldsOf(file);
    const names = new Set(fields.map(f => f.name));
    const problems = [
      ...valueProblems(fields, frontmatter),
      ...objects.linkProblems(fields, frontmatter, file.path),
      ...objects
        .relationProblems(file, frontmatter)
        .filter(p => names.has(p.field)),
    ];
    for (const { field, at, kind, problem, fix } of problems) {
      found.push({ path: file.path, field, at, kind, problem, fix });
    }
  }
  if (params.format === "json") return JSON.stringify(found, null, 2);
  const of = only ? `notes of ${only.name}` : "typed notes";
  if (found.length === 0) {
    return `No problems found in the ${files.length} ${of}.`;
  }
  const notes = new Set(found.map(p => p.path)).size;
  return [
    `${found.length} ${found.length === 1 ? "problem" : "problems"} in ${notes} of the ${files.length} ${of}.`,
    "",
    ...found
      .map(p => formatProblem(p.path, p))
      .join("\n\n")
      .split("\n"),
    "",
    "Fix a value with shelftype:set:<type> or in the note's fields panel. To rename a field across notes, run shelftype:rename-field; to fill in defaults, shelftype:fill-defaults.",
  ].join("\n");
}

/** A required option flag's value, or an error naming the flag. */
function required(params: CliData, name: string, hint: string): string {
  const value = params[name];
  if (value === undefined || value === "true" || value.trim() === "") {
    throw new ValueError(`${name}: give ${hint}, as ${name}=<${hint}>.`);
  }
  return value.trim();
}

const CONFIRM_HINT =
  "Nothing was changed. Run the command again with confirm to make the change.";

async function renameFieldFromCli(
  deps: Deps,
  params: CliData,
): Promise<string> {
  const type = typeFlag(deps, params, "rename a field of");
  if (typeof type === "string") return type;
  try {
    const from = required(params, "from", "the field's name");
    const to = required(params, "to", "the new name");
    const confirm = params.confirm !== undefined;
    const result = await renameField(deps, type, from, to, {
      dryRun: !confirm,
    });
    const count = (n: number, noun: string) =>
      `${n} ${noun}${n === 1 ? "" : "s"}`;
    const lines = [
      `${confirm ? "Renamed" : "Would rename"} "${from}" to "${to}" in ${count(result.notes.length, "note")} and ${count(result.definitions.length, "definition file")}.`,
    ];
    if (result.definitions.length > 0) {
      lines.push(
        "",
        "Definition files:",
        ...result.definitions.map(p => `  ${p}`),
      );
    }
    if (result.notes.length > 0) {
      lines.push("", "Notes:", ...result.notes.map(p => `  ${p}`));
    }
    if (result.references.length > 0) {
      lines.push(
        "",
        `These lines still mention "${from}" and were not changed. Check each one:`,
        ...result.references.map(r => `  ${r.path}:${r.line}  ${r.text}`),
      );
    }
    if (!confirm) lines.push("", CONFIRM_HINT);
    return lines.join("\n");
  } catch (error) {
    return fail((error as Error).message);
  }
}

async function fillDefaultsFromCli(
  deps: Deps,
  params: CliData,
): Promise<string> {
  const type = typeFlag(deps, params, "fill in defaults for");
  if (typeof type === "string") return type;
  try {
    const field =
      params.field === undefined
        ? undefined
        : required(params, "field", "the field's name");
    const confirm = params.confirm !== undefined;
    const changes = await deps.objects.fillDefaults(type, {
      ...(field === undefined ? {} : { field }),
      dryRun: !confirm,
    });
    if (changes.length === 0) {
      return `Nothing to do: every note of ${type.name} has a value for ${field === undefined ? "each field with a default" : field}.`;
    }
    const value = (v: unknown) =>
      typeof v === "string" ? v : JSON.stringify(v);
    return [
      `${confirm ? "Filled in" : "Would fill in"} defaults on ${changes.length} ${changes.length === 1 ? "note" : "notes"}:`,
      ...changes.map(
        c =>
          `  ${c.path}: ${Object.entries(c.values)
            .map(([k, v]) => `${k}=${value(v)}`)
            .join(", ")}`,
      ),
      ...(confirm ? [] : ["", CONFIRM_HINT]),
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
    "shelftype:get",
    "Show a note's types, the values of their fields, and their actions",
    {
      path: {
        value: "<path>",
        description: "The note, as a vault path",
        required: true,
      },
      format: {
        value: "<text|json>",
        description:
          "Output format (default: text). json gives { path, types, fields: { <name>: value or null }, actions: [{ id, label, applies }], problems: [{ field, problem, fix }] }",
      },
    },
    params => getObject(deps, params),
  );
  register(
    "shelftype:action",
    "Run one of a note's actions, as its button in the fields panel does. Prints the note's path",
    {
      path: {
        value: "<path>",
        description: "The note, as a vault path",
        required: true,
      },
      id: {
        value: "<id>",
        description: "The action's ID, as shelftype:get lists it",
        required: true,
      },
    },
    params => actionFromCli(deps, params),
  );
  register(
    "shelftype:refile",
    "Rename a note from its fields, by its primary type's filename pattern. Prints the old and new paths",
    {
      path: {
        value: "<path>",
        description: "The note, as a vault path",
        required: true,
      },
      location: {
        value: "<rename|move>",
        description:
          "rename (default): keep the note's folder. move: into its type's folder",
      },
      "dry-run": {
        description:
          "Print the new path, and check it is free, but rename nothing",
      },
    },
    params => refileFromCli(deps, params),
  );
  register(
    "shelftype:list",
    "List the notes of a type, one row each, with chosen fields",
    {
      type: {
        value: "<name>",
        description: "Type name, as listed by shelftype:types",
        required: true,
      },
      fields: {
        value: "<a,b>",
        description:
          "Fields to show, comma-separated (default: the type's form fields; all of them for json)",
      },
      format: {
        value: "<text|json>",
        description:
          "Output format (default: text, a tab-separated table with a header row). json gives [{ path, values }], with null for a missing value",
      },
    },
    params => listObjects(deps, params),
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
    "shelftype:remove-type",
    "Take a type off a note: its tag, and optionally the fields only it defines. Prints the path",
    {
      path: {
        value: "<path>",
        description: "The note, as a vault path",
        required: true,
      },
      type: {
        value: "<name>",
        description: "The type to take off the note",
        required: true,
      },
      fields: {
        value: "<keep|remove>",
        description:
          "keep (default): leave the values of fields only this type defines. remove: delete them",
      },
    },
    params => removeType(deps, params),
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
    "shelftype:check-notes",
    "Report notes whose values do not fit their type now: required fields with no value, values that are not an option or of the wrong kind, unknown keys in objects, and link problems",
    {
      type: {
        value: "<name>",
        description:
          "Check only this type's notes, against its fields (default: every typed note)",
      },
      format: {
        value: "<text|json>",
        description:
          "Output format (default: text). json gives [{ path, field, at, kind, problem, fix }], where kind is required, option, shape, key, missing, type or relation",
      },
    },
    params => checkNotes(deps, params),
  );
  register(
    "shelftype:rename-field",
    "Rename a field in a type's type.md and in every note of the type. Shows what would change unless given confirm",
    {
      type: {
        value: "<name>",
        description: "The type the field belongs to",
        required: true,
      },
      from: {
        value: "<field>",
        description: "The field's name now",
        required: true,
      },
      to: {
        value: "<field>",
        description: "Its new name",
        required: true,
      },
      confirm: {
        description: "Make the change. Without it, nothing is written",
      },
    },
    params => renameFieldFromCli(deps, params),
  );
  register(
    "shelftype:fill-defaults",
    "Fill in field defaults on notes of a type that have no value for them. Values already there are kept. Shows what would change unless given confirm",
    {
      type: {
        value: "<name>",
        description: "The type whose notes to fill in",
        required: true,
      },
      field: {
        value: "<field>",
        description:
          "Fill in only this field (default: every field with a default)",
      },
      confirm: {
        description: "Make the change. Without it, nothing is written",
      },
    },
    params => fillDefaultsFromCli(deps, params),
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
