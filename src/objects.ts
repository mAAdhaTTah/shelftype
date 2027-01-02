import {
  App,
  getFrontMatterInfo,
  normalizePath,
  Notice,
  parseFrontMatterTags,
  parseYaml,
  stringifyYaml,
  TAbstractFile,
  TFile,
  TFolder,
} from "obsidian";
import { combineTypes, typeRemoval } from "./core/compose";
import { valueProblems, type ValueProblem } from "./core/conformance";
import { normalizeValue } from "./core/fields";
import {
  linkProblems,
  relationProblems,
  type LinkLookup,
  type LinkProblem,
  type RelationProblem,
} from "./core/links";
import {
  findNeighbours,
  periodStart,
  PERIODS,
  RELATION_PERIOD,
  reusesExisting,
  type MomentFactory,
} from "./core/periodic";
import {
  inputFields,
  isCreatable,
  mergeFields,
  orderTypes,
  type FieldDef,
  type RenameMode,
  type TypeDef,
} from "./core/schema";
import {
  fillFilename,
  fillPlaceholders,
  hasTemplaterTag,
  momentPlaceholders,
  type TemplateContext,
} from "./core/template";
import {
  buildFrontmatter,
  inTypeOrder,
  isEmpty,
  toLink,
  ValueError,
  withTags,
} from "./core/values";
import {
  periodicNotesSettings,
  templaterBusy,
  templaterOverwrite,
} from "./internals";
import type { TypeRegistry } from "./registry";

// The app's moment. Obsidian's typed export of it is not callable under
// this TypeScript configuration; the global is.
const moment = window.moment;
type Moment = ReturnType<typeof window.moment>;
type Values = Record<string, unknown>;

export class ObjectExistsError extends Error {
  constructor(
    readonly path: string,
    outcome = "so nothing was created",
  ) {
    super(
      `A note already exists at ${path}, ${outcome}. Change the values that make up its name, or edit that note instead.`,
    );
  }
}

/** How `applyType` treats a note that already exists. See the API docs. */
export interface ApplyTypeOptions {
  /** Field values, with the JSON shape the frontmatter takes. */
  values?: Values;
  /** "overwrite": given values replace existing keys. "fill-empty": they only fill empty keys. */
  frontmatter?: "overwrite" | "fill-empty";
  /** "template": add the type's body template when the body is empty. */
  body?: "template" | "keep";
  /** "move": the type's folder and filename. "rename": the filename only. */
  location?: "move" | "rename" | "keep";
  /** Run Templater tags in the body template that was added. */
  templater?: boolean;
}

export interface ApplyTypeResult {
  /** Where the note is now. */
  path: string;
  /** Set when a form was shown and cancelled: the note was left untouched. */
  cancelled?: true;
}

/** Where renaming a note from its fields puts it. */
export type RenameLocation = "rename" | "move";

export interface RefileOptions {
  /** "rename" (default): keep the note's folder. "move": the type's folder. */
  location?: RenameLocation;
  /** Work out the new path and check it is free, but change nothing. */
  dryRun?: boolean;
}

export interface RefileResult {
  /** Where the note was. */
  from: string;
  /** Where it is now, or would be on a dry run. */
  path: string;
  /** False when the note already had the name its fields give it. */
  changed: boolean;
}

export interface CreateOptions {
  /** Periodic types: any date in the period. Defaults to today. */
  date?: string;
  /** Markdown added after the body template. */
  content?: string;
  /**
   * Other types the note is created as too. They add their tags, fields and
   * defaults; the path and body come from the type being created.
   */
  with?: TypeDef[];
}

/** How `removeType` treats the fields only the removed type defines. */
export interface RemoveTypeOptions {
  /** "keep": leave their values in the note. "remove": delete them. */
  fields?: "keep" | "remove";
}

export interface RemoveTypeResult {
  path: string;
  /**
   * The keys with a value that only the removed type defined: deleted with
   * `fields: "remove"`, otherwise left in the note.
   */
  fields: string[];
}

const momentFactory = moment as unknown as MomentFactory;

// Obsidian installers before Electron 35 (the 1.9 installers of mid-2025)
// have no Symbol.dispose. A higher minAppVersion can't exclude them: it checks
// the app, which updates itself, while Electron only changes when the user
// downloads a new installer. Fill in the symbol esbuild's lowered `using`
// falls back to, so claims still dispose there.
(Symbol as { dispose?: symbol }).dispose ??= Symbol.for("Symbol.dispose");

/** Everything Shelftype does to notes: resolve their types, create, apply. */
export class ObjectService {
  /** Paths apply-on-create leaves alone, with how many claims hold each. */
  private creating = new Map<string, number>();
  /** New notes apply-on-create is waiting on, by path; a claim cancels. */
  private waiting = new Map<string, { claimed: boolean }>();

  constructor(
    private app: App,
    private registry: TypeRegistry,
  ) {}

  /** Where a type's notes live. Periodic Notes decides for periodic types. */
  folderOf(type: TypeDef): string {
    const folder =
      (type.periodic &&
        periodicNotesSettings(this.app, type.periodic)?.folder) ||
      type.folder;
    return normalizePath(folder).replace(/^\/$/, "");
  }

