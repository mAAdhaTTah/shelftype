import { valueToText } from "../../core/template";
import { isEmpty } from "../../core/values";
import type { FieldEditor, OnChange } from "./types";

/**
 * A value the input cannot show, such as `abc` in a number field or a date
 * written another way, is kept and handed back until the user edits the
 * input, so saving another part of the note never loses it. Problems with
 * it are shown under the field.
 */
export function inputEditor(
  parent: HTMLElement,
  input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  read: (raw: string) => unknown,
  write: (value: unknown) => string,
  onChange: OnChange,
  /** Called with the text about to be shown, before it is. */
  prepare?: (next: string) => void,
): FieldEditor {
  let kept: unknown;
  input.addEventListener("input", () => {
    kept = undefined;
    onChange(false);
  });
  input.addEventListener("change", () => {
    kept = undefined;
    onChange(true);
  });
  return {
    el: parent,
    getValue: () => (kept === undefined ? read(input.value) : kept),
    setValue: value => {
      const next = write(value);
      prepare?.(next);
      if (input.value !== next) input.value = next;
      kept = !isEmpty(value) && isEmpty(read(input.value)) ? value : undefined;
    },
    isBusy: () => input.doc.activeElement === input,
    focus: () => input.focus(),
  };
}

export const asText = valueToText;

export const emptyToUndefined = (raw: string) => (raw === "" ? undefined : raw);
