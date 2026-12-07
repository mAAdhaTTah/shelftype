import {
  App,
  normalizePath,
  Notice,
  parseFrontMatterTags,
  stringifyYaml,
  TFile,
  TFolder,
} from "obsidian";
import {
  findNeighbours,
  PERIODS,
  RELATION_PERIOD,
  type MomentFactory,
} from "./core/periodic";
import {
  inputFields,
  isCreatable,
  mergeFields,
  orderTypes,
  type FieldDef,
  type TypeDef,
} from "./core/schema";
import {
  fillFilename,
  fillPlaceholders,
  hasTemplaterTag,
  type TemplateContext,
} from "./core/template";
import {
  buildFrontmatter,
  isEmpty,
  normalizeValue,
  toLink,
  ValueError,
} from "./core/values";
import { periodicNotesSettings, templaterOverwrite } from "./internals";
import type { TypeRegistry } from "./registry";

// The app's moment. Obsidian's typed export of it is not callable under
// this TypeScript configuration; the global is.
const moment = window.moment;
type Moment = ReturnType<typeof window.moment>;
type Values = Record<string, unknown>;

export class ObjectExistsError extends Error {
  constructor(readonly path: string) {
    super(
      `A note already exists at ${path}, so nothing was created. Change the values that make up its name, or edit that note instead.`,
    );
  }
}

export interface CreateOptions {
  /** Periodic types: any date in the period. Defaults to today. */
  date?: string;
  /** Markdown added after the body template. */
  content?: string;
}

const momentFactory = moment as unknown as MomentFactory;

/** Everything Shelftype does to notes: resolve their types, create, apply. */
export class ObjectService {
  /** Paths being written by `create`, which apply-on-create must skip. */
  private creating = new Set<string>();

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
    type: TypeDef,
    given: Values,
    options: CreateOptions = {},
  ): Promise<TFile> {
    if (!isCreatable(type)) {
      throw new ValueError(
        `The type "${type.name}" has no "filename", so it cannot be created on its own: it is a mixin. Add it to an existing note with the "Add a type to this note" command, or give it a "filename:" in its type.md.`,
      );
    }
    const folder = this.folderOf(type);
    let date = moment();
    let name: string;
    let values: Values;
    if (type.periodic) {
      if (options.date !== undefined) {
        date = moment(options.date, "YYYY-MM-DD", true);
        if (!date.isValid()) {
          throw new ValueError(
            `date: expected a date as YYYY-MM-DD, got "${options.date}". Any date in the note's period will do.`,
          );
        }
      }
      date = date.startOf(PERIODS[type.periodic].unit as "day");
      name = date.format(this.formatOf({ ...type, periodic: type.periodic }));
      const { date: _date, ...rest } = given;
      given = rest;
      values = given;
    } else {
      values = this.withDefaults(type, given, date);
      name = fillFilename(type.filename, this.context(type, values, date));
      if (name === "") {
        throw new ValueError(
          `The note's name came out empty from the filename pattern "${type.filename}". Give a value for the fields the pattern uses.`,
        );
      }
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
    this.creating.add(path);
    let file: TFile;
    try {
      file = await this.app.vault.create(path, content);
    } finally {
      // Hold the mark past the create event's delayed look at the file.
      window.setTimeout(() => this.creating.delete(path), 2000);
    }
    await this.afterWrite(type, file, content, related);
    return file;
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

  /** Called for every new file. Applies a type to an empty note in its folder. */
  async onFileCreated(file: TFile): Promise<void> {
    if (file.extension !== "md" || this.registry.owns(file)) return;
    if (this.creating.has(file.path)) return;
    if (!this.typeForNewNote(file)) return;
    // Let whoever created the file finish writing to it.
    await sleep(200);
    if (this.creating.has(file.path)) return;
    const current = this.app.vault.getAbstractFileByPath(file.path);
    if (!(current instanceof TFile)) return;
    const type = this.typeForNewNote(current);
    if (!type) return;
    if ((await this.app.vault.read(current)).trim() !== "") return;
    try {
      await this.apply(type, current);
    } catch (error) {
      console.error("Shelftype: could not apply type", error);
      new Notice(
        `Shelftype could not apply ${type.label} to ${current.path}: ${(error as Error).message}`,
      );
    }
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
   * Add a type to a note that already exists: its tag and the defaults of
   * its fields. The note keeps its path and body, which belong to its
   * primary type.
   */
  async addType(type: TypeDef, file: TFile): Promise<void> {
    const defaults = this.withDefaults(type, {}, moment(), file.basename);
    await this.app.fileManager.processFrontMatter(
      file,
      (frontmatter: Record<string, unknown>) => {
        const raw = frontmatter.tags;
        const tags = (
          Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : []
        ).map(t => String(t as string));
        if (!tags.some(t => t.replace(/^#/, "") === type.tag)) {
          tags.push(type.tag);
        }
        frontmatter.tags = tags;
        for (const [name, value] of Object.entries(defaults)) {
          if (isEmpty(frontmatter[name])) frontmatter[name] = value;
        }
      },
    );
  }

  private async ensureFolder(path: string): Promise<void> {
    const folder = path.split("/").slice(0, -1).join("/");
    if (folder === "") return;
    if (this.app.vault.getAbstractFileByPath(folder) instanceof TFolder) return;
    await this.app.vault.createFolder(folder).catch(() => undefined);
  }
}