  /** The filename format of a periodic type. */
  formatOf(type: TypeDef & { periodic: NonNullable<TypeDef["periodic"]> }) {
    return (
      periodicNotesSettings(this.app, type.periodic)?.format ||
      PERIODS[type.periodic].format
    );
  }

  /** The tags in a note's frontmatter, without `#`. */
  tagsOf(file: TFile): string[] {
    const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
    return (parseFrontMatterTags(frontmatter) ?? []).map(t =>
      t.replace(/^#/, ""),
    );
  }

  /**
   * The types a note carries, in resolution order: primary first. See
   * `orderTypes`.
   */
  typesOf(file: TFile): TypeDef[] {
    if (this.registry.owns(file)) return [];
    const tags = this.tagsOf(file);
    if (tags.length === 0) return [];
    return orderTypes(
      this.registry.all().map(type => ({ type, folder: this.folderOf(type) })),
      file.path,
      tags,
    );
  }

  /** The merged fields of a note. */
  fieldsOf(file: TFile): FieldDef[] {
    return mergeFields(this.typesOf(file));
  }

  /** Notes carrying a type's tag, for link suggestions. */
  notesOf(type: TypeDef): TFile[] {
    return this.app.vault
      .getMarkdownFiles()
      .filter(f => !this.registry.owns(f) && this.tagsOf(f).includes(type.tag));
  }

  /**
   * How links in a note at `sourcePath` resolve, for checking them. Links
   * resolve as Obsidian resolves them; a creation dialog has no note yet,
   * so its links resolve from the vault root.
   */
  linkLookup(sourcePath = ""): LinkLookup {
    return {
      resolve: target => {
        const file = this.app.metadataCache.getFirstLinkpathDest(
          target,
          sourcePath,
        );
        return file ? { tags: this.tagsOf(file) } : undefined;
      },
      type: name => this.registry.get(name),
    };
  }

  /** The problems with the links in some of a note's values. */
  linkProblems(
    fields: FieldDef[],
    values: Values,
    sourcePath = "",
  ): LinkProblem[] {
    const lookup = this.linkLookup(sourcePath);
    return fields.flatMap(f => linkProblems(f, values[f.name], lookup));
  }

  /**
   * What Shelftype would set a note's computed links (`relation`) to now,
   * by field name. A note whose name is not a period of its type has none.
   */
  expectedRelations(file: TFile): Values {
    const out: Values = {};
    for (const type of this.typesOf(file)) {
      if (!type.periodic) continue;
      const date = this.periodFromName(type, file);
      if (!date) continue;
      const { values } = this.relations(type, file.path, date);
      for (const field of type.fields) {
        if (field.relation && !(field.name in out)) {
          out[field.name] = values[field.name];
        }
      }
    }
    return out;
  }

  /** The computed links of a note that are not what Shelftype would set. */
  relationProblems(file: TFile, frontmatter: Values): RelationProblem[] {
    const fields = mergeFields(this.typesOf(file));
    if (!fields.some(f => f.relation)) return [];
    return relationProblems(fields, frontmatter, this.expectedRelations(file));
  }

  /** Every problem with a note's links, from frontmatter as given. */
  noteLinkProblems(file: TFile, frontmatter: Values): LinkProblem[] {
    return [
      ...this.linkProblems(this.fieldsOf(file), frontmatter, file.path),
      ...this.relationProblems(file, frontmatter),
    ];
  }

  /**
   * What is wrong with a note's values as its types define them now: a
   * required field with no value, a select value that is not an option, a
   * value of another shape, an unknown key in an object.
   */
  noteValueProblems(file: TFile, frontmatter: Values): ValueProblem[] {
    // The number editor shows range and step errors beside the input.
    // Keep reporting malformed values that the input cannot display.
    return valueProblems(
      this.fieldsOf(file),
      frontmatter,
      (field, value) =>
        field.type === "number" &&
        (typeof value === "number" || typeof value === "string") &&
        Number.isFinite(Number(value)),
    );
  }

  /**
   * The defaults of a note's empty fields, worked out as they would be for
   * a new note: `{{title}}` is the note's name, `{{date}}` its period on a
   * periodic type and today otherwise, and other placeholders read the
   * note's values. A default that does not resolve to a fitting value is
   * left out. Fields come from all the note's types, or only `only`'s.
   */
  defaultsFor(file: TFile, frontmatter: Values, only?: TypeDef): Values {
    const out: Values = {};
    const seen = new Set<string>();
    // An empty key, such as a blank `date:`, would hide the built-in
    // placeholder of the same name.
    const known = Object.fromEntries(
      Object.entries(frontmatter).filter(([, v]) => !isEmpty(v)),
    );
    for (const type of only ? [only] : this.typesOf(file)) {
      const date = this.periodFromName(type, file) ?? moment();
      for (const field of inputFields(type)) {
        if (seen.has(field.name)) continue;
        seen.add(field.name);
        if (!isEmpty(frontmatter[field.name])) continue;
        if (field.default === undefined) continue;
        const raw =
          typeof field.default === "string"
            ? fillPlaceholders(
                field.default,
                this.context(type, known, date, file.basename),
              )
            : field.default;
        try {
          const value = normalizeValue(field, raw);
          if (!isEmpty(value)) out[field.name] = value;
        } catch {
          // Not a value of the field's kind: nothing to fill in.
        }
      }
    }
    return out;
  }

  /**
   * Fill in the defaults of empty fields on every note of a type, or of one
   * field. Values already there are never changed. With `dryRun`, work out
   * what would be filled and change nothing.
   */
  async fillDefaults(
    type: TypeDef,
    options: { field?: string; dryRun?: boolean } = {},
  ): Promise<{ path: string; values: Values }[]> {
    const withDefault = inputFields(type).filter(f => f.default !== undefined);
    if (options.field !== undefined) {
      const field = this.inputField(type, options.field);
      if (field.default === undefined) {
        throw new ValueError(
          `${field.name}: this field has no default, so there is nothing to fill in. Fields of "${type.name}" with a default: ${withDefault.map(f => f.name).join(", ") || "(none)"}.`,
        );
      }
    } else if (withDefault.length === 0) {
      throw new ValueError(
        `None of the fields of "${type.name}" has a default, so there is nothing to fill in. Give a field "default:" in its type.md first.`,
      );
    }
    const changes: { path: string; values: Values }[] = [];
    for (const file of this.notesOf(type)) {
      const values = this.defaultsFor(
        file,
        await this.readFrontmatter(file),
        type,
      );
      if (options.field !== undefined) {
        for (const name of Object.keys(values)) {
          if (name !== options.field) delete values[name];
        }
      }
      if (Object.keys(values).length > 0) {
        changes.push({ path: file.path, values });
      }
    }
    changes.sort((a, b) => a.path.localeCompare(b.path));
    if (options.dryRun) return changes;
    for (const change of changes) {
      const file = this.app.vault.getFileByPath(change.path);
      if (!file) continue;
      await this.app.fileManager.processFrontMatter(
        file,
        (frontmatter: Values) => {
          for (const [name, value] of Object.entries(change.values)) {
            if (isEmpty(frontmatter[name])) frontmatter[name] = value;
          }
        },
      );
    }
    return changes;
  }

  /** The first day of the period a periodic note's name gives. */
  private periodFromName(type: TypeDef, file: TFile): Moment | undefined {
    if (!type.periodic) return undefined;
    const format = this.formatOf({ ...type, periodic: type.periodic });
    const date = moment(this.periodicName(type, file), format, true);
    return date.isValid() ? date : undefined;
  }

  /** The type that claims new notes in a folder, if any. */
  typeForNewNote(file: TFile): TypeDef | undefined {
    const parent = file.parent?.path.replace(/^\/$/, "") ?? "";
    let best: { type: TypeDef; depth: number } | undefined;
    for (const type of this.registry.all()) {
      if (!isCreatable(type)) continue;
      const folder = this.folderOf(type);
      if (folder === "") continue;
      // A periodic format may nest notes in dated subfolders.
      const inside = type.periodic
        ? `${parent}/`.startsWith(`${folder}/`)
        : parent === folder;
      const depth = folder.split("/").length;
      if (inside && (!best || depth > best.depth)) best = { type, depth };
    }
    return best?.type;
  }

  /** The note's name as a periodic format sees it: path within the folder. */
  private periodicName(type: TypeDef, file: TFile | string): string {
    const path = typeof file === "string" ? file : file.path;
    const folder = this.folderOf(type);
    return path
      .slice(folder === "" ? 0 : folder.length + 1)
      .replace(/\.md$/, "");
  }

  private context(
    type: TypeDef,
    values: Values,
    date: Moment,
    title?: string,
  ): TemplateContext {
    const ctx: TemplateContext = {
      values,
      type: type.name,
      date,
      now: moment(),
    };
    if (title !== undefined) ctx.title = title;
    return ctx;
  }

  /** Fill in defaults for fields that were not given. */
  private withDefaults(
    type: TypeDef,
    given: Values,
    date: Moment,
    title?: string,
  ): Values {
    const values: Values = {};
    for (const field of inputFields(type)) {
      let value = given[field.name];
      if (isEmpty(value) && field.default !== undefined) {
        value =
          typeof field.default === "string"
            ? fillPlaceholders(
                field.default,
                this.context(type, given, date, title),
              )
            : field.default;
        try {
          value = normalizeValue(field, value);
        } catch (error) {
          // A default still waiting on the title is filled on a later pass.
          if (title !== undefined) throw error;
          value = undefined;
        }
      }
      if (!isEmpty(value)) values[field.name] = value;
    }
    return values;
  }

  /** Values of the fields Shelftype computes from the note's period. */
  private relations(
    type: TypeDef,
    path: string,
    date: Moment,
  ): { values: Values; previous?: TFile; next?: TFile } {
    if (!type.periodic) return { values: {} };
    const format = this.formatOf({ ...type, periodic: type.periodic });
    const folder = this.folderOf(type);
    const name = this.periodicName(type, path);
    const siblings = new Map<string, TFile>();
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (folder === "" || file.path.startsWith(`${folder}/`)) {
        siblings.set(this.periodicName(type, file), file);
      }
    }
    const near = findNeighbours(momentFactory, name, siblings.keys(), format);
    const previous = near.previous ? siblings.get(near.previous) : undefined;
    const next = near.next ? siblings.get(near.next) : undefined;
    const values: Values = {};
    for (const field of type.fields) {
      if (field.relation === "previous" && previous) {
        values[field.name] = toLink(previous.basename);
      } else if (field.relation === "next" && next) {
        values[field.name] = toLink(next.basename);
      } else if (field.relation) {
        const target = RELATION_PERIOD[field.relation];
        if (!target) continue;
        const targetFormat =
          periodicNotesSettings(this.app, target)?.format ||
          PERIODS[target].format;
        // Link by basename, as the vault does, even if the format nests.
        const linked = date.format(targetFormat).split("/").pop() ?? "";
        values[field.name] = toLink(linked);
      }
    }
    const out: { values: Values; previous?: TFile; next?: TFile } = { values };
    if (previous) out.previous = previous;
    if (next) out.next = next;
    return out;
  }

