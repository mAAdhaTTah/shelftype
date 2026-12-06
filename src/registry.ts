import {
  App,
  Events,
  normalizePath,
  parseYaml,
  TAbstractFile,
  TFile,
  debounce,
} from "obsidian";
import { parseTypeDefinition, type TypeDef } from "./core/schema";

/**
 * The types defined in the vault: every markdown file in the types folder.
 * Fires `change` after each reload.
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
    const folder = this.folder;
    const files = this.app.vault
      .getMarkdownFiles()
      .filter(f => f.path.startsWith(`${folder}/`))
      .sort((a, b) => a.path.localeCompare(b.path));
    const types = new Map<string, TypeDef>();
    this.problems.clear();
    for (const file of files) {
      const text = await this.app.vault.cachedRead(file);
      const { type, problems } = parseTypeDefinition(
        text,
        file.basename,
        parseYaml,
      );
      if (type && types.has(type.name)) {
        problems.push(`a type named "${type.name}" is already defined`);
      } else if (type) {
        types.set(type.name, type);
      }
      if (problems.length > 0) this.problems.set(file.path, problems);
    }
    this.types = types;
    this.trigger("change");
  }

  /** Reload when anything in the types folder changes. */
  watch(register: (ref: ReturnType<App["vault"]["on"]>) => void): void {
    const reload = debounce(() => void this.load(), 300, true);
    const onChange = (file: TAbstractFile, oldPath?: string) => {
      const wasOurs = oldPath?.startsWith(`${this.folder}/`) ?? false;
      if ((file instanceof TFile && this.owns(file)) || wasOurs) reload();
    };
    register(this.app.vault.on("create", onChange));
    register(this.app.vault.on("modify", onChange));
    register(this.app.vault.on("delete", onChange));
    register(this.app.vault.on("rename", onChange));
  }
}
