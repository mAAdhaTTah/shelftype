import {
  App,
  Events,
  normalizePath,
  parseYaml,
  TAbstractFile,
  TFile,
  TFolder,
  debounce,
} from "obsidian";
import {
  PART_NAMES,
  parseTypeDefinition,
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
  /** Problems found in definition files, by file path. */
  readonly problems = new Map<string, string[]>();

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

  owns(file: TAbstractFile): boolean {
    return file.path.startsWith(`${this.folder}/`);
  }

  async load(): Promise<void> {
    const root = this.app.vault.getAbstractFileByPath(this.folder);
    const types = new Map<string, TypeDef>();
    this.problems.clear();
    const children = root instanceof TFolder ? root.children : [];
    const folders = children
      .filter((c): c is TFolder => c instanceof TFolder)
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const stray of children) {
      if (stray instanceof TFile && stray.extension === "md") {
        this.problems.set(stray.path, [
          `not loaded: a type is a folder, so move this to ${this.folder}/${stray.basename}/${DEFINITION}`,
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
        this.problems.set(folder.path, [`no ${DEFINITION} in this folder`]);
        continue;
      }
      const parts: TypeParts = {};
      for (const part of PART_NAMES) {
        const partFile = file(`${part}.md`);
        if (partFile) parts[part] = await this.app.vault.cachedRead(partFile);
      }
      const { type, problems } = parseTypeDefinition(
        await this.app.vault.cachedRead(definition),
        folder.name,
        parseYaml,
        parts,
      );
      if (type && types.has(type.name)) {
        problems.push(`a type named "${type.name}" is already defined`);
      } else if (type) {
        types.set(type.name, type);
      }
      if (problems.length > 0) this.problems.set(definition.path, problems);
    }
    this.types = types;
    this.trigger("change");
  }

  /** Reload when anything in the types folder changes. */
  watch(register: (ref: ReturnType<App["vault"]["on"]>) => void): void {
    const reload = debounce(() => void this.load(), 300, true);
    const onChange = (file: TAbstractFile, oldPath?: string) => {
      const wasOurs = oldPath?.startsWith(`${this.folder}/`) ?? false;
      if (this.owns(file) || wasOurs) reload();
    };
    register(this.app.vault.on("create", onChange));
    register(this.app.vault.on("modify", onChange));
    register(this.app.vault.on("delete", onChange));
    register(this.app.vault.on("rename", onChange));
  }
}
