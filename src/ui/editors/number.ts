import { numberExpectation } from "../../core/fieldTypes/number";
import { fieldProblem } from "../fieldProblem";
import { asText, inputEditor } from "./input";
import type { EditorFactory } from "./types";

export const numberField: EditorFactory = (wrap, _host, field, onChange) => {
  const input = wrap.createEl("input", {
    type: "number",
    attr: { "aria-label": field.label, step: String(field.step ?? "any") },
  });
  if (field.min !== undefined) input.min = String(field.min);
  if (field.max !== undefined) input.max = String(field.max);

  // Keep native stepping and form submission checks, but show errors in
  // the same place for drafts and saved values, including nested inputs.
  const problems = wrap.createSpan({
    cls: "shelftype-field-problems",
    attr: { role: "status" },
  });
  problems.id = crypto.randomUUID();
  input.setAttribute("aria-describedby", problems.id);
  function validate(show: boolean) {
    const reason =
      (input.validity.badInput || input.value) &&
      numberExpectation(field, input.valueAsNumber);
    const message = reason ? `Enter ${reason}.` : "";
    input.setCustomValidity(message);
    const visible = show || problems.hasChildNodes();
    const text = visible ? message : "";
    if (text === problems.textContent) return;
    problems.empty();
    if (text) {
      input.setAttribute("aria-invalid", "true");
      fieldProblem(problems, "shape", text);
    } else input.removeAttribute("aria-invalid");
  }
  input.addEventListener("invalid", event => {
    event.preventDefault();
    validate(true);
    if (input.form?.querySelector(":invalid") === input) input.focus();
  });
  input.addEventListener("blur", () => validate(true));
  const editor = inputEditor(
    wrap,
    input,
    raw => (raw.trim() === "" ? undefined : Number(raw)),
    value =>
      typeof value === "string" &&
      value.trim() &&
      Number.isFinite(Number(value))
        ? String(Number(value))
        : asText(value),
    final => {
      validate(final);
      input.toggleAttribute("data-invalid-edit", input.validity.customError);
      onChange(final);
    },
  );
  return {
    ...editor,
    setValue(value) {
      editor.setValue(value);
      input.removeAttribute("data-invalid-edit");
      validate(true);
    },
    isBusy: () => editor.isBusy() || input.hasAttribute("data-invalid-edit"),
  };
};
