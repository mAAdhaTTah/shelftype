/**
 * The one form Shelftype has: a labelled row per field. The creation dialog
 * and the fields panel on a note are both made of these rows.
 */
import type { FieldDef } from "../core/schema";
import {
  createFieldEditor,
  type EditorHost,
  type FieldEditor,
} from "./fieldEditor";

export interface FieldRow {
  field: FieldDef;
  el: HTMLElement;
  editor: FieldEditor;
}

const STACKED = new Set(["list", "object", "textarea"]);

/** `changed(field, final)`: final is false while the user is still typing. */
export function buildFieldRows(
  parent: HTMLElement,
  host: EditorHost,
  fields: FieldDef[],
  changed: (field: FieldDef, final: boolean) => void,
): Map<string, FieldRow> {
  const rows = new Map<string, FieldRow>();
  const list = parent.createDiv({ cls: "shelftype-fields" });
  for (const field of fields) {
    const el = list.createDiv({
      cls: "shelftype-field",
      attr: { "data-field": field.name },
    });
    if (STACKED.has(field.type)) el.addClass("shelftype-field-stacked");
    const label = el.createDiv({
      cls: "shelftype-field-label",
      text: field.required ? `${field.label} *` : field.label,
    });
    if (field.description) label.setAttr("aria-label", field.description);
    const editor = createFieldEditor(host, field, final =>
      changed(field, final),
    );
    el.createDiv({ cls: "shelftype-field-control" }).appendChild(editor.el);
    rows.set(field.name, { field, el, editor });
  }
  return rows;
}
