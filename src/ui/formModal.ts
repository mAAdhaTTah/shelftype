import { App, Modal, Setting } from "obsidian";
import type { FieldDef } from "../core/schema";
import { isEmpty, normalizeValue } from "../core/values";
import type { EditorHost } from "./fieldEditor";
import { buildFieldRows, showRowProblems, type FieldRow } from "./fieldRows";

export interface FormOptions {
  title: string;
  submitLabel: string;
  fields: FieldDef[];
  values: Record<string, unknown>;
  /**
   * Called with the checked values. Throw to keep the form open and show the
   * error's message.
   */
  onSubmit(values: Record<string, unknown>): Promise<void>;
  /** Called when the form closes without a successful submit. */
  onCancel?(): void;
}

/** The dialog that creates an object: the field rows, then a submit. */
export class FormModal extends Modal {
  private rows = new Map<string, FieldRow>();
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

    this.rows = buildFieldRows(
      form,
      // The dialog would hide a note opened in this tab, and closing it to
      // follow a link would lose what was typed: open links in a new tab.
      { ...this.host, openInNewTab: true },
      options.fields,
      (field, final) => {
        if (final) this.checkLinks(field.name);
      },
    );
    for (const [name, row] of this.rows) {
      row.editor.setValue(options.values[name]);
      this.checkLinks(name);
    }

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

    const first = options.fields[0];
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

  /** Read and check the form. Exposed so tests can drive it. */
  async submit(): Promise<void> {
    if (this.submitting) return;
    const values: Record<string, unknown> = {};
    try {
      for (const field of this.options.fields) {
        const raw = this.rows.get(field.name)?.editor.getValue();
        const value = isEmpty(raw) ? undefined : normalizeValue(field, raw);
        if (field.required && isEmpty(value)) {
          throw new Error(`${field.label} is required`);
        }
        values[field.name] = value;
      }
      this.submitting = true;
      await this.options.onSubmit(values);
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
