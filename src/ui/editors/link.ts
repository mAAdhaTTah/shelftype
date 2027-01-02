import {
  AbstractInputSuggest,
  App,
  Keymap,
  Notice,
  setIcon,
  TFile,
} from "obsidian";
import type { FieldDef } from "../../core/schema";
import { isEmpty, linkTarget, toLink } from "../../core/values";
import { asText } from "./input";
import {
  HOVER_SOURCE,
  type EditorFactory,
  type EditorHost,
  type FieldEditor,
  type OnChange,
} from "./types";

class NoteSuggest extends AbstractInputSuggest<TFile> {
  private pending?: Promise<TFile[]>;

  constructor(
    app: App,
    private input: HTMLInputElement,
    private candidates: () => Promise<TFile[]>,
    private field: FieldDef,
    private picked: () => void,
  ) {
    super(app, input);
    // Reuse a vault-wide query while typing. Refresh on the next visit.
    input.addEventListener("blur", () => {
      this.pending = undefined;
    });
  }

  private async queryFiles(): Promise<TFile[]> {
    try {
      return await this.candidates();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      new Notice(
        `Link suggestions unavailable for ${this.field.label}: ${reason}`,
      );
      return [];
    }
  }

  // Use vault paths even before a new note has a source folder.
  private target(file: TFile): string {
    return this.field.extensions ? file.path : file.basename;
  }

  protected async getSuggestions(query: string): Promise<TFile[]> {
    const q = query.toLowerCase();
    const files =
      this.field.query === undefined
        ? await this.candidates()
        : await (this.pending ??= this.queryFiles());
    const matches = files.filter(f => this.target(f).toLowerCase().includes(q));
    if (this.field.query === undefined) {
      matches.sort((a, b) => this.target(a).localeCompare(this.target(b)));
    }
    return matches.slice(0, 50);
  }

  renderSuggestion(file: TFile, el: HTMLElement): void {
    el.setText(this.target(file));
  }

  selectSuggestion(file: TFile): void {
    this.setValue(this.target(file));
    this.picked();
    this.close();
  }
}

/**
 * List picks are added immediately. Typed links use Add or Enter. Each link
 * shows as a clickable pill with an X that removes it. A single link field
 * holds one pill, and hides the search box while it is filled. A link
 * Shelftype computes (`relation`) is only shown, to follow.
 */
export function linkEditor(
  host: EditorHost,
  field: FieldDef,
  item: FieldDef,
  multiple: boolean,
  onChange: OnChange,
): FieldEditor {
  const readOnly = item.relation !== undefined;
  const { app } = host;
  // Read when used: the note being edited can be renamed under the editor.
  const source = () => host.sourcePath ?? "";
  const el = createDiv({ cls: "shelftype-links" });
  el.toggleClass("shelftype-links-readonly", readOnly);
  const pillsEl = el.createDiv({ cls: "shelftype-link-pills" });
  const addRow = el.createDiv({ cls: "shelftype-link-add-row" });
  const input = addRow.createEl("input", {
    type: "text",
    attr: {
      "aria-label": field.label,
      placeholder: item.extensions
        ? "Find a file"
        : item.to
          ? `Find a ${item.to}`
          : "Find a note",
    },
  });
  const addButton = addRow.createEl("button", {
    cls: "shelftype-link-add",
    text: "Add",
    attr: { type: "button", "aria-label": `Add to ${field.label}` },
  });
  let links: string[] = [];

  const syncControls = () => {
    addButton.disabled = input.value.trim() === "";
    addRow.toggleClass(
      "shelftype-hidden",
      readOnly || (!multiple && links.length > 0),
    );
  };

  const render = () => {
    pillsEl.empty();
    for (const link of links) {
      const target = linkTarget(link);
      const pill = pillsEl.createDiv({ cls: "shelftype-link-pill" });
      const anchor = pill.createEl("a", {
        cls: "internal-link",
        text: target,
        href: target,
        attr: { "data-href": target },
      });
      if (!app.metadataCache.getFirstLinkpathDest(target, source())) {
        anchor.addClass("is-unresolved");
      }
      anchor.addEventListener("click", event => {
        event.preventDefault();
        const newLeaf = host.openInNewTab ? "tab" : Keymap.isModEvent(event);
        void app.workspace.openLinkText(target, source(), newLeaf);
      });
      anchor.addEventListener("auxclick", event => {
        if (event.button !== 1) return;
        event.preventDefault();
        void app.workspace.openLinkText(target, source(), "tab");
      });
      anchor.addEventListener("mouseover", event => {
        app.workspace.trigger("hover-link", {
          event,
          source: HOVER_SOURCE,
          hoverParent: { hoverPopover: null },
          targetEl: anchor,
          linktext: target,
          sourcePath: source(),
        });
      });
      if (readOnly) continue;
      const remove = pill.createEl("button", {
        cls: "clickable-icon shelftype-link-remove",
        attr: { "aria-label": `Remove ${target}`, type: "button" },
      });
      setIcon(remove, "x");
      remove.addEventListener("click", () => {
        links = links.filter(l => l !== link);
        render();
        onChange(true);
        if (!multiple) input.focus();
      });
    }
    syncControls();
  };

  const add = () => {
    const raw = input.value.trim();
    if (raw === "") return;
    const link = toLink(raw);
    const target = linkTarget(link);
    if (!links.some(l => linkTarget(l) === target)) {
      links = multiple ? [...links, link] : [link];
    }
    input.value = "";
    // A name typed out in full leaves the list open on a stale match.
    suggest.close();
    render();
    onChange(true);
    if (multiple) input.focus();
  };

  // Single links still wait for confirmation before hiding the search box.
  const suggest = new NoteSuggest(
    app,
    input,
    () => host.linkCandidates(item),
    item,
    multiple ? add : syncControls,
  );
  input.addEventListener("input", syncControls);
  input.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing) return;
    // Keep Enter from submitting the dialog's form.
    event.preventDefault();
    add();
  });
  addButton.addEventListener("click", add);
  render();

  return {
    el,
    getValue: () => (multiple ? [...links] : links[0]),
    setValue: value => {
      const raw = Array.isArray(value) ? value : isEmpty(value) ? [] : [value];
      const next = raw
        .map(v => asText(v).trim())
        .filter(v => v !== "")
        .map(toLink)
        .slice(0, multiple ? undefined : 1);
      if (JSON.stringify(next) === JSON.stringify(links)) return;
      links = next;
      render();
    },
    isBusy: () => input.doc.activeElement === input,
    focus: () => {
      if (addRow.hasClass("shelftype-hidden")) {
        pillsEl.querySelector("a")?.focus();
      } else {
        input.focus();
      }
    },
  };
}

export const linkField: EditorFactory = (wrap, host, field, onChange) => {
  const editor = linkEditor(host, field, field, false, onChange);
  wrap.appendChild(editor.el);
  return { ...editor, el: wrap };
};