  private render(
    type: TypeDef,
    values: Values,
    ctx: TemplateContext,
    extra?: string,
  ): string {
    const frontmatter = buildFrontmatter(type, values);
    let body = fillPlaceholders(type.template, ctx);
    if (extra && extra.trim() !== "") {
      body = body === "" ? extra.trim() : `${body}\n\n${extra.trim()}`;
    }
    return `---\n${stringifyYaml(frontmatter)}---\n${body === "" ? "" : `\n${body}\n`}`;
  }

  /** A note's name from a type's filename pattern. Never empty. */
  private filenameFor(type: TypeDef, values: Values, date: Moment): string {
    const name = fillFilename(type.filename, this.context(type, values, date));
    if (name === "") {
      throw new ValueError(
        `The note's name came out empty from the filename pattern "${type.filename}". Give a value for the fields the pattern uses.`,
      );
    }
    return name;
  }

  /** A note's path with a new name: in place, or in the type's folder. */
  private pathIn(
    type: TypeDef,
    file: TFile,
    name: string,
    location: RenameLocation,
  ): string {
    const folder =
      location === "move"
        ? this.folderOf(type)
        : (file.parent?.path ?? "").replace(/^\/$/, "");
    return normalizePath(folder === "" ? `${name}.md` : `${folder}/${name}.md`);
  }

