/**
 * The one form Shelftype has: a labelled row per field. The creation dialog
 * and the fields panel on a note are both made of these rows.
 */
import { fieldProblem, problemContainer } from "./fieldProblem";
import type { FieldProblem } from "../core/conformance";
import type { FieldDef } from "../core/schema";
import {
  createFieldEditor,
  type EditorHost,
  type FieldEditor,
} from "./editors";

export interface FieldRow {
  field: FieldDef;
  el: HTMLElement;
  editor: FieldEditor;
  /** Where problems with the field's value are listed, under the editor. */
  problems: HTMLElement;
  /** Reconcile saved warnings even when an invalid draft prevents a write. */
  refreshProblems?: () => void;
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
    const editor = createFieldEditor(host, field, final => {
      rows.get(field.name)?.refreshProblems?.();
      changed(field, final);
    });
    const control = el.createDiv({ cls: "shelftype-field-control" });
    control.appendChild(editor.el);
    const problems = problemContainer(control);
    rows.set(field.name, { field, el, editor, problems });
  }
  return rows;
}

/**
 * A button shown with a problem, as Update is with a stale period link and
 * Fill default with a required field that has a default.
 */
export interface ProblemButton {
  text: string;
  run(): void;
}

/**
 * List the problems with a row's value under its editor, each with its
 * fix, or nothing when there are none. A problem may have a button that
 * fixes it, shown in place of the fix.
 */
export function showRowProblems(
  row: FieldRow,
  problems: FieldProblem[],
  button?: (problem: FieldProblem) => ProblemButton | undefined,
): void {
  // The input shows its current error, which can differ from the saved
  // value. Keep sibling problems and advisory warnings on the row.
  const refresh = () => {
    const inputs = row.editor.validations?.(row.field.name) ?? [];
    const visible = problems.filter(
      p => p.kind !== "shape" || !inputs.some(input => input.at === p.at),
    );
    renderProblems(row, visible, button);
  };
  row.refreshProblems = problems.some(p => p.kind === "shape")
    ? refresh
    : undefined;
  refresh();
}

function renderProblems(
  row: FieldRow,
  problems: FieldProblem[],
  button?: (problem: FieldProblem) => ProblemButton | undefined,
): void {
  const key = JSON.stringify(problems);
  if (row.problems.dataset.key === key) return;
  row.problems.dataset.key = key;
  row.problems.empty();
  row.el.toggleClass("shelftype-has-problem", problems.length > 0);
  for (const problem of problems) {
    const line = fieldProblem(row.problems, problem.kind, problem.problem);
    line.appendText(" ");
    // A button is the fix, in place of the words.
    const action = button?.(problem);
    if (!action) {
      line.createSpan({ cls: "shelftype-problem-fix", text: problem.fix });
      continue;
    }
    const el = line.createEl("button", {
      cls: "shelftype-field-problem-button",
      text: action.text,
      attr: { type: "button" },
    });
    el.addEventListener("click", () => {
      el.disabled = true;
      action.run();
    });
  }
}
