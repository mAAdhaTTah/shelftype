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
  return inputEditor(
    wrap,
    input,
    raw => (raw.trim() === "" ? undefined : Number(raw)),
    value =>
      typeof value === "string" &&
      value.trim() &&
      Number.isFinite(Number(value))
        ? String(Number(value))
        : asText(value),
    onChange,
    {
      validate() {
        if (!input.validity.badInput && !input.value) return;
        const reason = numberExpectation(field, input.valueAsNumber);
        if (reason) return `Enter ${reason}.`;
      },
    },
  );
};