  /**
   * The type whose filename names a note: its primary type. An error says
   * why a note's name cannot be worked out from its fields.
   */
  private namingType(file: TFile): TypeDef {
    const type = this.typesOf(file)[0];
    if (!type) {
      throw new ValueError(
        `${file.path}: the note has no type, so no filename pattern names it. Give it a type first, with shelftype:apply:<type> or applyType.`,
      );
    }
    if (type.periodic) {
      throw new ValueError(
        `${file.path}: Periodic Notes names ${type.label.toLowerCase()} notes by their date, so Shelftype leaves the name alone.`,
      );
    }
    if (!isCreatable(type)) {
      throw new ValueError(
        `${file.path}: its type "${type.name}" is a mixin, which has no filename, so nothing names the note.`,
      );
    }
    const moments = momentPlaceholders(
      type.filename,
      type.fields.map(f => f.name),
    );
    if (moments.length > 0) {
      throw new ValueError(
        `${file.path}: the ${type.label.toLowerCase()} filename "${type.filename}" uses ${moments.map(m => `{{${m}}}`).join(" and ")}, the moment a note was made, so its name cannot be worked out again from its fields. Rename it by hand.`,
      );
    }
    return type;
  }

  /** Where a note's fields say it belongs, from the values given. */
  private namedPath(
    type: TypeDef,
    file: TFile,
    values: Values,
    location: RenameLocation,
  ): string {
    const own: Values = {};
    for (const field of inputFields(type)) {
      if (!isEmpty(values[field.name])) own[field.name] = values[field.name];
    }
    return this.pathIn(
      type,
      file,
      this.filenameFor(type, own, moment()),
      location,
    );
  }

  /** Whether a note other than this one is at the path. */
  private taken(path: string, file: TFile): boolean {
    const other = this.app.vault.getAbstractFileByPath(path);
    return other !== null && other !== file;
  }

  /**
   * For the fields panel: the name a note's fields give it, when that is
   * not the name it has, read from the metadata cache. Undefined when the
   * name is current or cannot be worked out.
   */
  renameTarget(
    file: TFile,
  ): { path: string; taken: boolean; mode: RenameMode } | undefined {
    try {
      const type = this.namingType(file);
      const values =
        this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
      const path = this.namedPath(type, file, values, "rename");
      if (path === file.path) return undefined;
      return { path, taken: this.taken(path, file), mode: type.rename };
    } catch (error) {
      if (error instanceof ValueError) return undefined;
      throw error;
    }
  }

  /**
   * Rename a note from its fields, by its primary type's filename pattern.
   * Fails, changing nothing, when the name cannot be worked out or another
   * note has it. Obsidian updates links to the note as its settings say.
   */
  async refile(
    file: TFile,
    options: RefileOptions = {},
  ): Promise<RefileResult> {
    const type = this.namingType(file);
    const values = await this.readFrontmatter(file);
    const target = this.namedPath(
      type,
      file,
      values,
      options.location ?? "rename",
    );
    const from = file.path;
    if (target === from) return { from, path: from, changed: false };
    if (this.taken(target, file)) {
      throw new ObjectExistsError(target, "so the note was not renamed");
    }
    if (!options.dryRun) await this.moveTo(file, target);
    return { from, path: target, changed: true };
  }

