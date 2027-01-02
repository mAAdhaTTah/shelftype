import type { FieldDef } from "../../core/schema";
import { isEmpty } from "../../core/values";
import type {
  CreateEditor,
  EditorFactory,
  EditorHost,
  FieldEditor,
  OnChange,
} from "./types";

function objectEditor(
  host: EditorHost,
  field: FieldDef,
  onChange: OnChange,
  createFieldEditor: CreateEditor,
): FieldEditor {
  const el = createDiv({ cls: "shelftype-object" });
  // An untouched blank control can represent either a missing key or an empty value.
  let record: Record<string, unknown> = {};
  const changed = new Set<string>();
  const parts = (field.fields ?? []).map(sub => {
    const cell = el.createEl("label", { cls: "shelftype-object-field" });
    cell.createSpan({ cls: "shelftype-object-label", text: sub.label });
    const editor = createFieldEditor(host, sub, final => {
      changed.add(sub.name);
      onChange(final);
    });
    cell.appendChild(editor.el);
    return { sub, editor };
  });
  return {
    el,
    getValue: () => {
      const out = { ...record };
      for (const { sub, editor } of parts) {
        if (!changed.has(sub.name)) continue;
        const v = editor.getValue();
        if (isEmpty(v)) delete out[sub.name];
        else out[sub.name] = v;
      }
      return Object.keys(out).length > 0 ? out : undefined;
    },
    setValue: value => {
      changed.clear();
      record =
        typeof value === "object" && value !== null && !Array.isArray(value)
          ? (value as Record<string, unknown>)
          : {};
      for (const { sub, editor } of parts) editor.setValue(record[sub.name]);
    },
    validations: at =>
      parts.flatMap(
        ({ sub, editor }) => editor.validations?.(`${at}.${sub.name}`) ?? [],
      ),
    isBusy: () => parts.some(p => p.editor.isBusy()),
    focus: () => parts[0]?.editor.focus(),
  };
}

export const objectField: EditorFactory = (
  wrap,
  host,
  field,
  onChange,
  create,
) => {
  const editor = objectEditor(host, field, onChange, create);
  wrap.appendChild(editor.el);
  return { ...editor, el: wrap };
};
