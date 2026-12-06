/**
 * Inline widgets: field editors and action buttons that live in rendered
 * markdown and read and write the frontmatter of the note they appear on.
 *
 * Two spellings, usable in a type's header or footer, or in any note of the
 * type:
 *
 *   `field:first_name`   `action:remove-from-inbox`      (inline code)
 *
 *   ```shelftype
 *   field: emails
 *   label: Emails
 *   ```
 *
 * The widget comes from the field's type, so nothing restates it.
 */
import {
  App,
  debounce,
  MarkdownPostProcessorContext,
  MarkdownRenderChild,
  parseYaml,
  Plugin,
  TFile,
} from "obsidian";
import { actionApplies, runAction } from "../actions";
import { mergeActions } from "../core/schema";
import { isEmpty, normalizeValue } from "../core/values";
import type { ObjectService } from "../objects";
import type { TypeRegistry } from "../registry";
import {
  createFieldEditor,
  type EditorHost,
  type FieldEditor,
} from "./fieldEditor";

interface Deps {
  app: App;
  objects: ObjectService;
  registry: TypeRegistry;
  host: EditorHost;
}

const INLINE_RE = /^(field|action):\s*([A-Za-z0-9_-]+)$/;

abstract class Widget extends MarkdownRenderChild {
  constructor(
    el: HTMLElement,
    protected deps: Deps,
    protected sourcePath: string,
  ) {
    super(el);
  }

  protected get file(): TFile | null {
    const file = this.deps.app.vault.getAbstractFileByPath(this.sourcePath);
    return file instanceof TFile ? file : null;
  }

  onload(): void {
    this.registerEvent(
      this.deps.app.metadataCache.on("changed", file => {
        if (file.path === this.sourcePath) this.refresh();
      }),
    );
    this.registerEvent(this.deps.registry.on("change", () => this.refresh()));
    this.refresh();
  }

  protected placeholder(text: string): void {
    this.containerEl.empty();
    this.containerEl.createSpan({ cls: "shelftype-missing", text });
  }

  protected abstract refresh(): void;
}

class FieldWidget extends Widget {
  private editor: FieldEditor | null = null;
  /** The definition the editor was built from, to notice when it changes. */
  private built = "";
  private save = debounce(() => void this.write(), 500, true);

  constructor(
    el: HTMLElement,
    deps: Deps,
    sourcePath: string,
    private name: string,
    private label: string | boolean,
  ) {
    super(el, deps, sourcePath);
  }

  private frontmatter(): Record<string, unknown> {
    const file = this.file;
    return (
      (file && this.deps.app.metadataCache.getFileCache(file)?.frontmatter) ??
      {}
    );
  }

  protected refresh(): void {
    const file = this.file;
    const field = file
      ? this.deps.objects.fieldsOf(file).find(f => f.name === this.name)
      : undefined;
    if (!field) {
      this.editor = null;
      this.built = "";
      this.placeholder(`field: ${this.name}`);
      return;
    }
    const signature = JSON.stringify(field);
    if (!this.editor || this.built !== signature) {
      this.built = signature;
      this.containerEl.empty();
      this.containerEl.dataset.field = field.name;
      if (this.label !== false) {
        this.containerEl.createDiv({
          cls: "shelftype-widget-label",
          text: typeof this.label === "string" ? this.label : field.label,
        });
      }
      this.editor = createFieldEditor(this.deps.host, field, final => {
        if (final) {
          this.save.cancel();
          void this.write();
        } else {
          this.save();
        }
      });
      this.containerEl.appendChild(this.editor.el);
    }
    if (!this.editor.isBusy())
      this.editor.setValue(this.frontmatter()[this.name]);
  }

