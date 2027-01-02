import {
  debounce,
  FuzzySuggestModal,
  MarkdownView,
  normalizePath,
  Notice,
  Plugin,
  TFile,
} from "obsidian";
import { queryBases } from "./bases";
import { periodStart, type MomentFactory } from "./core/periodic";
import { registerCli } from "./cli";
import { coalesce } from "./core/coalesce";
import { combineTypes, typeRemoval } from "./core/compose";
import {
  inputFields,
  isCreatable,
  type FieldDef,
  type TypeDef,
} from "./core/schema";
import {
  formatProblems,
  SHOW_PROBLEMS_COMMAND,
  type NewTypeOptions,
} from "./core/problems";
import { isEmpty, ValueError } from "./core/values";
import {
  ObjectService,
  type ApplyTypeOptions,
  type ApplyTypeResult,
  type RefileOptions,
  type RefileResult,
  type RenameLocation,
  type CreateOptions,
  type RemoveTypeOptions,
  type RemoveTypeResult,
} from "./objects";
import { TypeRegistry } from "./registry";
import {
  DEFAULT_SETTINGS,
  ShelftypeSettingTab,
  type ShelftypeSettings,
} from "./settings";
import { EmbedManager } from "./ui/embed";
import { HOVER_SOURCE, type EditorHost } from "./ui/editors";
import { FormModal } from "./ui/formModal";
import { RemoveTypeModal } from "./ui/removeTypeModal";
import { renameField } from "./renameField";
import {
  FieldSuggestModal,
  FillDefaultsModal,
  RenameFieldModal,
} from "./ui/typeChangeModals";
import { FieldsPanel } from "./ui/panel";
import { ProblemBanner } from "./ui/problemBanner";
import { showProblems } from "./ui/problemList";
import { ProblemNotifier } from "./ui/problemNotifier";

class TypeSuggestModal extends FuzzySuggestModal<TypeDef> {
  constructor(
    plugin: ShelftypePlugin,
    private types: TypeDef[],
    private choose: (type: TypeDef) => void,
  ) {
    super(plugin.app);
    this.setPlaceholder("Choose a type");
    this.emptyStateText = "No type matches.";
  }
  getItems(): TypeDef[] {
    return this.types;
  }
  getItemText(type: TypeDef): string {
    return type.label;
  }
  onChooseItem(type: TypeDef): void {
    this.choose(type);
  }
}

export interface ApplyTypeApiOptions extends ApplyTypeOptions {
  /**
   * Ask for values in a form first: `true` for the type's `form` list, or
   * the names of the fields to show. Default: no form.
   */
  form?: boolean | string[];
}

export interface CreateObjectApiOptions {
  /** Field values, in the shape the frontmatter takes. */
  values?: Record<string, unknown>;
  /** Other types the note is created as too, by name. */
  with?: string[];
  /** Periodic types: any date in the period, as YYYY-MM-DD. Default: today. */
  date?: string;
  /** Markdown added after the body template. */
  content?: string;
  /**
   * Ask for values in a form first: `true` for the type's `form` list, or
   * the names of the fields to show. Default: no form.
   */
  form?: boolean | string[];
  /** Open the new note, or the periodic note that was already there. */
  open?: boolean;
}

/**
 * Where the note is, and whether it was a periodic note already there rather
 * than a new one; or that its form was cancelled and nothing made.
 */
export type CreateObjectResult =
  | { path: string; existed: boolean; cancelled?: never }
  | { cancelled: true; path?: never; existed?: never };

/** What other plugins and scripts call, as `app.plugins.plugins.shelftype.api`. */
export interface ShelftypeApi {
  createObject(
    type: string,
    options?: CreateObjectApiOptions,
  ): Promise<CreateObjectResult>;
  applyType(
    file: TFile | string,
    type: string,
    options?: ApplyTypeApiOptions,
  ): Promise<ApplyTypeResult>;
  removeType(
    file: TFile | string,
    type: string,
    options?: RemoveTypeOptions,
  ): Promise<RemoveTypeResult>;
  /**
   * Set fields of a note that has the type, and change nothing else. An
   * empty value (null, "" or []) removes the field. Resolves to the path,
   * which changes when the note is renamed from its fields: see
   * `SetFieldsOptions`.
   */
  setFields(
    file: TFile | string,
    type: string,
    values: Record<string, unknown>,
    options?: SetFieldsOptions,
  ): Promise<{ path: string }>;
  /**
   * Rename a note by its primary type's filename pattern, from the fields
   * it has now. Rejects, changing nothing, when another note has the name.
   */
  refile(file: TFile | string, options?: RefileOptions): Promise<RefileResult>;
}

