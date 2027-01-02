import { numberExpectation } from "../../core/fieldTypes/number";
import { asText, inputEditor } from "./input";
import type { EditorFactory } from "./types";

export const numberField: EditorFactory = (wrap, _host, field, onChange) => {
  const input = wrap.createEl("input", {
    type: "number",
    attr: { "aria-label": field.label, step: String(field.step ?? "any") },
  });
  if (field.min !== undefined) input.min = String(field.min);
  if (field.max !== undefined) input.max = String(field.max);
  const clearError = () => {
    input.removeAttribute("aria-invalid");
    input.setCustomValidity("");
  };
  return inputEditor(
    wrap,
    input,
    raw => (raw.trim() === "" ? undefined : Number(raw)),
    asText,
    final => {
      clearError();
      const reason =
        (input.validity.badInput || input.value) &&
        numberExpectation(field, input.valueAsNumber);
      if (reason) {
        input.setAttribute("aria-invalid", "true");
        input.setCustomValidity(`Enter ${reason}.`);
        if (final) input.reportValidity();
      }
      onChange(final);
    },
    clearError,
  );
};
