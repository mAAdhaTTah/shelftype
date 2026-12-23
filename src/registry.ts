import {
  App,
  Events,
  normalizePath,
  parseYaml,
  TAbstractFile,
  TFile,
  TFolder,
  getIcon,
} from "obsidian";
import { coalesce } from "./core/coalesce";
import { starterDefinition, type NewTypeOptions } from "./core/problems";
import { ValueError } from "./core/values";
import {
  PART_NAMES,
  TYPE_NAME_RE,
  parseTypeDefinition,
  type Problem,
  type TypeReference,
  type TypeDef,
  type TypeParts,
} from "./core/schema";

const DEFINITION = "type.md";

/**
 * The types defined in the vault: every folder in the types folder that
 * holds a `type.md`. Fires `change` after each reload.
 */
export class TypeRegistry extends Events {
  private types = new Map<string, TypeDef>();
  /** The path of each loaded type's `type.md`, by type name. */
  private definitions = new Map<string, string>();
  /** Problems found in definition files, by file path. */
  readonly problems = new Map<string, Problem[]>();

  constructor(
    private app: App,
    private getFolder: () => string,
  ) {
    super();
  }

  get folder(): string {
    return normalizePath(this.getFolder());
  }

  all(): TypeDef[] {
    return [...this.types.values()];
  }

  get(name: string): TypeDef | undefined {
    return this.types.get(name);
  }

  /** The `type.md` a loaded type was read from. */
  definitionPath(name: string): string | undefined {
    return this.definitions.get(name);
  }

  owns(file: TAbstractFile): boolean {
    return this.ownsPath(file.path);
  }

  /** Whether a path is in the types folder. */
  ownsPath(path: string | undefined): boolean {
    return path?.startsWith(`${this.folder}/`) ?? false;
  }

  async load(): Promise<void> {
    const root = this.app.vault.getAbstractFileByPath(this.folder);
    const types = new Map<string, TypeDef>();
    const definitions = new Map<string, string>();
    /** The types each loaded definition's links point at. */
    const references = new Map<string, TypeReference[]>();
    this.problems.clear();
    const children = root instanceof TFolder ? root.children : [];
    if (!(root instanceof TFolder)) {
      this.problems.set(this.folder, [
        {
          at: "",
          problem: root
            ? "The types folder setting points at a file, not a folder, so no types are loaded."
            : "The types folder does not exist, so no types are loaded.",
          fix: `Create the folder "${this.folder}" and give each type a folder of its own inside it, holding a ${DEFINITION} (the "New type" command and "shelftype:new-type" do both). Or point "Types folder" in Shelftype's settings at the folder that has them.`,
        },
      ]);
    }
    const folders = children
      .filter((c): c is TFolder => c instanceof TFolder)
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const stray of children) {
      if (stray instanceof TFile && stray.extension === "md") {
        this.problems.set(stray.path, [
          {
            at: "",
            problem:
              "This file sits directly in the types folder. A type is a folder, so the file is not loaded.",
            fix: `If it defines a type, move it to ${this.folder}/${stray.basename}/${DEFINITION}. If it is something else, move it out of the types folder.`,
          },
        ]);
      }
    }
    for (const folder of folders) {
      const file = (name: string) => {
        const child = folder.children.find(c => c.name === name);
        return child instanceof TFile ? child : null;
      };
      const definition = file(DEFINITION);
      if (!definition) {
        this.problems.set(folder.path, [
          {
            at: "",
            problem: `This folder has no ${DEFINITION}, so it does not define a type.`,
            fix: `Add ${folder.path}/${DEFINITION} with the type's settings in its frontmatter, or remove the folder. The file's name must be exactly "${DEFINITION}".`,
          },
        ]);
        continue;
      }
      const parts: TypeParts = {};
      for (const part of PART_NAMES) {
        const partFile = file(`${part}.md`);
        if (partFile) parts[part] = await this.app.vault.cachedRead(partFile);
      }
      const {
        type,
        problems,
        references: found,
      } = parseTypeDefinition(
        await this.app.vault.cachedRead(definition),
        folder.name,
        parseYaml,
        parts,
        { isIcon: name => getIcon(name) !== null },
      );
      if (type && types.has(type.name)) {
        problems.push({
          at: "name",
          problem: `Another definition already has the name "${type.name}", so this one is not loaded.`,
          fix: `Give one of the two a different name: rename this folder, or change "name:" in its frontmatter. Look for the other in ${this.folder}/.`,
        });
      } else if (type) {
        types.set(type.name, type);
        definitions.set(type.name, definition.path);
        references.set(definition.path, found);
      }
      if (problems.length > 0) this.problems.set(definition.path, problems);
    }
    // A link can name the type it points at, which can only be checked once
    // every definition has been read.
    for (const [path, list] of references) {
      for (const reference of list) {
        if (types.has(reference.type)) continue;
        const problems = this.problems.get(path) ?? [];
        problems.push({
          at: reference.at,
          ...(reference.line === undefined ? {} : { line: reference.line }),
          problem: `The link points at the type "${reference.type}", which is not defined, so the note picker offers ${reference.hasQuery ? "no suggestions" : "every note in the vault"}.`,
          fix: `Set "to:" to a defined type (${[...types.keys()].join(", ")}), define "${reference.type}" (shelftype:new-type name=${reference.type}), or remove "to" to ${reference.hasQuery ? "use the query alone" : "allow a link to any note"}.`,
        });
        this.problems.set(path, problems);
      }
    }
    for (const list of this.problems.values()) {
      list.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
    }
    this.types = types;
    this.definitions = definitions;
    this.trigger("change");
  }

  /**
   * Start a new type: its folder and a starter `type.md` that loads as it
   * is. Throws a `ValueError` saying what to change if it cannot.
   */
  async createType(options: NewTypeOptions): Promise<TFile> {
    const name = options.name.trim();
    if (!TYPE_NAME_RE.test(name)) {
      throw new ValueError(
        `name: "${name}" cannot be a type's name. A name is letters, digits, - and _, starting with a letter or digit, because it is used in command IDs. Use something such as "book-note"; the name people see can be set afterwards with "label:".`,
      );
    }
    const folder = `${this.folder}/${name}`;
    const path = `${folder}/${DEFINITION}`;
    if (this.types.has(name) || this.app.vault.getAbstractFileByPath(path)) {
      throw new ValueError(
        `name: a type named "${name}" already exists at ${path}. Edit that file to change it, or choose another name.`,
      );
    }
    if (!this.app.vault.getAbstractFileByPath(folder)) {
      await this.app.vault.createFolder(folder);
    }
    const file = await this.app.vault.create(path, starterDefinition(options));
    await this.load();
    return file;
  }

  /** Reload when anything in the types folder changes. */
  watch(register: (ref: ReturnType<App["vault"]["on"]>) => void): void {
    // Reload once for a burst of changes, and never start one load while
    // another is running. No timer: an agent may write a type while
    // Obsidian is in the background, where timers are held back.
    let running = false;
    let again = false;
    const reloadNow = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        do {
          again = false;
          try {
            await this.load();
          } catch (error) {
            console.error("Shelftype: could not load types", error);
          }
        } while (again);
      } finally {
        running = false;
      }
    };
    const reload = coalesce(() => void reloadNow());
    const onChange = (file: TAbstractFile, oldPath?: string) => {
      if (this.owns(file) || this.ownsPath(oldPath)) reload();
    };
    register(this.app.vault.on("create", onChange));
    register(this.app.vault.on("modify", onChange));
    register(this.app.vault.on("delete", onChange));
    register(this.app.vault.on("rename", onChange));
  }
}