  /**
   * After an edit: rename the note if its primary type says `rename: auto`.
   * A note whose name cannot be worked out is left alone; a name another
   * note has is an error.
   */
  async renameIfAuto(file: TFile): Promise<RefileResult | undefined> {
    if (this.typesOf(file)[0]?.rename !== "auto") return undefined;
    try {
      return await this.refile(file);
    } catch (error) {
      if (error instanceof ValueError) return undefined;
      throw error;
    }
  }

  private async moveTo(file: TFile, target: string): Promise<void> {
    await this.ensureFolder(target);
    await this.app.fileManager.renameFile(file, target);
  }

  private checkRequired(type: TypeDef, values: Values): void {
    const missing = inputFields(type)
      .filter(f => f.required && isEmpty(values[f.name]))
      .map(f => f.name);
    if (missing.length > 0) {
      throw new ValueError(
        `${missing.join(", ")}: ${missing.length === 1 ? "this required field has" : "these required fields have"} no value. Give ${missing.length === 1 ? "it" : "each"} one.`,
      );
    }
  }

  /**
   * Create an object. `given` holds typed values for input fields; anything
   * left out takes the field's default.
   */
  async create(
    primary: TypeDef,
    given: Values,
    options: CreateOptions = {},
  ): Promise<TFile> {
    this.checkCreatable(primary);
    // One type standing for all of them: the primary's path and body, every
    // type's tags and fields.
    const type = combineTypes(primary, options.with ?? []);
    const folder = this.folderOf(type);
    let date = moment();
    let name: string;
    let values: Values;
    if (type.periodic) {
      date =
        options.date === undefined
          ? date.startOf(PERIODS[type.periodic].unit as "day")
          : (periodStart(momentFactory, options.date, type.periodic) as Moment);
      name = date.format(this.formatOf({ ...type, periodic: type.periodic }));
      const { date: _date, ...rest } = given;
      given = rest;
      values = given;
    } else {
      values = this.withDefaults(type, given, date);
      name = this.filenameFor(type, values, date);
    }
    const path = normalizePath(`${folder}/${name}.md`);
    const title = path.split("/").pop()?.replace(/\.md$/, "") ?? name;
    values = this.withDefaults(type, given, date, title);
    this.checkRequired(type, values);
    if (this.app.vault.getAbstractFileByPath(path)) {
      throw new ObjectExistsError(path);
    }

    const related = this.relations(type, path, date);
    Object.assign(values, related.values);
    const content = this.render(
      type,
      values,
      this.context(type, values, date, title),
      options.content,
    );
    await this.ensureFolder(path);
    let file: TFile;
    {
      using claim = this.claim(path);
      file = await this.app.vault.create(path, content);
    }
    await this.afterWrite(type, file, content, related);
    return file;
  }

  /**
   * Create an object, or, when it is a periodic note made as its type alone
   * and its note exists, give back that note untouched: `given` and
   * `options.content` are not used then. Any other name collision is an
   * `ObjectExistsError`, as `create` throws.
   */
  async createOrOpen(
    primary: TypeDef,
    given: Values,
    options: CreateOptions = {},
  ): Promise<{ file: TFile; existed: boolean }> {
    try {
      return {
        file: await this.create(primary, given, options),
        existed: false,
      };
    } catch (error) {
      if (
        !(error instanceof ObjectExistsError) ||
        !reusesExisting(primary, options.with ?? [])
      ) {
        throw error;
      }
      const existing = this.app.vault.getAbstractFileByPath(error.path);
      if (!(existing instanceof TFile)) throw error;
      return { file: existing, existed: true };
    }
  }

  /** An error unless notes can be created as the type on its own. */
  checkCreatable(type: TypeDef): void {
    if (isCreatable(type)) return;
    throw new ValueError(
      `The type "${type.name}" has no "filename", so it cannot be created on its own: it is a mixin. Add it to an existing note with the "Add a type to this note" command, create the note as another type with it added, or give it a "filename:" in its type.md.`,
    );
  }

  /**
   * Give an empty note its type: frontmatter, body template and period
   * links. Returns false if the note turned out not to be empty.
   */
  async apply(type: TypeDef, file: TFile): Promise<boolean> {
    let date = moment();
    if (type.periodic) {
      const format = this.formatOf({ ...type, periodic: type.periodic });
      date = moment(this.periodicName(type, file), format, true);
      // Not a note of this period: leave it alone.
      if (!date.isValid()) return false;
    }
    const values = this.withDefaults(type, {}, date, file.basename);
    const related = this.relations(type, file.path, date);
    Object.assign(values, related.values);
    const content = this.render(
      type,
      values,
      this.context(type, values, date, file.basename),
    );
    let applied = false;
    await this.app.vault.process(file, current => {
      applied = current.trim() === "";
      return applied ? content : current;
    });
    if (applied) await this.afterWrite(type, file, content, related);
    return applied;
  }

  /**
   * Keep apply-on-create off a note while something else fills it in, such
   * as a form open on it. Hold it with `using`. Claims nest: the path stays
   * claimed until every claim on it is disposed. A claim also cancels
   * apply-on-create for a new note at the path that is still waiting to be
   * filled, so it stays cancelled after the claim is released.
   */
  claim(path: string): Disposable {
    this.creating.set(path, (this.creating.get(path) ?? 0) + 1);
    const waiting = this.waiting.get(path);
    if (waiting) waiting.claimed = true;
    let released = false;
    return {
      [Symbol.dispose]: () => {
        if (released) return;
        released = true;
        const count = (this.creating.get(path) ?? 1) - 1;
        if (count > 0) this.creating.set(path, count);
        else this.creating.delete(path);
      },
    };
  }

