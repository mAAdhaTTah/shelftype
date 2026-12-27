import { asText, emptyToUndefined, inputEditor } from "./input";
import type { EditorFactory } from "./types";

export const dateField: EditorFactory = (wrap, _host, field, onChange) => {
  const input = wrap.createEl("input", {
    type: "date",
    attr: { "aria-label": field.label },
  });
  return inputEditor(
    wrap,
    input,
    emptyToUndefined,
    v => asText(v).slice(0, 10),
    onChange,
  );
};

export const datetimeField: EditorFactory = (wrap, _host, field, onChange) => {
  const input = wrap.createEl("input", {
    type: "datetime-local",
    attr: { "aria-label": field.label },
  });
  return inputEditor(
    wrap,
    input,
    raw => (raw === "" ? undefined : raw.replace("T", " ")),
    v => asText(v).replace(" ", "T").slice(0, 16),
    onChange,
  );
};
