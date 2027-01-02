import { asText, emptyToUndefined, inputEditor } from "./input";
import type { EditorFactory } from "./types";

export const selectField: EditorFactory = (wrap, _host, field, onChange) => {
  const input = wrap.createEl("select", {
    cls: "dropdown",
    attr: { "aria-label": field.label },
  });
  input.createEl("option", { value: "", text: "" });
  for (const option of field.options ?? []) {
    input.createEl("option", { value: option.value, text: option.label });
  }
  // A saved value that is no longer an option is shown as it is, so it
  // stays in the note until another is picked.
  const known = new Set(["", ...(field.options ?? []).map(o => o.value)]);
  const prepare = (next: string) => {
    for (const old of Array.from(input.querySelectorAll("[data-stale]"))) {
      if (old.getAttribute("value") !== next) old.remove();
    }
    if (known.has(next) || input.querySelector("[data-stale]")) return;
    input.createEl("option", {
      value: next,
      text: `${next} (not an option)`,
      attr: { "data-stale": "" },
    });
  };
  return inputEditor(wrap, input, emptyToUndefined, asText, onChange, {
    prepare,
  });
};
