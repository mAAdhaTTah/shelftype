import { fieldProblem, problemContainer } from "../fieldProblem";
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
  {
    prepare,
    validate,
  }: {
    /** Called with the text about to be shown, before it is. */
    prepare?: (next: string) => void;
    /** Return the inline message for the current input, if invalid. */
    validate?: () => string | undefined;
  } = {},
): FieldEditor {
  let kept: unknown;
  let invalidEdit = false;
  const problems = validate && problemContainer(parent);
  function check(show: boolean) {
    if (!validate || !problems) return;
    const message = validate() ?? "";
    input.setCustomValidity(message);
    const text = show || problems.hasChildNodes() ? message : "";
    if (text === problems.textContent) return;
    problems.empty();
    if (text) {
      input.setAttribute("aria-invalid", "true");
      fieldProblem(problems, "shape", text);
    } else input.removeAttribute("aria-invalid");
  }
  if (problems) {
    problems.id = crypto.randomUUID();
    input.setAttribute("aria-describedby", problems.id);
    input.addEventListener("invalid", event => {
      event.preventDefault();
      check(true);
      if (input.form?.querySelector(":invalid") === input) input.focus();
    });
    input.addEventListener("blur", () => check(true));
  }
  function changed(final: boolean) {
    kept = undefined;
    check(final);
    invalidEdit = input.validity.customError;
    onChange(final);
  }
  input.addEventListener("input", () => changed(false));
  input.addEventListener("change", () => changed(true));
  return {
    el: parent,
    // A saved value the input cannot represent still needs the row warning.
    validations: at =>
      validate && kept === undefined ? [{ at, invalidEdit }] : [],
    getValue: () => (kept === undefined ? read(input.value) : kept),
    setValue: value => {
      const next = write(value);
      prepare?.(next);
      if (input.value !== next) input.value = next;
      kept = !isEmpty(value) && isEmpty(read(input.value)) ? value : undefined;
      invalidEdit = false;
      check(true);
    },
    isBusy: () => invalidEdit || input.doc.activeElement === input,
    focus: () => input.focus(),
  };
}

export const asText = valueToText;

export const emptyToUndefined = (raw: string) => (raw === "" ? undefined : raw);
