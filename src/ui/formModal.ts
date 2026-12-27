import { App, Modal, Setting } from "obsidian";
import type { FieldDef } from "../core/schema";
import { normalizeValue } from "../core/fields";
import { isEmpty } from "../core/values";
import type { EditorHost } from "./fieldEditor";
import { buildFieldRows, showRowProblems, type FieldRow } from "./fieldRows";

/** Other types a note can be created as too, chosen above the fields. */
export interface FormTypeChoice {
  /** The types to offer, in order. */
  options: { name: string; label: string }[];
  /** The fields to ask for with these types chosen. */
  fieldsFor(chosen: string[]): FieldDef[];
}

export interface FormOptions {
  title: string;
  submitLabel: string;
  fields: FieldDef[];
  values: Record<string, unknown>;
  /** Offer other types; choosing one changes the fields asked for. */
  types?: FormTypeChoice;
  /**
   * Called with the checked values and the types chosen. Throw to keep the
   * form open and show the error's message.
   */
  onSubmit(values: Record<string, unknown>, chosen: string[]): Promise<void>;
  /** Called when the form closes without a successful submit. */
  onCancel?(): void;
}

/** The dialog that creates an object: the field rows, then a submit. */
export class FormModal extends Modal {
  private rows = new Map<string, FieldRow>();
  private fields: FieldDef[] = [];
  private chosen: string[] = [];
  /** What has been typed, kept while a type's fields are hidden. */
  private typed: Record<string, unknown> = {};
  private fieldsEl!: HTMLElement;
  private errorEl!: HTMLElement;
  private submitting = false;
  private submitted = false;

  constructor(
    app: App,
    private host: EditorHost,
    private options: FormOptions,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, options } = this;
    this.setTitle(options.title);
    this.modalEl.addClass("shelftype-form");
    const form = contentEl.createEl("form");
    form.addEventListener("submit", event => {
      event.preventDefault();
      void this.submit();
    });

    if (options.types && options.types.options.length > 0) {
      this.buildTypeChoice(form, options.types);
    }
    this.typed = { ...options.values };
    this.fieldsEl = form.createDiv();
    this.showFields(options.fields);

    this.errorEl = form.createDiv({ cls: "shelftype-form-error" });
    new Setting(form)
      .addButton(button =>
        button.setButtonText("Cancel").onClick(() => this.close()),
      )
      .addButton(button => {
        button.setButtonText(options.submitLabel).setCta();
        button.buttonEl.type = "submit";
        button.buttonEl.addClass("shelftype-form-submit");
      });

    const first = this.fields[0];
    if (first)
      window.setTimeout(() => this.rows.get(first.name)?.editor.focus(), 0);
  }

  /**
   * Warn about links to notes that do not exist or have another type. They
   * do not stop the form: the person can see the warning and decide.
   */
  private checkLinks(name: string): void {
    const row = this.rows.get(name);
    if (!row || !this.host.checkLinks) return;
    showRowProblems(
      row,
      this.host.checkLinks(row.field, row.editor.getValue()),
    );
  }

  /** A checkbox per type the note can also be. */
  private buildTypeChoice(form: HTMLElement, choice: FormTypeChoice): void {
    const setting = new Setting(form)
      .setName("Also")
      .setDesc("Other types the note is too. Their fields are added below.");
    setting.settingEl.addClass("shelftype-form-types");
    const list = setting.controlEl.createDiv({
      cls: "shelftype-form-type-list",
    });
    for (const option of choice.options) {
      const label = list.createEl("label", { cls: "shelftype-form-type" });
      const box = label.createEl("input", {
        type: "checkbox",
        attr: { "data-type": option.name },
      });
      label.appendText(option.label);
      box.addEventListener("change", () => {
        this.chosen = choice.options
          .map(o => o.name)
          .filter(name =>
            name === option.name ? box.checked : this.chosen.includes(name),
          );
        this.showFields(choice.fieldsFor(this.chosen));
      });
    }
  }

  /** Show these fields, keeping what was typed into any of them. */
  private showFields(fields: FieldDef[]): void {
    for (const [name, row] of this.rows) {
      this.typed[name] = row.editor.getValue();
    }
    this.fields = fields;
    this.fieldsEl.empty();
    this.rows = buildFieldRows(
      this.fieldsEl,
      // The dialog would hide a note opened in this tab, and closing it to
      // follow a link would lose what was typed: open links in a new tab.
      { ...this.host, openInNewTab: true },
      fields,
      (field, final) => {
        if (final) this.checkLinks(field.name);
      },
    );
    for (const [name, row] of this.rows) {
      row.editor.setValue(this.typed[name]);
      this.checkLinks(name);
    }
  }

  /** Read and check the form. Exposed so tests can drive it. */
  async submit(): Promise<void> {
    if (this.submitting) return;
    const values: Record<string, unknown> = {};
    try {
      for (const field of this.fields) {
        const raw = this.rows.get(field.name)?.editor.getValue();
        const value = isEmpty(raw) ? undefined : normalizeValue(field, raw);
        if (field.required && isEmpty(value)) {
          throw new Error(`${field.label} is required`);
        }
        values[field.name] = value;
      }
      this.submitting = true;
      await this.options.onSubmit(values, [...this.chosen]);
      this.submitted = true;
      this.close();
    } catch (error) {
      this.errorEl.setText((error as Error).message);
    } finally {
      this.submitting = false;
    }
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.submitted) this.options.onCancel?.();
  }
}
