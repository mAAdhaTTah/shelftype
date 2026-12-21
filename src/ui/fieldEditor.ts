/**
 * One editor per field type, shared by the creation dialog and the fields panel, so a field
 * looks and behaves the same wherever it is edited.
 */
import { AbstractInputSuggest, App, Notice, setIcon, TFile } from "obsidian";
import type { FieldDef } from "../core/schema";
import { valueToText } from "../core/template";
import { isEmpty, linkTarget, toLink } from "../core/values";

export interface EditorHost {
  app: App;
  /** Notes a link field may point at. */
  linkCandidates(field: FieldDef, currentFile?: TFile): Promise<TFile[]>;
}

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

function inputEditor(
  parent: HTMLElement,
  input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  read: (raw: string) => unknown,
  write: (value: unknown) => string,
  onChange: OnChange,
): FieldEditor {
  input.addEventListener("input", () => onChange(false));
  input.addEventListener("change", () => onChange(true));
  return {
    el: parent,
    getValue: () => read(input.value),
    setValue: value => {
      const next = write(value);
      if (input.value !== next) input.value = next;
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
  return {
    el,
    getValue: () => {
      const out: Record<string, unknown> = {};
      for (const { sub, editor } of parts) {
        const v = editor.getValue();
        if (!isEmpty(v)) out[sub.name] = v;
      }
      return Object.keys(out).length > 0 ? out : undefined;
    },
    setValue: value => {
      const record =
        typeof value === "object" && value !== null && !Array.isArray(value)
          ? (value as Record<string, unknown>)
          : {};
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
      input.addEventListener("change", () => onChange(true));
      return {
        el: wrap,
        getValue: () => input.checked,
        setValue: value => (input.checked = value === true),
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
      return inputEditor(wrap, input, emptyToUndefined, asText, onChange);
    }
    case "link": {
      const input = wrap.createEl("input", {
        type: "text",
        attr: {
          "aria-label": field.label,
          placeholder: field.to ? `Find a ${field.to}` : "Find a note",
        },
      });
      new NoteSuggest(
        host.app,
        input,
        () => host.linkCandidates(field),
        field,
        () => onChange(true),
      );
      return inputEditor(
        wrap,
        input,
        raw => (raw.trim() === "" ? undefined : toLink(raw)),
        v => linkTarget(asText(v)),
        onChange,
      );
    }
    case "list": {
      const editor = listEditor(host, field, onChange);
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
