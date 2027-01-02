import type { FieldDef, FieldType } from "../../core/schema";
import { booleanField } from "./boolean";
import { dateField, datetimeField } from "./date";
import { linkField } from "./link";
import { listField } from "./list";
import { numberField } from "./number";
import { objectField } from "./object";
import { selectField } from "./select";
import { textareaField, textField } from "./text";
import type { EditorFactory, EditorHost, FieldEditor, OnChange } from "./types";

/**
 * The editor of every field type. A new `FieldType` needs an entry here to
 * build, as it does in `core/fieldTypes`.
 */
export const EDITORS: Record<FieldType, EditorFactory> = {
  text: textField,
  textarea: textareaField,
  number: numberField,
  boolean: booleanField,
  date: dateField,
  datetime: datetimeField,
  select: selectField,
  link: linkField,
  list: listField,
  object: objectField,
  // Never shown: Obsidian's own row edits a note's tags.
  tags: textField,
};

/** The editor for a field, in a span that names its type for styling. */
export function createFieldEditor(
  host: EditorHost,
  field: FieldDef,
  onChange: OnChange,
): FieldEditor {
  const wrap = createSpan({
    cls: `shelftype-editor shelftype-editor-${field.type}`,
  });
  const editor = EDITORS[field.type](
    wrap,
    host,
    field,
    onChange,
    createFieldEditor,
  );
  const normalize = host.normalizeInput;
  if (!normalize || field.type === "object" || field.type === "list")
    return editor;
  return { ...editor, getValue: () => normalize(field, editor.getValue()) };
}

export { HOVER_SOURCE } from "./types";
export type { EditorHost, FieldEditor } from "./types";