  private async write(): Promise<void> {
    const file = this.file;
    const field = file
      ? this.deps.objects.fieldsOf(file).find(f => f.name === this.name)
      : undefined;
    if (!file || !field || !this.editor) return;
    let value: unknown;
    try {
      const raw = this.editor.getValue();
      value = isEmpty(raw) ? undefined : normalizeValue(field, raw);
      this.containerEl.removeClass("shelftype-invalid");
    } catch {
      this.containerEl.addClass("shelftype-invalid");
      return;
    }
    const current = this.frontmatter()[this.name];
    if (JSON.stringify(current ?? null) === JSON.stringify(value ?? null)) {
      return;
    }
    // An emptied field stays in frontmatter as an empty value of its kind,
    // so the property does not vanish from under the user.
    const empty = field.type === "list" ? [] : "";
    await this.deps.objects.setField(
      file,
      this.name,
      isEmpty(value) && current !== undefined ? empty : value,
      true,
    );
  }

  onunload(): void {
    this.save.run();
  }
}

class ActionWidget extends Widget {
  private button: HTMLButtonElement | null = null;

  constructor(
    el: HTMLElement,
    deps: Deps,
    sourcePath: string,
    private id: string,
  ) {
    super(el, deps, sourcePath);
  }

  protected refresh(): void {
    const file = this.file;
    const action = file
      ? mergeActions(this.deps.objects.typesOf(file)).find(
          a => a.id === this.id,
        )
      : undefined;
    if (!file || !action) {
      this.button = null;
      this.placeholder(`action: ${this.id}`);
      return;
    }
    if (!this.button) {
      this.containerEl.empty();
      this.button = this.containerEl.createEl("button", {
        cls: "shelftype-action",
        attr: { type: "button", "data-action": action.id },
      });
      this.button.addEventListener("click", () => {
        const current = this.file;
        const now = current
          ? mergeActions(this.deps.objects.typesOf(current)).find(
              a => a.id === this.id,
            )
          : undefined;
        if (current && now) void runAction(this.deps.app, current, now);
      });
    }
    this.button.setText(action.label);
    this.button.toggleClass("mod-cta", action.style === "primary");
    this.button.disabled = !actionApplies(
      action,
      this.deps.objects.tagsOf(file),
    );
  }
}

export function registerWidgets(plugin: Plugin, deps: Deps): void {
  const mount = (
    el: HTMLElement,
    ctx: MarkdownPostProcessorContext,
    kind: string,
    name: string,
    label: string | boolean,
  ) => {
    el.addClass("shelftype-widget", `shelftype-widget-${kind}`);
    ctx.addChild(
      kind === "action"
        ? new ActionWidget(el, deps, ctx.sourcePath, name)
        : new FieldWidget(el, deps, ctx.sourcePath, name, label),
    );
  };

  plugin.registerMarkdownCodeBlockProcessor("shelftype", (source, el, ctx) => {
    let spec: unknown;
    try {
      spec = parseYaml(source);
    } catch {
      spec = null;
    }
    const record =
      typeof spec === "object" && spec !== null
        ? (spec as Record<string, unknown>)
        : {};
    const label =
      typeof record.label === "string" || record.label === true
        ? record.label
        : false;
    const fields =
      typeof record.field === "string"
        ? [record.field]
        : Array.isArray(record.fields)
          ? record.fields.filter((f): f is string => typeof f === "string")
          : [];
    const actions =
      typeof record.action === "string"
        ? [record.action]
        : Array.isArray(record.actions)
          ? record.actions.filter((a): a is string => typeof a === "string")
          : [];
    if (fields.length === 0 && actions.length === 0) {
      el.createSpan({
        cls: "shelftype-missing",
        text: "A shelftype block needs field: <name> or action: <id>",
      });
      return;
    }
    el.addClass("shelftype-block");
    for (const name of fields) {
      // Several fields in one block each show their own label.
      const shown = fields.length > 1 && label === false ? true : label;
      mount(el.createDiv(), ctx, "field", name, shown);
    }
    for (const id of actions) mount(el.createSpan(), ctx, "action", id, false);
  });

  plugin.registerMarkdownPostProcessor((el, ctx) => {
    for (const code of Array.from(el.querySelectorAll("code"))) {
      if (code.parentElement?.tagName === "PRE") continue;
      const match = INLINE_RE.exec(code.textContent?.trim() ?? "");
      if (!match?.[1] || !match[2]) continue;
      const span = createSpan({ cls: "shelftype-inline" });
      code.replaceWith(span);
      mount(span, ctx, match[1], match[2], false);
    }
  });
}