  /**
   * Give a note that already exists a type: values, defaults and tags in its
   * frontmatter, the body template, and the type's folder and name. Every
   * check runs before anything is written, so a failure leaves the note as
   * it was: the note is claimed until the call settles, so apply-on-create
   * cannot fill a new empty note behind a failed call.
   */
  async applyType(
    type: TypeDef,
    file: TFile,
    options: ApplyTypeOptions = {},
  ): Promise<ApplyTypeResult> {
    using claim = this.claim(file.path);
    const overwrite = (options.frontmatter ?? "overwrite") === "overwrite";
    const addBody = (options.body ?? "template") === "template";
    const location = options.location ?? (isCreatable(type) ? "move" : "keep");
    const templater = options.templater ?? true;
    if (location !== "keep" && !isCreatable(type)) {
      throw new ValueError(
        `location: the type "${type.name}" has no "filename", so it cannot name or place a note: it is a mixin. Use location "keep".`,
      );
    }
    const given = this.checkGiven(type, options.values ?? {});
    const existing = this.frontmatterOf(await this.app.vault.read(file), file);

    let date = moment();
    let format = "";
    if (type.periodic) {
      format = this.formatOf({ ...type, periodic: type.periodic });
      date = this.periodOf(type, file, given, existing, format);
    }

    // The values the note ends up with: given ones win over what it has
    // unless only empty keys are filled; defaults fill what is still empty.
    const base: Values = {};
    for (const field of inputFields(type)) {
      const have = existing[field.name];
      const want = given[field.name];
      const value =
        isEmpty(want) || (!overwrite && !isEmpty(have)) ? have : want;
      if (!isEmpty(value)) base[field.name] = value;
    }

    let target = file.path;
    if (location !== "keep") {
      let name: string;
      if (type.periodic) {
        name = date.format(format);
      } else {
        name = this.filenameFor(
          type,
          this.withDefaults(type, base, date),
          date,
        );
      }
      target = this.pathIn(type, file, name, location);
    }
    const title =
      target.split("/").pop()?.replace(/\.md$/, "") ?? file.basename;
    const values = this.withDefaults(type, base, date, title);
    this.checkRequired(type, values);
    if (target !== file.path && this.app.vault.getAbstractFileByPath(target)) {
      throw new ObjectExistsError(target, "so nothing was changed");
    }

    const related = this.relations(type, target, date);
    const ctx = this.context(type, values, date, title);
    let added = "";
    await this.app.vault.process(file, current => {
      // Merge into the note as it is now: apply-on-create may have written
      // its defaults since it was read.
      const info = getFrontMatterInfo(current);
      const frontmatter = info.exists ? this.frontmatterOf(current, file) : {};
      const set = (name: string, value: unknown, force: boolean) => {
        if (!isEmpty(value) && (force || isEmpty(frontmatter[name]))) {
          frontmatter[name] = value;
        }
      };
      for (const field of inputFields(type)) {
        set(field.name, values[field.name], overwrite && field.name in given);
      }
      for (const [name, value] of Object.entries(related.values)) {
        set(name, value, false);
      }
      frontmatter.tags = withTags(frontmatter.tags, [...type.tags, type.tag]);

      let body = info.exists ? current.slice(info.contentStart) : current;
      if (addBody && body.trim() === "" && type.template !== "") {
        added = fillPlaceholders(type.template, ctx);
        body = `\n${added}\n`;
      }
      return `---\n${stringifyYaml(inTypeOrder(type, frontmatter))}---\n${body}`;
    });

    if (target !== file.path) await this.moveTo(file, target);
    await this.afterWrite(type, file, templater ? added : "", related);
    return { path: file.path };
  }

  /** Check given values against the type's fields and tidy them. */
  checkGiven(type: TypeDef, given: Values): Values {
    const out: Values = {};
    for (const [name, value] of Object.entries(given)) {
      const normalized = normalizeValue(this.inputField(type, name), value);
      if (!isEmpty(normalized)) out[name] = normalized;
    }
    return out;
  }

  /** The input field a value is given for, or an error naming the fields. */
  private inputField(type: TypeDef, name: string): FieldDef {
    const inputs = inputFields(type);
    const field = inputs.find(f => f.name === name);
    if (field) return field;
    const computed = type.fields.some(f => f.name === name);
    throw new ValueError(
      computed
        ? `${name}: Shelftype fills this field itself, so it cannot be given.`
        : `${name}: the type "${type.name}" has no such field. Its fields are: ${inputs.map(f => f.name).join(", ") || "(none)"}.`,
    );
  }