export interface SetFieldsOptions {
  /**
   * Rename the note from its new fields: "rename" in place, "move" into its
   * type's folder, "keep" not at all. Default: "rename" when the note's
   * primary type has `rename: auto`, otherwise "keep".
   */
  location?: RenameLocation | "keep";
}

/**
 * Where a note's panel fold is remembered: in Obsidian's local storage, by
 * path, as Obsidian remembers the fold of the note's properties.
 */
const momentFactory = window.moment as unknown as MomentFactory;

const foldKey = (path: string) => `shelftype-panel-fold-${path}`;

export default class ShelftypePlugin extends Plugin {
  settings: ShelftypeSettings = DEFAULT_SETTINGS;
  registry!: TypeRegistry;
  objects!: ObjectService;
  private embeds!: EmbedManager;
  private banner!: ProblemBanner;
  notifier!: ProblemNotifier;
  private panel!: FieldsPanel;
  private host!: EditorHost;
  /** IDs of the per-type commands currently registered. */
  private typeCommands = new Set<string>();
  readonly api: ShelftypeApi = {
    createObject: (type, options) => this.createObject(type, options),
    applyType: (file, type, options) => this.applyType(file, type, options),
    // Async, so a bad name rejects rather than throws.
    removeType: async (file, type, options) =>
      this.objects.removeType(this.typeNamed(type), this.noteAt(file), options),
    setFields: (file, type, values, options) =>
      this.setFields(file, type, values, options),
    refile: (file, options) => this.objects.refile(this.noteAt(file), options),
  };

  async onload(): Promise<void> {
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...((await this.loadData()) as Partial<ShelftypeSettings> | null),
    };
    this.registry = new TypeRegistry(this.app, () => this.settings.typesFolder);
    this.objects = new ObjectService(this.app, this.registry);
    this.host = {
      app: this.app,
      linkCandidates: async (field, currentFile) => {
        const { extensions } = field;
        if (extensions) {
          return this.app.vault
            .getFiles()
            .filter(file => extensions.includes(file.extension.toLowerCase()));
        }
        const target = field.to ? this.registry.get(field.to) : undefined;
        if (field.query !== undefined) {
          if (!field.query || (field.to && !target)) return [];
          return queryBases(
            this.app,
            field.query,
            file =>
              !this.registry.owns(file) &&
              (!target || this.objects.tagsOf(file).includes(target.tag)),
            currentFile,
          );
        }
        return target
          ? this.objects.notesOf(target)
          : this.app.vault.getMarkdownFiles();
      },
      checkLinks: (field, value) =>
        this.objects.linkProblems([field], { [field.name]: value }),
    };
    this.embeds = this.addChild(new EmbedManager(this.app, this.objects));
    // Notes shown inside something else: hover previews, embeds, canvas.
    this.registerMarkdownPostProcessor((_el, ctx) => this.embeds.onRender(ctx));
    this.banner = this.addChild(new ProblemBanner(this.app, this.registry));
    // Loaded before the first reload, so it takes what is there as known.
    this.notifier = this.addChild(
      new ProblemNotifier(this.app, this.registry, () =>
        showProblems(this.app, this.registry),
      ),
    );
    const settingTab = new ShelftypeSettingTab(this.app, this);
    this.addSettingTab(settingTab);
    // Settings search indexes the tab's definitions, which list the types.
    this.registerEvent(this.registry.on("change", () => settingTab.update()));
    // Hovering a link in a field shows the note, as in the properties view.
    this.registerHoverLinkSource(HOVER_SOURCE, {
      display: "Shelftype",
      defaultMod: true,
    });

