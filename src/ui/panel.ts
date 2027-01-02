/**
 * The fields panel: on a note that has a type, the type's fields are shown
 * as a form where the note's properties sit, with the type's action buttons
 * under them. Editing a field writes it to frontmatter. Obsidian's own
 * properties block stays for whatever the types do not define, with the rows
 * for the panel's fields hidden, so each value is edited in one place.
 */
import {
  App,
  Component,
  debounce,
  MarkdownView,
  Notice,
  setIcon,
  TFile,
} from "obsidian";
import { actionApplies, runAction } from "../actions";
import {
  mergeActions,
  mergeFields,
  type ActionDef,
  type FieldDef,
} from "../core/schema";
import { normalizeKeeping } from "../core/fields";
import { isEmpty } from "../core/values";
import type { ObjectService } from "../objects";
import type { EditorHost } from "./editors";
import type { FieldProblem } from "../core/conformance";
import type { RelationProblem } from "../core/links";
import {
  buildFieldRows,
  showRowProblems,
  type FieldRow,
  type ProblemButton,
} from "./fieldRows";

interface Mounted {
  key: string;
  /** The note. Its path changes in place when it is renamed. */
  file: TFile;
  el: HTMLElement;
  /** Offers to rename the note when its fields name it differently. */
  rename: HTMLElement;
  rows: Map<string, FieldRow>;
  buttons: Map<string, HTMLButtonElement>;
  /** Writes waiting for the user to stop typing, by field name. */
  saves: Map<string, ReturnType<typeof debounce>>;
  observer: MutationObserver;
  observed: Element | null;
}

export class FieldsPanel extends Component {
  private mounted = new Map<MarkdownView, Mounted>();
  /** Whether panels show the fields that have no value yet. */
  private showEmpty = false;

  constructor(
    private app: App,
    private objects: ObjectService,
    private host: EditorHost,
    /** Whether a note's panel is folded to its heading. */
    private collapsed: {
      get(path: string): boolean;
      set(path: string, collapsed: boolean): void;
    },
  ) {
    super();
  }

  onunload(): void {
    for (const view of [...this.mounted.keys()]) this.unmount(view);
  }

  refreshAll(): void {
    const seen = new Set<MarkdownView>();
    this.app.workspace.iterateAllLeaves(leaf => {
      if (leaf.view instanceof MarkdownView) {
        seen.add(leaf.view);
        this.refresh(leaf.view);
      }
    });
    for (const view of [...this.mounted.keys()]) {
      if (!seen.has(view)) this.unmount(view);
    }
  }

  /** Put the cursor in the panel's first field. False if there is none. */
  focus(view: MarkdownView): boolean {
    const mounted = this.mounted.get(view);
    const rows = [...(mounted?.rows.values() ?? [])];
    const first =
      rows.find(r => !r.el.hasClass("shelftype-field-empty")) ?? rows[0];
    if (!mounted || !first) return false;
    this.setCollapsed(mounted.file.path, false);
    if (first.el.hasClass("shelftype-field-empty")) {
      mounted.el.addClass("shelftype-show-empty");
    }
    first.el.scrollIntoView({ block: "nearest" });
    first.editor.focus();
    return true;
  }

  /** Fold or unfold a note's panel, wherever it is open, and remember it. */
  private setCollapsed(path: string, collapsed: boolean): void {
    if (this.collapsed.get(path) !== collapsed) {
      this.collapsed.set(path, collapsed);
    }
    for (const mounted of this.mounted.values()) {
      if (mounted.file.path === path) this.showFold(mounted.el, path);
    }
  }

  private showFold(el: HTMLElement, path: string): void {
    const collapsed = this.collapsed.get(path);
    el.toggleClass("is-collapsed", collapsed);
    el.querySelector(".collapse-indicator")?.toggleClass(
      "is-collapsed",
      collapsed,
    );
  }