  /**
   * Set some fields of a note that has the type, and nothing else: no
   * defaults, tags or body. An empty value removes the field's key. The
   * note is renamed from its fields when `location` asks for it, or when
   * none is given and its primary type has `rename: auto`. Every value,
   * and the new name, is checked before anything is written.
   */
  async setValues(
    type: TypeDef,
    file: TFile,
    given: Values,
    location?: RenameLocation | "keep",
  ): Promise<void> {
    if (!this.typesOf(file).includes(type)) {
      throw new ValueError(
        `${file.path}: the note does not have the type "${type.name}": its tags do not include "${type.tag}". Give it the type first, with shelftype:apply:${type.name} or applyType.`,
      );
    }
    if (Object.keys(given).length === 0) {
      throw new ValueError(
        `Give at least one field to set. The type "${type.name}" has: ${inputFields(
          type,
        )
          .map(f => f.name)
          .join(", ")}.`,
      );
    }
    const values: Values = {};
    for (const [name, value] of Object.entries(given)) {
      const field = this.inputField(type, name);
      const normalized = normalizeValue(field, value);
      if (isEmpty(normalized) && field.required) {
        throw new ValueError(
          `${name}: this field is required, so it cannot be cleared. Give it a value instead.`,
        );
      }
      values[name] = normalized;
    }
    // Fail on frontmatter Obsidian would rewrite before touching it.
    const existing = this.frontmatterOf(await this.app.vault.read(file), file);
    const target = this.renameAfterSet(file, existing, values, location);
    if (target !== undefined && this.taken(target, file)) {
      throw new ObjectExistsError(target, "so nothing was changed");
    }
    await this.setFields(file, values);
    if (target !== undefined && target !== file.path) {
      await this.moveTo(file, target);
    }
  }

  /**
   * Where `setValues` puts the note: renamed when asked to, or when its
   * primary type says `rename: auto` and no location was given.
   */
  private renameAfterSet(
    file: TFile,
    existing: Values,
    values: Values,
    location: RenameLocation | "keep" | undefined,
  ): string | undefined {
    if (location === "keep") return undefined;
    const merged: Values = { ...existing };
    for (const [name, value] of Object.entries(values)) {
      if (isEmpty(value)) delete merged[name];
      else merged[name] = value;
    }
    try {
      const type = this.namingType(file);
      if (location === undefined && type.rename !== "auto") return undefined;
      return this.namedPath(type, file, merged, location ?? "rename");
    } catch (error) {
      // Asked for, a rename that cannot be done is an error. Automatic, it
      // is skipped.
      if (location === undefined && error instanceof ValueError) {
        return undefined;
      }
      throw error;
    }
  }

  /** A note's frontmatter as it is on disk, ahead of the metadata cache. */
  async readFrontmatter(file: TFile): Promise<Values> {
    return this.frontmatterOf(await this.app.vault.read(file), file);
  }

  /** A note's frontmatter as an object; empty when it has none. */
  private frontmatterOf(content: string, file: TFile): Values {
    const info = getFrontMatterInfo(content);
    if (!info.exists) return {};
    let parsed: unknown;
    try {
      parsed = parseYaml(info.frontmatter);
    } catch (error) {
      throw new ValueError(
        `${file.path}: its frontmatter is not valid YAML (${(error as Error).message}), so nothing was changed. Fix the frontmatter first.`,
      );
    }
    if (parsed === null || parsed === undefined) return {};
    if (typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new ValueError(
        `${file.path}: its frontmatter is not a set of keys, so nothing was changed. Fix the frontmatter first.`,
      );
    }
    return parsed as Values;
  }

  /** The period a note belongs to: a given date, its date, or its name. */
  private periodOf(
    type: TypeDef,
    file: TFile,
    given: Values,
    existing: Values,
    format: string,
  ): Moment {
    const periodic = type.periodic!;
    const folder = this.folderOf(type);
    const named =
      folder === "" || file.path.startsWith(`${folder}/`)
        ? moment(this.periodicName(type, file), format, true)
        : undefined;
    for (const candidate of [given.date, existing.date]) {
      if (typeof candidate !== "string") continue;
      const date = moment(candidate, "YYYY-MM-DD", true);
      if (date.isValid()) {
        return date.startOf(PERIODS[periodic].unit as "day");
      }
    }
    if (named?.isValid()) return named;
    throw new ValueError(
      `date: ${file.basename} is not named for a ${periodic} period. Give a date in the period as YYYY-MM-DD.`,
    );
  }

