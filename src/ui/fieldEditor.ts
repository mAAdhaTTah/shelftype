/**
 * One editor per field type, shared by the creation dialog and the fields panel, so a field
 * looks and behaves the same wherever it is edited.
 */
import {
  AbstractInputSuggest,
  App,
  Keymap,
  Notice,
  setIcon,
  TFile,
} from "obsidian";
import type { LinkProblem } from "../core/links";
import type { FieldDef } from "../core/schema";
import { valueToText } from "../core/template";
import { isEmpty, linkTarget, toLink } from "../core/values";

export interface EditorHost {
  app: App;
  /** Notes a link field may point at. */
  linkCandidates(field: FieldDef, currentFile?: TFile): Promise<TFile[]>;
  /** The note being edited, which links resolve from. None in a creation dialog. */
  sourcePath?: string;
  /** Open a clicked link in a new tab, so a dialog in front is not lost. */
  openInNewTab?: boolean;
  /** The problems with the links in a field's value. */
  checkLinks?(field: FieldDef, value: unknown): LinkProblem[];
}

/** The id the editor's links use for Page preview's hover setting. */
export const HOVER_SOURCE = "shelftype";

export interface FieldEditor {
  el: HTMLElement;
  getValue(): unknown;
  setValue(value: unknown): void;
  /** True while the user is in the middle of editing. */
  isBusy(): boolean;
  focus(): void;
}

/** `changed(final)`: final is false while the user is still typing. */
type OnChange = (final: boolean) => void;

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

  protected async getSuggestions(query: string): Promise<TFile[]> {
    const q = query.toLowerCase();
    const files =
      this.field.query === undefined
        ? await this.candidates()
        : await (this.pending ??= this.queryFiles());
    const matches = files.filter(f => f.basename.toLowerCase().includes(q));
    if (this.field.query === undefined) {
      matches.sort((a, b) => a.basename.localeCompare(b.basename));
    }
    return matches.slice(0, 50);
  }

  renderSuggestion(file: TFile, el: HTMLElement): void {
    el.setText(file.basename);
  }

  selectSuggestion(file: TFile): void {
    this.setValue(file.basename);
    this.picked();
    this.close();
  }
}

/**
 * A value the input cannot show, such as `abc` in a number field or a date
 * written another way, is kept and handed back until the user edits the
 * input, so saving another part of the note never loses it. Problems with
 * it are shown under the field.
 */
function inputEditor(
  parent: HTMLElement,
  input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  read: (raw: string) => unknown,
  write: (value: unknown) => string,
  onChange: OnChange,
  /** Called with the text about to be shown, before it is. */
  prepare?: (next: string) => void,
): FieldEditor {
  let kept: unknown;
  input.addEventListener("input", () => {
    kept = undefined;
    onChange(false);
  });
  input.addEventListener("change", () => {
    kept = undefined;
    onChange(true);
  });
  return {
    el: parent,
    getValue: () => (kept === undefined ? read(input.value) : kept),
    setValue: value => {
      const next = write(value);
      prepare?.(next);
      if (input.value !== next) input.value = next;
      kept = !isEmpty(value) && isEmpty(read(input.value)) ? value : undefined;
    },
    isBusy: () => input.doc.activeElement === input,
    focus: () => input.focus(),
  };
}

const asText = valueToText;

function listEditor(
  host: EditorHost,
  field: FieldDef,
  onChange: OnChange,
): FieldEditor {
  const item = field.of ?? {
    name: "item",
    type: "text" as const,
    label: "Item",
    required: false,
  };
  const el = createDiv({ cls: "shelftype-list" });
  const rowsEl = el.createDiv({ cls: "shelftype-list-rows" });
  let rows: FieldEditor[] = [];

  const addRow = (value: unknown): FieldEditor => {
    const rowEl = rowsEl.createDiv({ cls: "shelftype-list-row" });
    const editor = createFieldEditor(host, item, onChange);
    editor.setValue(value);
    rowEl.appendChild(editor.el);
    const remove = rowEl.createEl("button", {
      cls: "clickable-icon shelftype-list-remove",
      attr: { "aria-label": `Remove from ${field.label}`, type: "button" },
    });
    setIcon(remove, "x");
    remove.addEventListener("click", () => {
      rows = rows.filter(r => r !== editor);
      rowEl.remove();
      onChange(true);
    });
    rows.push(editor);
    return editor;
  };

  const add = el.createEl("button", {
    cls: "shelftype-list-add",
    text: `Add ${item.type === "link" && item.to ? item.to : "item"}`,
    attr: { type: "button" },
  });
  add.addEventListener("click", () => addRow(undefined).focus());

  return {
    el,
    getValue: () => rows.map(r => r.getValue()).filter(v => !isEmpty(v)),
    setValue: value => {
      const next = Array.isArray(value) ? value : isEmpty(value) ? [] : [value];
      const current = rows.map(r => r.getValue()).filter(v => !isEmpty(v));
      if (JSON.stringify(current) === JSON.stringify(next)) return;
      rowsEl.empty();
      rows = [];
      for (const v of next) addRow(v);
    },
    isBusy: () => rows.some(r => r.isBusy()),
    focus: () => (rows[0] ?? { focus: () => add.focus() }).focus(),
  };
}

/**
 * Links are found in a search box and added with a button. Each added link
 * shows as a clickable pill with an X that removes it. A single link field
 * holds one pill, and hides the search box while it is filled. A link
 * Shelftype computes (`relation`) is only shown, to follow.
 */
