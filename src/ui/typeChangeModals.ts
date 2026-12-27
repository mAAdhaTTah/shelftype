/**
 * Dialogs for bringing existing notes in line after a type changes:
 * renaming a field across a type's notes, and filling in defaults. Each
 * shows what would change before anything is written.
 */
import { App, FuzzySuggestModal, Modal, Notice, Setting } from "obsidian";
import type { Reference } from "../core/fieldRename";
import type { FieldDef } from "../core/schema";
import type { RenameFieldResult } from "../renameField";

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

export class FieldSuggestModal extends FuzzySuggestModal<FieldDef> {
  constructor(
    app: App,
    private fields: FieldDef[],
    private choose: (field: FieldDef) => void,
  ) {
    super(app);
    this.setPlaceholder("Choose a field");
    this.emptyStateText = "No field matches.";
  }
  getItems(): FieldDef[] {
    return this.fields;
  }
  getItemText(field: FieldDef): string {
    return field.label === field.name
      ? field.name
      : `${field.label} (${field.name})`;
  }
  onChooseItem(field: FieldDef): void {
    this.choose(field);
  }
}

/** Ask for a field's new name, show what renaming it changes, then do it. */
export class RenameFieldModal extends Modal {
  private name = "";
  private preview!: HTMLElement;
  private button!: HTMLButtonElement;
  /** The name the preview is for; a reply for an older name is dropped. */
  private previewed = "";

  constructor(
    app: App,
    private typeLabel: string,
    private field: FieldDef,
    private rename: (to: string, dryRun: boolean) => Promise<RenameFieldResult>,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(`Rename ${this.field.name}`);
    this.modalEl.addClass("shelftype-rename-field");
    this.contentEl.createEl("p", {
      text: `The field is renamed in the ${this.typeLabel.toLowerCase()} type's definition and in every note of the type.`,
    });
    new Setting(this.contentEl).setName("New name").addText(text => {
      text.inputEl.setAttr("aria-label", "New name");
      text.onChange(value => {
        this.name = value.trim();
        void this.showPreview();
      });
      window.setTimeout(() => text.inputEl.focus(), 0);
    });
    this.preview = this.contentEl.createDiv({
      cls: "shelftype-rename-field-preview",
      attr: { role: "status" },
    });
    new Setting(this.contentEl)
      .addButton(button =>
        button.setButtonText("Cancel").onClick(() => this.close()),
      )
      .addButton(button => {
        this.button = button.buttonEl;
        button
          .setButtonText("Rename")
          .setCta()
          .setDisabled(true)
          .onClick(() => void this.run());
      });
  }

  private async showPreview(): Promise<void> {
    const name = this.name;
    this.previewed = name;
    this.button.disabled = true;
    if (name === "") {
      this.preview.empty();
      return;
    }
    let text: string;
    let references: Reference[] = [];
    let ok = false;
    try {
      const result = await this.rename(name, true);
      text = `Renames the field in ${count(result.definitions.length, "definition file")} and ${count(result.notes.length, "note")}.`;
      references = result.references;
      ok = true;
    } catch (error) {
      text = (error as Error).message;
    }
    if (this.previewed !== name) return;
    this.preview.empty();
    this.preview.toggleClass("shelftype-error", !ok);
    this.preview.createEl("p", { text });
    if (references.length > 0) {
      this.preview.createEl("p", {
        text: `These lines still mention "${this.field.name}" and are not changed:`,
      });
      const list = this.preview.createEl("ul");
      for (const ref of references) {
        list.createEl("li", { text: `${ref.path}:${ref.line}  ${ref.text}` });
      }
    }
    this.button.disabled = !ok;
  }

  private async run(): Promise<void> {
    this.button.disabled = true;
    try {
      const result = await this.rename(this.name, false);
      new Notice(
        `Renamed ${this.field.name} to ${this.name} in ${count(result.notes.length, "note")}.`,
      );
      this.close();
    } catch (error) {
      new Notice((error as Error).message, 10000);
      this.button.disabled = false;
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** Confirm filling in defaults, listing the notes and values first. */
export class FillDefaultsModal extends Modal {
  constructor(
    app: App,
    private typeLabel: string,
    private changes: { path: string; values: Record<string, unknown> }[],
    private fill: () => Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(`Fill in defaults`);
    this.modalEl.addClass("shelftype-fill-defaults");
    this.contentEl.createEl("p", {
      text: `Fill in defaults on ${count(this.changes.length, "note")} of the ${this.typeLabel.toLowerCase()} type? Values already there are kept.`,
    });
    const list = this.contentEl.createEl("ul");
    const shown = this.changes.slice(0, 20);
    for (const change of shown) {
      const values = Object.entries(change.values)
        .map(
          ([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`,
        )
        .join(", ");
      list.createEl("li", { text: `${change.path} (${values})` });
    }
    if (this.changes.length > shown.length) {
      list.createEl("li", {
        text: `and ${count(this.changes.length - shown.length, "more note")}`,
      });
    }
    new Setting(this.contentEl)
      .addButton(button =>
        button.setButtonText("Cancel").onClick(() => this.close()),
      )
      .addButton(button =>
        button
          .setButtonText("Fill in")
          .setCta()
          .onClick(() => {
            button.setDisabled(true);
            this.fill().then(
              () => this.close(),
              (error: Error) => {
                new Notice(error.message, 10000);
                button.setDisabled(false);
              },
            );
          }),
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