  private unmount(view: MarkdownView): void {
    const mounted = this.mounted.get(view);
    if (!mounted) return;
    for (const save of mounted.saves.values()) save.run();
    mounted.observer.disconnect();
    const parent = mounted.el.parentElement;
    parent?.removeClass("shelftype-has-panel");
    for (const row of Array.from(
      parent?.querySelectorAll(".shelftype-owned") ?? [],
    )) {
      row.removeClass("shelftype-owned");
    }
    mounted.el.remove();
    this.mounted.delete(view);
  }

  /** The element that holds the properties block in this view. */
  private parentOf(view: MarkdownView): HTMLElement | null {
    // Source mode shows the frontmatter as text, so there is nothing to
    // stand in for.
    if (view.getMode() === "source" && view.getState().source === true) {
      return null;
    }
    return view.contentEl.querySelector<HTMLElement>(
      view.getMode() === "preview"
        ? ".markdown-preview-sizer > .mod-header"
        : ".cm-sizer",
    );
  }

  private frontmatter(file: TFile): Record<string, unknown> {
    return this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
  }

  private refresh(view: MarkdownView): void {
    const file = view.file;
    const types = file ? this.objects.typesOf(file) : [];
    // A `tags` field only marks where the tags go; Obsidian's row edits them.
    const fields = mergeFields(types).filter(f => f.type !== "tags");
    const actions = mergeActions(types);
    const parent = this.parentOf(view);
    if (!file || !parent || fields.length + actions.length === 0) {
      this.unmount(view);
      return;
    }
    const title = types.map(t => t.label).join(" · ");
    // Not the path: a renamed note keeps its panel, and what is being typed.
    const key = JSON.stringify([view.getMode(), title, fields, actions]);
    let mounted = this.mounted.get(view);
    if (
      mounted?.key !== key ||
      mounted.file !== file ||
      mounted.el.parentElement !== parent
    ) {
      this.unmount(view);
      mounted = this.mount(view, file, parent, key, title, fields, actions);
    }
    mounted.el.setAttr("data-path", file.path);
    this.showRename(mounted);

    const frontmatter = this.frontmatter(file);
    for (const [name, row] of mounted.rows) {
      if (!row.editor.isBusy()) row.editor.setValue(frontmatter[name]);
    }
    this.showProblems(mounted, frontmatter);
    const tags = this.objects.tagsOf(file);
    for (const action of actions) {
      const button = mounted.buttons.get(action.id);
      if (button) button.disabled = !actionApplies(action, tags);
    }
    this.hideOwnedRows(mounted, parent);
  }