    this.panel = this.addChild(
      new FieldsPanel(this.app, this.objects, this.host, {
        get: path => this.app.loadLocalStorage(foldKey(path)) === "1",
        set: (path, collapsed) =>
          this.app.saveLocalStorage(foldKey(path), collapsed ? "1" : null),
      }),
    );
    // A note's fold follows it when it is renamed, and goes when it does.
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (this.app.loadLocalStorage(foldKey(oldPath)) === "1") {
          this.app.saveLocalStorage(foldKey(oldPath), null);
          this.app.saveLocalStorage(foldKey(file.path), "1");
        }
      }),
    );
    this.registerEvent(
      this.app.vault.on("delete", file =>
        this.app.saveLocalStorage(foldKey(file.path), null),
      ),
    );

    this.addCommand({
      id: "new-object",
      name: "New object…",
      callback: () => {
        const types = this.registry.all().filter(isCreatable);
        if (types.length === 0) {
          // An empty picker says nothing about why it is empty.
          new Notice(
            this.registry.all().length === 0
              ? `Shelftype found no types. A type is a folder holding a type.md, inside "${this.settings.typesFolder}". Run "New type" to start one.`
              : "None of the types can be created: each needs a filename, or to be periodic.",
            10000,
          );
          return;
        }
        new TypeSuggestModal(this, types, type =>
          this.openCreateForm(type),
        ).open();
      },
    });
    this.addCommand({
      id: "new-type",
      name: "New type…",
      callback: () => this.openNewTypeForm(),
    });
    this.addCommand({
      id: "edit-object",
      name: "Edit this object's fields",
      checkCallback: checking => {
        const view = this.activeView;
        const file = view?.file;
        if (!view || !file || this.objects.typesOf(file).length === 0) {
          return false;
        }
        if (!checking && !this.panel.focus(view)) {
          new Notice(
            "Shelftype shows a note's fields in live preview and reading view.",
          );
        }
        return true;
      },
    });
    this.addCommand({
      id: "add-type",
      name: "Add a type to this note…",
      checkCallback: checking => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") return false;
        if (!checking) {
          const has = new Set(this.objects.typesOf(file).map(t => t.name));
          new TypeSuggestModal(
            this,
            this.registry.all().filter(t => !has.has(t.name)),
            type => void this.objects.addType(type, file),
          ).open();
        }
        return true;
      },
    });
    this.addCommand({
      id: "show-problems",
      name: SHOW_PROBLEMS_COMMAND,
      callback: () => showProblems(this.app, this.registry),
    });
    this.addCommand({
      id: "rename-from-fields",
      name: "Rename this note from its fields",
      checkCallback: checking => {
        const file = this.app.workspace.getActiveFile();
        if (!file || !this.objects.renameTarget(file)) return false;
        if (!checking) {
          this.objects.refile(file).catch((error: Error) => {
            new Notice(error.message, 10000);
          });
        }
        return true;
      },
    });
    this.addCommand({
      id: "remove-type",
      name: "Remove a type from this note…",
      checkCallback: checking => {
        const file = this.app.workspace.getActiveFile();
        const types = file ? this.objects.typesOf(file) : [];
        if (!file || types.length === 0) return false;
        if (!checking) {
          new TypeSuggestModal(this, types, type =>
            this.removeTypeFrom(file, type),
          ).open();
        }
        return true;
      },
    });
    this.addCommand({
      id: "rename-field",
      name: "Rename a field of a type…",
      callback: () =>
        new TypeSuggestModal(this, this.registry.all(), type =>
          new FieldSuggestModal(
            this.app,
            type.fields.filter(f => f.type !== "tags"),
            field =>
              new RenameFieldModal(this.app, type.label, field, (to, dryRun) =>
                renameField(
                  {
                    app: this.app,
                    objects: this.objects,
                    registry: this.registry,
                  },
                  type,
                  field.name,
                  to,
                  { dryRun },
                ),
              ).open(),
          ).open(),
        ).open(),
    });
    this.addCommand({
      id: "fill-defaults",
      name: "Fill in defaults on notes of a type…",
      callback: () => {
        const types = this.registry
          .all()
          .filter(t => inputFields(t).some(f => f.default !== undefined));
        new TypeSuggestModal(this, types, type => {
          this.objects
            .fillDefaults(type, { dryRun: true })
            .then(changes => {
              if (changes.length === 0) {
                new Notice(
                  `Nothing to fill in: every note of the ${type.label.toLowerCase()} type has a value for each field with a default.`,
                );
                return;
              }
              new FillDefaultsModal(this.app, type.label, changes, async () => {
                const done = await this.objects.fillDefaults(type);
                new Notice(
                  `Filled in defaults on ${done.length} ${done.length === 1 ? "note" : "notes"}.`,
                );
              }).open();
            })
            .catch((error: Error) => new Notice(error.message, 10000));
        }).open();
      },
    });
    this.addCommand({
      id: "reload-types",
      name: "Reload type definitions",
      callback: async () => {
        await this.registry.load();
        new Notice(`Shelftype loaded ${this.registry.all().length} types.`);
      },
    });

    this.registerEvent(this.registry.on("change", () => this.onTypesChanged()));

    // Everything that reads the vault waits for it to finish loading. That
    // also keeps apply-on-create from seeing the files that already exist,
    // which Obsidian announces as created while it starts.
    this.app.workspace.onLayoutReady(async () => {
      await this.registry.load();
      registerCli(this, {
        app: this.app,
        objects: this.objects,
        registry: this.registry,
      });
      this.registry.watch(ref => this.registerEvent(ref));
      this.registerEvent(
        this.app.vault.on("create", file => {
          if (this.settings.applyOnCreate && file instanceof TFile) {
            void this.objects.onFileCreated(file);
          }
        }),
      );

      const refreshAll = () => {
        this.panel.refreshAll();
        this.embeds.refreshAll();
        this.banner.refreshAll();
      };
      // Workspace changes come from someone using Obsidian, and a view may
      // still be building its contents when they fire, so wait a moment.
      const afterLayout = debounce(refreshAll, 50, true);
      this.registerEvent(this.app.workspace.on("layout-change", afterLayout));
      this.registerEvent(this.app.workspace.on("file-open", afterLayout));
      this.registerEvent(
        this.app.workspace.on("active-leaf-change", afterLayout),
      );
      // Notes and types can change while Obsidian is in the background,
      // where timers are held back, so these refresh without one.
      const afterChange = coalesce(refreshAll);
      this.registerEvent(this.app.metadataCache.on("changed", afterChange));
      // A link to a note that is deleted no longer resolves.
      this.registerEvent(this.app.metadataCache.on("deleted", afterChange));
      this.registerEvent(this.app.vault.on("rename", afterChange));
      this.registerEvent(this.registry.on("change", afterChange));
      afterLayout();
    });
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  /** Keep one "New <type>" command per creatable type. */
  private onTypesChanged(): void {
    const wanted = new Map(
      this.registry
        .all()
        .filter(isCreatable)
        .map(type => [`new-${type.name}`, type]),
    );
    for (const id of this.typeCommands) {
      if (!wanted.has(id)) {
        this.removeCommand(id);
        this.typeCommands.delete(id);
      }
    }
    for (const [id, type] of wanted) {
      // Registering again replaces the command, picking up a new label.
      this.addCommand({
        id,
        name: `New ${type.label.toLowerCase()}`,
        callback: () => {
          const current = this.registry.get(type.name);
          if (current) this.openCreateForm(current);
        },
      });
      this.typeCommands.add(id);
    }
    if (this.registry.problems.size > 0) {
      console.warn(
        `Shelftype found problems in type definitions:\n\n${formatProblems(this.registry.problems)}`,
      );
    }
  }

  /**
   * The dialog that creates an object: the type's form fields, then create.
   * Once the note exists, its fields are edited in the panel on the note.
   */
  openCreateForm(
    type: TypeDef,
    values: Record<string, unknown> = {},
  ): FormModal {
    if (type.periodic) {
      values = { date: window.moment().format("YYYY-MM-DD"), ...values };
    }
    const added = (names: string[]) =>
      names
        .map(name => this.registry.get(name))
        .filter((t): t is TypeDef => t !== undefined);
    // Any other type can be added, apart from periodic ones; mixins first,
    // as they exist to be added.
    const others = this.registry
      .all()
      .filter(t => t.name !== type.name && !t.periodic);
    const options = [
      ...others.filter(t => !isCreatable(t)),
      ...others.filter(isCreatable),
    ].map(t => ({ name: t.name, label: t.label }));
    const modal = new FormModal(this.app, this.host, {
      title: `New ${type.label.toLowerCase()}`,
      submitLabel: "Create",
      fields: this.createFields(type, []),
      values,
      types: {
        options,
        fieldsFor: chosen => this.createFields(type, added(chosen)),
      },
      onSubmit: async (submitted, chosen) => {
        const { date, ...rest } = submitted;
        const options: CreateOptions =
          type.periodic && typeof date === "string" ? { date } : {};
        if (chosen.length > 0) options.with = added(chosen);
        // A periodic note that exists is simply opened, as Calendar does.
        const { file } = await this.objects.createOrOpen(
          type,
          type.periodic ? rest : submitted,
          options,
        );
        await this.app.workspace.getLeaf(false).openFile(file);
      },
    });
    modal.open();
    return modal;
  }

  /**
   * Create a note, as `shelftype:new:<type>` does, optionally asking for
   * values in the type's form first. Every check that can run before the
   * form does; cancelling it creates nothing.
   */
  async createObject(
    typeName: string,
    options: CreateObjectApiOptions = {},
  ): Promise<CreateObjectResult> {
    const primary = this.typeNamed(typeName);
    this.objects.checkCreatable(primary);
    const names = options.with ?? [];
    if (!Array.isArray(names)) {
      throw new ValueError(
        `with: give the other types as a list of names, such as ["web"].`,
      );
    }
    const added = names.map(name => {
      try {
        return this.typeNamed(name);
      } catch (error) {
        throw new ValueError(`with: ${(error as Error).message}`);
      }
    });
    const type = combineTypes(primary, added);
    const given = options.values ?? {};
    if (type.periodic && "date" in given) {
      throw new ValueError(
        `date: a ${type.periodic} note's date is its period. Give it as the date option, not in values.`,
      );
    }
    if (!type.periodic && options.date !== undefined) {
      throw new ValueError(
        `date: only periodic types take a date. "${type.name}" is not periodic.`,
      );
    }
    if (type.periodic && options.date !== undefined) {
      periodStart(momentFactory, options.date, type.periodic);
    }
    const values = this.objects.checkGiven(type, given);
    const create = async (values: Record<string, unknown>, date?: string) => {
      const createOptions: CreateOptions = {};
      if (added.length > 0) createOptions.with = added;
      if (date !== undefined) createOptions.date = date;
      if (options.content !== undefined) {
        createOptions.content = options.content;
      }
      // A periodic note that exists is given back, as the New command opens it.
      const { file, existed } = await this.objects.createOrOpen(
        primary,
        values,
        createOptions,
      );
      if (options.open) await this.app.workspace.getLeaf(false).openFile(file);
      return { path: file.path, existed };
    };
    const fields = options.form
      ? this.createFields(
          primary,
          added,
          options.form === true ? undefined : options.form,
        )
      : [];
    if (fields.length === 0) return create(values, options.date);
    const prefilled = type.periodic
      ? {
          ...values,
          date: options.date ?? window.moment().format("YYYY-MM-DD"),
        }
      : values;
    return new Promise<CreateObjectResult>(resolve => {
      new FormModal(this.app, this.host, {
        title: `New ${type.label.toLowerCase()}`,
        submitLabel: "Create",
        fields,
        values: prefilled,
        onSubmit: async submitted => {
          const { date, ...rest } = submitted;
          const merged = { ...values };
          for (const [name, value] of Object.entries(
            type.periodic ? rest : submitted,
          )) {
            if (isEmpty(value)) delete merged[name];
            else merged[name] = value;
          }
          resolve(
            await create(
              merged,
              type.periodic && typeof date === "string" ? date : undefined,
            ),
          );
        },
        onCancel: () => resolve({ cancelled: true }),
      }).open();
    });
  }

  /**
   * What the creation form asks for: the date of a periodic note, then the
   * `form` fields of the type and of the types added to it, or the fields
   * named.
   */
  private createFields(
    type: TypeDef,
    added: TypeDef[],
    names?: string[],
  ): FieldDef[] {
    const fields: FieldDef[] = [];
    if (type.periodic) {
      fields.push({
        name: "date",
        type: "date",
        label: "Date",
        required: true,
        description: `Any date in the ${type.label.toLowerCase()} note's period.`,
      });
    }
    const combined = combineTypes(type, added);
    const skipDate = (name: string) => !(type.periodic && name === "date");
    if (names) {
      fields.push(...this.formFields(combined, names.filter(skipDate)));
      return fields;
    }
    // In the order the types' `form` lists them.
    const inputs = inputFields(combined);
    for (const name of combined.form.filter(skipDate)) {
      const field = inputs.find(f => f.name === name);
      if (field) fields.push(field);
    }
    return fields;
  }

  /**
   * Give a note that already exists a type, optionally asking for values in
   * the type's form first. Cancelling the form leaves the note untouched.
   */
  async applyType(
    target: TFile | string,
    typeName: string,
    options: ApplyTypeApiOptions = {},
  ): Promise<ApplyTypeResult> {
    const type = this.typeNamed(typeName);
    const file = this.noteAt(target);
    const { form, ...rest } = options;
    // Keep apply-on-create off the note until this call settles, so a
    // failure leaves a new empty note as it was, however fast it fails.
    using claim = this.objects.claim(file.path);
    const values = this.objects.checkGiven(type, rest.values ?? {});
    const fields = form ? this.formFields(type, form) : [];
    if (fields.length === 0) {
      return await this.objects.applyType(type, file, { ...rest, values });
    }
    return await new Promise<ApplyTypeResult>(resolve => {
      new FormModal(this.app, this.host, {
        title: type.label,
        submitLabel: "Save",
        fields,
        values,
        onSubmit: async submitted => {
          const merged = { ...values };
          for (const [name, value] of Object.entries(submitted)) {
            if (isEmpty(value)) delete merged[name];
            else merged[name] = value;
          }
          resolve(
            await this.objects.applyType(type, file, {
              ...rest,
              values: merged,
            }),
          );
        },
        onCancel: () => resolve({ path: file.path, cancelled: true }),
      }).open();
    });
  }

  async setFields(
    target: TFile | string,
    typeName: string,
    values: Record<string, unknown>,
    options: SetFieldsOptions = {},
  ): Promise<{ path: string }> {
    const type = this.typeNamed(typeName);
    const file = this.noteAt(target);
    await this.objects.setValues(type, file, values, options.location);
    return { path: file.path };
  }

  /**
   * Take a type off a note, asking first whether to delete the values only
   * that type defined, when there are any.
   */
  private removeTypeFrom(file: TFile, type: TypeDef): void {
    const frontmatter =
      this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    const { fields } = typeRemoval(
      this.objects.typesOf(file),
      type,
      frontmatter,
    );
    const remove = (choice: "keep" | "remove") => {
      this.objects
        .removeType(type, file, { fields: choice })
        .catch((error: Error) => {
          new Notice(
            `Shelftype could not remove ${type.label}: ${error.message}`,
          );
        });
    };
    if (fields.length === 0) remove("keep");
    else new RemoveTypeModal(this.app, type.label, fields, remove).open();
  }

  /** A type by name, or an error listing the types. */
  private typeNamed(name: string): TypeDef {
    const type = this.registry.get(name);
    if (type) return type;
    const known = this.registry
      .all()
      .map(t => t.name)
      .join(", ");
    throw new ValueError(
      `type: there is no type named "${name}". The types are: ${known || "(none)"}.`,
    );
  }

  /** A note given as a file or a vault path, or an error. */
  private noteAt(target: TFile | string): TFile {
    const file =
      typeof target === "string"
        ? this.app.vault.getFileByPath(normalizePath(target))
        : target;
    if (file instanceof TFile) return file;
    throw new ValueError(
      `file: there is no note at ${typeof target === "string" ? target : target.path}.`,
    );
  }

  /** The fields a form option asks for. */
  private formFields(type: TypeDef, form: true | string[]): FieldDef[] {
    const inputs = inputFields(type);
    const names = form === true ? type.form : form;
    return names.map(name => {
      const field = inputs.find(f => f.name === name);
      if (!field) {
        throw new ValueError(
          `form: "${name}" is not a field of the type "${type.name}" that a form can ask for. Its fields are: ${inputs.map(f => f.name).join(", ") || "(none)"}.`,
        );
      }
      return field;
    });
  }

  /** The dialog that starts a new type: a folder and a starter type.md. */
  openNewTypeForm(): FormModal {
    const text = (name: string, label: string, description: string) => ({
      name,
      label,
      description,
      type: "text" as const,
      required: name === "name",
    });
    const modal = new FormModal(this.app, this.host, {
      title: "New type",
      submitLabel: "Create",
      fields: [
        text(
          "name",
          "Name",
          "Letters, digits, - and _. Also the type's tag, and its folder's name.",
        ),
        text(
          "folder",
          "Folder",
          "Where notes of this type go, such as objects/books. Empty for the vault root.",
        ),
        text(
          "filename",
          "Filename",
          "The name of a new note. Each {{placeholder}} becomes a required field.",
        ),
      ],
      values: { filename: "{{title}}" },
      onSubmit: async values => {
        const pick = (key: string) =>
          typeof values[key] === "string" ? values[key] : undefined;
        const options: NewTypeOptions = { name: pick("name") ?? "" };
        const folder = pick("folder");
        const filename = pick("filename");
        if (folder !== undefined) options.folder = folder;
        if (filename !== undefined) options.filename = filename;
        const file = await this.registry.createType(options);
        await this.app.workspace.getLeaf(false).openFile(file);
      },
    });
    modal.open();
    return modal;
  }

  /** The active Markdown view, for tests and debugging. */
  get activeView(): MarkdownView | null {
    return this.app.workspace.getActiveViewOfType(MarkdownView);
  }
}