  /**
   * Called for every new file. Applies a type to an empty note in its folder.
   * Call it from the create event: it must start waiting before Obsidian
   * reads the note.
   */
  async onFileCreated(file: TFile): Promise<void> {
    if (file.extension !== "md" || this.registry.owns(file)) return;
    const path = file.path;
    if (this.creating.has(path)) return;
    if (!this.typeForNewNote(file)) return;
    // Let whoever created the file claim it or start filling it. Obsidian
    // creates the note, then reads it; a caller that awaits the create and
    // then claims the note does so before the read. This waits on an event
    // rather than a timer, which a background window would hold back.
    const waiting = { claimed: false };
    this.waiting.set(path, waiting);
    try {
      await this.nextRead(file);
    } finally {
      if (this.waiting.get(path) === waiting) this.waiting.delete(path);
    }
    if (waiting.claimed || this.creating.has(path)) return;
    if (this.app.vault.getAbstractFileByPath(path) !== file) return;
    const type = this.typeForNewNote(file);
    if (!type) return;
    let content: string;
    try {
      content = await this.app.vault.read(file);
    } catch (error) {
      // Deleted while its creator was still at it: nothing to fill.
      const gone =
        (error as { code?: unknown }).code === "ENOENT" ||
        !this.app.vault.getAbstractFileByPath(path);
      if (gone) return;
      throw error;
    }
    if (content.trim() !== "") return;
    try {
      await this.apply(type, file);
    } catch (error) {
      console.error("Shelftype: could not apply type", error);
      new Notice(
        `Shelftype could not apply ${type.label} to ${file.path}: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Settles when the metadata cache next reads a note, or when the note is
   * deleted or renamed first.
   */
  private nextRead(file: TFile): Promise<void> {
    const { metadataCache, vault } = this.app;
    return new Promise(resolve => {
      const done = (changed: TAbstractFile) => {
        if (changed !== file) return;
        metadataCache.offref(read);
        vault.offref(deleted);
        vault.offref(renamed);
        resolve();
      };
      const read = metadataCache.on("changed", done);
      const deleted = vault.on("delete", done);
      const renamed = vault.on("rename", done);
    });
  }

  private async afterWrite(
    type: TypeDef,
    file: TFile,
    content: string,
    related: { previous?: TFile; next?: TFile },
  ): Promise<void> {
    // Point the neighbouring periods back at this note.
    const link = toLink(file.basename);
    const nextField = type.fields.find(f => f.relation === "next");
    const previousField = type.fields.find(f => f.relation === "previous");
    if (related.previous && nextField) {
      await this.setField(related.previous, nextField.name, link);
    }
    if (related.next && previousField) {
      await this.setField(related.next, previousField.name, link);
    }
    if (hasTemplaterTag(content)) await this.runTemplater(file);
  }

  /** Hand the file to Templater, after Shelftype's own values are fixed. */
  private async runTemplater(file: TFile): Promise<void> {
    // A note filled from inside a Templater run, as a calendar plugin's
    // template does: that run awaits this one, so waiting for it here would
    // never end. Run once it has finished instead.
    const busy = templaterBusy(this.app);
    if (busy) {
      void busy.then(async () => {
        await sleep(100);
        await this.runTemplater(file);
      });
      return;
    }
    const overwrite = templaterOverwrite(this.app);
    if (!overwrite) {
      new Notice(
        `${file.basename} has Templater tags (<% %>), but Templater is not installed or not enabled, so they were left as written. Enable Templater and run it on the note, or remove the tags from the type's template.md.`,
      );
      return;
    }
    try {
      await overwrite(file);
    } catch (error) {
      console.error("Shelftype: Templater failed", error);
      new Notice(
        `Templater failed on ${file.path}: ${(error as Error).message}. The note was created with its Templater tags left as written; fix the tag in the type's template.md.`,
      );
    }
  }

  /**
   * Write one field. An empty value removes the key unless `keepEmpty`.
   */
  async setField(
    file: TFile,
    name: string,
    value: unknown,
    keepEmpty = false,
  ): Promise<void> {
    await this.app.fileManager.processFrontMatter(
      file,
      (frontmatter: Record<string, unknown>) => {
        if (isEmpty(value) && !keepEmpty) delete frontmatter[name];
        else frontmatter[name] = value;
      },
    );
  }

  /** Write several fields at once; empty values remove the key. */
  async setFields(file: TFile, values: Values): Promise<void> {
    await this.app.fileManager.processFrontMatter(
      file,
      (frontmatter: Record<string, unknown>) => {
        for (const [name, value] of Object.entries(values)) {
          if (isEmpty(value)) delete frontmatter[name];
          else frontmatter[name] = value;
        }
      },
    );
  }

  /**
   * Add a type to a note that already exists: its tags and the defaults of
   * its fields. The note keeps its path, body and values, which belong to
   * its primary type.
   */
  async addType(type: TypeDef, file: TFile): Promise<void> {
    await this.applyType(type, file, {
      frontmatter: "fill-empty",
      body: "keep",
      location: "keep",
      templater: false,
    });
  }

  /**
   * Take a type off a note: its tag, and with `fields: "remove"` the values
   * of the fields no other type of the note defines. The note keeps its
   * path and body, and the type's extra tags, such as `inbox`.
   */
  async removeType(
    type: TypeDef,
    file: TFile,
    options: RemoveTypeOptions = {},
  ): Promise<RemoveTypeResult> {
    const remove = (options.fields ?? "keep") === "remove";
    // Decide from the frontmatter as it is when written, not as cached.
    const frontmatter = this.frontmatterOf(
      await this.app.vault.read(file),
      file,
    );
    const tags = withTags(frontmatter.tags, []);
    if (!tags.includes(type.tag)) {
      throw new ValueError(
        `type: ${file.path} is not a ${type.label.toLowerCase()} note: its tags do not include "${type.tag}", so nothing was changed.`,
      );
    }
    let fields: string[] = [];
    await this.app.fileManager.processFrontMatter(
      file,
      (current: Record<string, unknown>) => {
        const has = withTags(current.tags, []);
        const types = this.registry.all().filter(t => has.includes(t.tag));
        const removal = typeRemoval(types, type, current);
        fields = removal.fields;
        if (removal.tags.length > 0) current.tags = removal.tags;
        else delete current.tags;
        if (remove) for (const name of fields) delete current[name];
      },
    );
    return { path: file.path, fields };
  }

  private async ensureFolder(path: string): Promise<void> {
    const folder = path.split("/").slice(0, -1).join("/");
    if (folder === "") return;
    if (this.app.vault.getAbstractFileByPath(folder) instanceof TFolder) return;
    await this.app.vault.createFolder(folder).catch(() => undefined);
  }
}
