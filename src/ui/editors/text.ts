import { asText, emptyToUndefined, inputEditor } from "./input";
import type { EditorFactory } from "./types";

export const textField: EditorFactory = (wrap, _host, field, onChange) => {
  const input = wrap.createEl("input", {
    type: "text",
    attr: { "aria-label": field.label },
  });
  return inputEditor(wrap, input, emptyToUndefined, asText, onChange);
};

export const textareaField: EditorFactory = (wrap, _host, field, onChange) => {
  const input = wrap.createEl("textarea", {
    attr: { rows: "4", "aria-label": field.label },
  });
  return inputEditor(wrap, input, emptyToUndefined, asText, onChange);
};
