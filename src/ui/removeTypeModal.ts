import { App, Modal, Setting } from "obsidian";

/**
 * Asks whether taking a type off a note should delete the values only that
 * type defined. Keeping them is the default and the first choice.
 */
export class RemoveTypeModal extends Modal {
  constructor(
    app: App,
    private label: string,
    private fields: string[],
    private choose: (fields: "keep" | "remove") => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(`Remove ${this.label.toLowerCase()}`);
    this.modalEl.addClass("shelftype-remove-type");
    const several = this.fields.length > 1;
    this.contentEl.createEl("p", {
      text: `Only ${this.label.toLowerCase()} defines ${this.fields.join(", ")}. Keep ${several ? "their values" : "its value"} in the note, or delete ${several ? "them" : "it"}?`,
    });
    const pick = (fields: "keep" | "remove") => {
      this.close();
      this.choose(fields);
    };
    new Setting(this.contentEl)
      .addButton(button =>
        button.setButtonText("Cancel").onClick(() => this.close()),
      )
      .addButton(button =>
        button
          .setButtonText(several ? "Delete values" : "Delete value")
          .setDestructive()
          .onClick(() => pick("remove")),
      )
      .addButton(button =>
        button
          .setButtonText(several ? "Keep values" : "Keep value")
          .setCta()
          .onClick(() => pick("keep")),
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
