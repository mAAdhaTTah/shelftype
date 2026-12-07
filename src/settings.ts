import { App, PluginSettingTab, Setting } from "obsidian";
import { problemLocation } from "./core/problems";
import type ShelftypePlugin from "./main";

export interface ShelftypeSettings {
  /** Folder holding one definition file per type. */
  typesFolder: string;
  /** Apply a type to empty notes created in its folder. */
  applyOnCreate: boolean;
}

export const DEFAULT_SETTINGS: ShelftypeSettings = {
  typesFolder: "_meta/types",
  applyOnCreate: true,
};

export class ShelftypeSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private plugin: ShelftypePlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Types folder")
      .setDesc(
        "Each folder in here defines one type: type.md, and optionally template.md, header.md and footer.md.",
      )
      .addText(text =>
        text
          .setPlaceholder(DEFAULT_SETTINGS.typesFolder)
          .setValue(this.plugin.settings.typesFolder)
          .onChange(async value => {
            this.plugin.settings.typesFolder =
              value.trim() || DEFAULT_SETTINGS.typesFolder;
            await this.plugin.saveSettings();
            await this.plugin.registry.load();
          }),
      );

    new Setting(containerEl)
      .setName("Apply types to new notes")
      .setDesc(
        "When an empty note appears in a type's folder, give it that type's properties and body.",
      )
      .addToggle(toggle =>
        toggle
          .setValue(this.plugin.settings.applyOnCreate)
          .onChange(async value => {
            this.plugin.settings.applyOnCreate = value;
            await this.plugin.saveSettings();
          }),
      );

    const types = this.plugin.registry.all();
    new Setting(containerEl).setName("Defined types").setHeading();
    if (types.length === 0) {
      containerEl.createEl("p", {
        text: "No types found in the types folder.",
      });
    }
    for (const type of types) {
      new Setting(containerEl)
        .setName(type.label)
        .setDesc(
          `#${type.tag} in ${this.plugin.objects.folderOf(type) || "the vault root"}, ${type.fields.length} fields`,
        );
    }
    for (const [path, problems] of this.plugin.registry.problems) {
      for (const problem of problems) {
        const setting = new Setting(containerEl)
          .setName(problemLocation(path, problem))
          .setClass("shelftype-problem");
        if (problem.at !== "") setting.descEl.createDiv({ text: problem.at });
        setting.descEl.createDiv({ text: problem.problem });
        setting.descEl.createDiv({ text: `Fix: ${problem.fix}` });
      }
    }
  }
}
