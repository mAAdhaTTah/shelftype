import {
  App,
  getIcon,
  PluginSettingTab,
  type SettingDefinitionItem,
  type SettingGroupItem,
} from "obsidian";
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
  /** The types folder changed, and the types have not been reloaded yet. */
  private folderChanged = false;

  constructor(
    app: App,
    private plugin: ShelftypePlugin,
  ) {
    super(app, plugin);
    // Reloading on every keystroke would load types from each partial path
    // typed into the types folder, reporting each one as a missing folder.
    // Reload once the user leaves the field, or the tab, instead.
    plugin.registerDomEvent(this.containerEl, "focusout", () =>
      this.reloadIfFolderChanged(),
    );
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const { registry, objects } = this.plugin;

    const types: SettingGroupItem[] = registry.all().map(type => ({
      id: type.name,
      name: type.label,
      desc: `#${type.tag} in ${objects.folderOf(type) || "the vault root"}, ${type.fields.length} fields`,
      aliases: [type.name, type.plural, type.tag],
      render: setting => {
        const svg = type.icon ? getIcon(type.icon) : null;
        if (!svg) return;
        setting.nameEl.prepend(
          createSpan({ cls: "shelftype-type-icon" }, span => span.append(svg)),
        );
      },
    }));
    if (types.length === 0) {
      types.push({ name: "No types found in the types folder." });
    }

    const problems: SettingGroupItem[] = [];
    for (const [path, found] of registry.problems) {
      found.forEach((problem, i) => {
        problems.push({
          id: `${path}#${i}`,
          name: problemLocation(path, problem),
          desc: createFragment(frag => {
            if (problem.at !== "") frag.createDiv({ text: problem.at });
            frag.createDiv({ text: problem.problem });
            frag.createDiv({ text: `Fix: ${problem.fix}` });
          }),
          render: setting => {
            setting.setClass("shelftype-problem");
          },
        });
      });
    }

    return [
      {
        name: "Types folder",
        desc: "Each folder in here defines one type: type.md, and optionally template.md, header.md and footer.md.",
        control: {
          type: "folder",
          key: "typesFolder",
          placeholder: DEFAULT_SETTINGS.typesFolder,
          defaultValue: DEFAULT_SETTINGS.typesFolder,
        },
      },
      {
        name: "Apply types to new notes",
        desc: "When an empty note appears in a type's folder, give it that type's properties and body.",
        control: {
          type: "toggle",
          key: "applyOnCreate",
          defaultValue: DEFAULT_SETTINGS.applyOnCreate,
        },
      },
      { type: "group", heading: "Defined types", items: types },
      {
        type: "group",
        heading: "Problems",
        items: problems,
        visible: problems.length > 0,
      },
    ];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const { settings } = this.plugin;
    if (key === "typesFolder") {
      const folder =
        (typeof value === "string" ? value.trim() : "") ||
        DEFAULT_SETTINGS.typesFolder;
      if (folder === settings.typesFolder) return;
      settings.typesFolder = folder;
      this.folderChanged = true;
      await this.plugin.saveSettings();
    } else if (key === "applyOnCreate") {
      settings.applyOnCreate = value === true;
      await this.plugin.saveSettings();
    }
  }

  hide(): void {
    super.hide();
    this.reloadIfFolderChanged();
  }

  private reloadIfFolderChanged(): void {
    if (!this.folderChanged) return;
    this.folderChanged = false;
    void this.plugin.registry.load();
  }
}
