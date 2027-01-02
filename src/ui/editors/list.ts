import { setIcon } from "obsidian";
import type { FieldDef } from "../../core/schema";
import { isEmpty } from "../../core/values";
import { linkEditor } from "./link";
import type {
  CreateEditor,
  EditorFactory,
  EditorHost,
  FieldEditor,
  OnChange,
} from "./types";

function listEditor(
  host: EditorHost,
  field: FieldDef,
  onChange: OnChange,
  createFieldEditor: CreateEditor,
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
    validations: at =>
      rows.flatMap(
        (editor, i) => editor.validations?.(`${at}[${i + 1}]`) ?? [],
      ),
    isBusy: () => rows.some(r => r.isBusy()),
    focus: () => (rows[0] ?? { focus: () => add.focus() }).focus(),
  };
}

/** A list of links is a row of pills; any other list, a row per item. */
export const listField: EditorFactory = (
  wrap,
  host,
  field,
  onChange,
  create,
) => {
  const editor =
    field.of?.type === "link"
      ? linkEditor(host, field, field.of, true, onChange)
      : listEditor(host, field, onChange, create);
  wrap.appendChild(editor.el);
  return { ...editor, el: wrap };
};
