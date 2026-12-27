import { asText, inputEditor } from "./input";
import type { EditorFactory } from "./types";

export const numberField: EditorFactory = (wrap, _host, field, onChange) => {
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
};
