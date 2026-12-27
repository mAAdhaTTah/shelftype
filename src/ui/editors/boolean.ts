import { isEmpty } from "../../core/values";
import type { EditorFactory } from "./types";

export const booleanField: EditorFactory = (wrap, _host, field, onChange) => {
  const input = wrap.createEl("input", {
    type: "checkbox",
    attr: { "aria-label": field.label },
  });
  // A value that is neither true nor false is kept until it is clicked.
  let kept: unknown;
  input.addEventListener("change", () => {
    kept = undefined;
    onChange(true);
  });
  return {
    el: wrap,
    getValue: () => (kept === undefined ? input.checked : kept),
    setValue: value => {
      input.checked = value === true;
      kept = isEmpty(value) || typeof value === "boolean" ? undefined : value;
    },
    isBusy: () => false,
    focus: () => input.focus(),
  };
};