  private mount(
    view: MarkdownView,
    file: TFile,
    parent: HTMLElement,
    key: string,
    title: string,
    fields: FieldDef[],
    actions: ActionDef[],
  ): Mounted {
    const el = createDiv({
      cls: "shelftype-panel",
      attr: { "data-path": file.path },
    });
    // Where the properties are; failing that, above the header and the text.
    const anchor = parent.querySelector(
      ":scope > .metadata-container, :scope > .shelftype-header, :scope > .cm-contentContainer",
    );
    parent.insertBefore(el, anchor);

    // A heading that folds the panel away, as the properties heading does.
    const heading = el.createDiv({
      cls: "shelftype-panel-heading",
      attr: { role: "button", tabindex: "0", "aria-label": "Fold fields" },
    });
    setIcon(
      heading.createDiv({ cls: "collapse-indicator collapse-icon" }),
      "right-triangle",
    );
    heading.createDiv({ cls: "shelftype-panel-title", text: title });
    const toggleFold = () =>
      this.setCollapsed(file.path, !this.collapsed.get(file.path));
    heading.addEventListener("click", toggleFold);
    heading.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        toggleFold();
      }
    });
    this.showFold(el, file.path);
    const body = el.createDiv({ cls: "shelftype-panel-body" });
    parent.addClass("shelftype-has-panel");
    const rename = body.createDiv({ cls: "shelftype-rename" });
    rename.hide();

    const saves = new Map<string, ReturnType<typeof debounce>>();
    const host: EditorHost = {
      app: this.host.app,
      linkCandidates: field => this.host.linkCandidates(field, file),
      get sourcePath() {
        return file.path;
      },
    };
    const rows = buildFieldRows(body, host, fields, (field, final) => {
      let save = saves.get(field.name);
      if (!save) {
        save = debounce(() => void this.write(view, field), 500, true);
        saves.set(field.name, save);
      }
      // Only edited inputs are marked. Keep existing violations when a
      // sibling changes, but cancel pending saves during an invalid edit.
      const editor = rows.get(field.name)?.editor;
      if (
        editor?.el.querySelector('input[type="number"][aria-invalid="true"]')
      ) {
        save.cancel();
        return;
      }
      if (final) {
        save.cancel();
        void this.write(view, field).then(() => this.renameIfAuto(file));
      } else {
        save();
      }
    });

    // Reclassify on toggle so rows stay put while the user edits them.
    const toggle = body.createEl("button", {
      cls: "shelftype-empty-toggle clickable-icon",
      attr: { type: "button" },
    });
    const show = (on: boolean) => {
      const frontmatter = this.frontmatter(file);
      let empty = 0;
      for (const [name, row] of rows) {
        // Edits can precede the metadata cache. For untouched fields keep
        // the distinction between a missing value and an unchecked checkbox.
        const value = saves.has(name)
          ? row.editor.getValue()
          : frontmatter[name];
        const hide = !row.field.required && isEmpty(value);
        row.el.toggleClass("shelftype-field-empty", hide);
        if (hide) empty++;
      }
      el.toggleClass("shelftype-show-empty", on);
      toggle.toggle(empty > 0);
      toggle.setText(
        on
          ? "Hide empty fields"
          : `Show ${empty} empty ${empty === 1 ? "field" : "fields"}`,
      );
    };
    show(this.showEmpty);
    toggle.addEventListener("click", () => {
      this.showEmpty = !this.showEmpty;
      show(this.showEmpty);
    });

    const buttons = new Map<string, HTMLButtonElement>();
    if (actions.length > 0) {
      const bar = body.createDiv({ cls: "shelftype-actions" });
      for (const action of actions) {
        const button = bar.createEl("button", {
          cls: "shelftype-action",
          text: action.label,
          attr: { type: "button", "data-action": action.id },
        });
        if (action.style === "primary") button.addClass("mod-cta");
        button.addEventListener("click", () => {
          const current = this.app.vault.getAbstractFileByPath(file.path);
          if (current instanceof TFile) {
            runAction(this.app, current, action)
              .then(async () => {
                if (action.do === "set") await this.renameIfAuto(current);
              })
              .catch((error: Error) => {
                new Notice(error.message, 10000);
              });
          }
        });
        buttons.set(action.id, button);
      }
    }

    const mounted: Mounted = {
      key,
      file,
      el,
      rename,
      rows,
      buttons,
      saves,
      // Obsidian redraws its rows when frontmatter changes, so hide again.
      observer: new MutationObserver(() => {
        const now = el.parentElement;
        if (now) this.hideOwnedRows(mounted, now);
      }),
      observed: null,
    };
    this.mounted.set(view, mounted);
    return mounted;
  }

  /**
   * Under each field, what is wrong with it as saved: a value that does not
   * fit the field as its type defines it now, a link whose target does not
   * exist or has another type, or a computed link that is stale.
   */
  private showProblems(
    mounted: Mounted,
    frontmatter: Record<string, unknown>,
  ): void {
    const { file } = mounted;
    const byField = new Map<string, FieldProblem[]>();
    for (const problem of [
      ...this.objects.noteValueProblems(file, frontmatter),
      ...this.objects.noteLinkProblems(file, frontmatter),
    ]) {
      byField.set(problem.field, [
        ...(byField.get(problem.field) ?? []),
        problem,
      ]);
    }
    const set = (name: string, value: unknown) =>
      void this.objects
        .setField(file, name, value, true)
        .catch((error: Error) => new Notice(error.message, 10000));
    const update = (problem: FieldProblem): ProblemButton | undefined => {
      if (problem.kind === "relation") {
        return {
          text: "Update",
          run: () =>
            set(problem.field, (problem as RelationProblem).expected ?? ""),
        };
      }
      if (problem.kind !== "required") return undefined;
      const value = this.objects.defaultsFor(file, frontmatter)[problem.field];
      return value === undefined
        ? undefined
        : { text: "Fill default", run: () => set(problem.field, value) };
    };
    for (const [name, row] of mounted.rows) {
      showRowProblems(row, byField.get(name) ?? [], update);
    }
  }

  /** Hide Obsidian's property rows for the fields the panel edits. */
  private hideOwnedRows(mounted: Mounted, parent: HTMLElement): void {
    const container = parent.querySelector(":scope > .metadata-container");
    if (container !== mounted.observed) {
      mounted.observer.disconnect();
      mounted.observed = container;
      if (container) {
        mounted.observer.observe(container, { childList: true, subtree: true });
      }
    }
    if (!container) return;
    const owned = new Set([...mounted.rows.keys()].map(n => n.toLowerCase()));
    for (const row of Array.from(
      container.querySelectorAll<HTMLElement>(".metadata-property"),
    )) {
      const name = row.dataset.propertyKey?.toLowerCase() ?? "";
      const hide = owned.has(name);
      if (row.hasClass("shelftype-owned") !== hide) {
        row.toggleClass("shelftype-owned", hide);
      }
    }
  }

  /**
   * Show what the note's fields would name it, when that is not its name:
   * a button to rename it, or why it cannot be.
   */
  private showRename(mounted: Mounted): void {
    const { file, rename } = mounted;
    const target = this.objects.renameTarget(file);
    if (!target || target.mode === "never") {
      rename.hide();
      return;
    }
    const name = target.path.split("/").pop()?.replace(/\.md$/, "") ?? "";
    const state = JSON.stringify([target.path, target.taken]);
    if (rename.dataset.state === state && rename.isShown()) return;
    rename.dataset.state = state;
    rename.empty();
    rename.show();
    rename.createSpan({
      cls: "shelftype-rename-text",
      text: target.taken
        ? `Its fields name this note "${name}", but a note by that name already exists.`
        : `Its fields name this note "${name}".`,
    });
    if (target.taken) return;
    const button = rename.createEl("button", {
      cls: "shelftype-rename-button",
      text: "Rename",
      attr: { type: "button" },
    });
    button.addEventListener("click", () => {
      button.disabled = true;
      this.objects
        .refile(file)
        .catch((error: Error) => new Notice(error.message, 10000))
        .finally(() => (button.disabled = false));
    });
  }

  /** After a finished edit: rename the note if its type says to. */
  private async renameIfAuto(file: TFile): Promise<void> {
    if (this.app.vault.getAbstractFileByPath(file.path) !== file) return;
    try {
      await this.objects.renameIfAuto(file);
    } catch (error) {
      new Notice((error as Error).message, 10000);
    }
  }

  private async write(view: MarkdownView, field: FieldDef): Promise<void> {
    const mounted = this.mounted.get(view);
    const row = mounted?.rows.get(field.name);
    const file = mounted?.file;
    if (
      !row ||
      !file ||
      this.app.vault.getAbstractFileByPath(file.path) !== file
    ) {
      return;
    }
    // Parts of the value that do not fit, such as an option that was taken
    // out of the type, are saved as they were and flagged under the field.
    const raw = row.editor.getValue();
    const value = isEmpty(raw) ? undefined : normalizeKeeping(field, raw);
    const current = this.frontmatter(file)[field.name];
    if (JSON.stringify(current ?? null) === JSON.stringify(value ?? null)) {
      return;
    }
    // An emptied field stays in frontmatter as an empty value of its kind,
    // so the key keeps its place.
    const empty = field.type === "list" ? [] : "";
    await this.objects.setField(
      file,
      field.name,
      isEmpty(value) && current !== undefined ? empty : value,
      true,
    );
  }
}
