import { App, Modal, Setting } from "obsidian";
import type { FieldDef } from "../core/schema";
import { isEmpty, normalizeValue } from "../core/values";
import {
  createFieldEditor,
  type EditorHost,
  type FieldEditor,
} from "./fieldEditor";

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
}

/** A form generated from field definitions. Used to create and to edit. */
export class FormModal extends Modal {
  private editors = new Map<string, FieldEditor>();
  private errorEl!: HTMLElement;
  private submitting = false;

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

    for (const field of options.fields) {
      const setting = new Setting(form).setName(
        field.required ? `${field.label} *` : field.label,
      );
      if (field.description) setting.setDesc(field.description);
      setting.settingEl.dataset.field = field.name;
      if (["list", "object", "textarea"].includes(field.type)) {
        setting.settingEl.addClass("shelftype-form-stacked");
      }
      const editor = createFieldEditor(this.host, field, () => undefined);
      editor.setValue(options.values[field.name]);
      setting.controlEl.appendChild(editor.el);
      this.editors.set(field.name, editor);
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
      window.setTimeout(() => this.editors.get(first.name)?.focus(), 0);
  }

  /** Read and check the form. Exposed so tests can drive it. */
  async submit(): Promise<void> {
    if (this.submitting) return;
    const values: Record<string, unknown> = {};
    try {
      for (const field of this.options.fields) {
        const raw = this.editors.get(field.name)?.getValue();
        const value = isEmpty(raw) ? undefined : normalizeValue(field, raw);
        if (field.required && isEmpty(value)) {
          throw new Error(`${field.label} is required`);
        }
        values[field.name] = value;
      }
      this.submitting = true;
      await this.options.onSubmit(values);
      this.close();
    } catch (error) {
      this.errorEl.setText((error as Error).message);
    } finally {
      this.submitting = false;
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
