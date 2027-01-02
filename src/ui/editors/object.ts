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