function linkEditor(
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
      placeholder: item.to ? `Find a ${item.to}` : "Find a note",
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

  // Picking a suggestion only fills the box: Add (or Enter) commits it.
  const suggest = new NoteSuggest(
    app,
    input,
    () => host.linkCandidates(item),
    item,
    () => syncControls(),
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

function objectEditor(
  host: EditorHost,
  field: FieldDef,
  onChange: OnChange,
): FieldEditor {
  const el = createDiv({ cls: "shelftype-object" });
  const parts = (field.fields ?? []).map(sub => {
    const cell = el.createEl("label", { cls: "shelftype-object-field" });
    cell.createSpan({ cls: "shelftype-object-label", text: sub.label });
    const editor = createFieldEditor(host, sub, onChange);
    cell.appendChild(editor.el);
    return { sub, editor };
  });
  // Keys the field does not define are not shown, but kept in the value.
  let extra: Record<string, unknown> = {};
  return {
    el,
    getValue: () => {
      const out: Record<string, unknown> = {};
      for (const { sub, editor } of parts) {
        const v = editor.getValue();
        if (!isEmpty(v)) out[sub.name] = v;
      }
      Object.assign(out, extra);
      return Object.keys(out).length > 0 ? out : undefined;
    },
    setValue: value => {
      const record =
        typeof value === "object" && value !== null && !Array.isArray(value)
          ? (value as Record<string, unknown>)
          : {};
      const names = new Set(parts.map(p => p.sub.name));
      extra = Object.fromEntries(
        Object.entries(record).filter(([key]) => !names.has(key)),
      );
      for (const { sub, editor } of parts) editor.setValue(record[sub.name]);
    },
    isBusy: () => parts.some(p => p.editor.isBusy()),
    focus: () => parts[0]?.editor.focus(),
  };
}

export function createFieldEditor(
  host: EditorHost,
  field: FieldDef,
  onChange: OnChange,
): FieldEditor {
  const wrap = createSpan({
    cls: `shelftype-editor shelftype-editor-${field.type}`,
  });
  const emptyToUndefined = (raw: string) => (raw === "" ? undefined : raw);
  switch (field.type) {
    case "textarea": {
      const input = wrap.createEl("textarea", {
        attr: { rows: "4", "aria-label": field.label },
      });
      return inputEditor(wrap, input, emptyToUndefined, asText, onChange);
    }
    case "number": {
      const input = wrap.createEl("input", {
        type: "number",
        attr: { "aria-label": field.label, step: "any" },
      });
      return inputEditor(
        wrap,
        input,
        raw => (raw.trim() === "" ? undefined : Number(raw)),
        asText,
        onChange,
      );
    }
    case "boolean": {
      const input = wrap.createEl("input", {
        type: "checkbox",
        attr: { "aria-label": field.label },
      });
      // A value that is neither true nor false is kept until it is clicked.
      let kept: unknown;
      input.addEventListener("change", () => {
        kept = undefined;
        onChange(true);
      });
      return {
        el: wrap,
        getValue: () => (kept === undefined ? input.checked : kept),
        setValue: value => {
          input.checked = value === true;
          kept =
            isEmpty(value) || typeof value === "boolean" ? undefined : value;
        },
        isBusy: () => false,
        focus: () => input.focus(),
      };
    }
    case "date": {
      const input = wrap.createEl("input", {
        type: "date",
        attr: { "aria-label": field.label },
      });
      return inputEditor(
        wrap,
        input,
        emptyToUndefined,
        v => asText(v).slice(0, 10),
        onChange,
      );
    }
    case "datetime": {
      const input = wrap.createEl("input", {
        type: "datetime-local",
        attr: { "aria-label": field.label },
      });
      return inputEditor(
        wrap,
        input,
        raw => (raw === "" ? undefined : raw.replace("T", " ")),
        v => asText(v).replace(" ", "T").slice(0, 16),
        onChange,
      );
    }
    case "select": {
      const input = wrap.createEl("select", {
        cls: "dropdown",
        attr: { "aria-label": field.label },
      });
      input.createEl("option", { value: "", text: "" });
      for (const option of field.options ?? []) {
        input.createEl("option", { value: option.value, text: option.label });
      }
      // A saved value that is no longer an option is shown as it is, so it
      // stays in the note until another is picked.
      const known = new Set(["", ...(field.options ?? []).map(o => o.value)]);
      const prepare = (next: string) => {
        for (const old of Array.from(input.querySelectorAll("[data-stale]"))) {
          if (old.getAttribute("value") !== next) old.remove();
        }
        if (known.has(next) || input.querySelector("[data-stale]")) return;
        input.createEl("option", {
          value: next,
          text: `${next} (not an option)`,
          attr: { "data-stale": "" },
        });
      };
      return inputEditor(
        wrap,
        input,
        emptyToUndefined,
        asText,
        onChange,
        prepare,
      );
    }
    case "link": {
      const editor = linkEditor(host, field, field, false, onChange);
      wrap.appendChild(editor.el);
      return { ...editor, el: wrap };
    }
    case "list": {
      const editor =
        field.of?.type === "link"
          ? linkEditor(host, field, field.of, true, onChange)
          : listEditor(host, field, onChange);
      wrap.appendChild(editor.el);
      return { ...editor, el: wrap };
    }
    case "object": {
      const editor = objectEditor(host, field, onChange);
      wrap.appendChild(editor.el);
      return { ...editor, el: wrap };
    }
    default: {
      const input = wrap.createEl("input", {
        type: "text",
        attr: { "aria-label": field.label },
      });
      return inputEditor(wrap, input, emptyToUndefined, asText, onChange);
    }
  }
}
