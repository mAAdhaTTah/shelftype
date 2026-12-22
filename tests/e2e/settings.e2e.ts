import { describe, it, expect } from "vitest";
import { evaluate } from "./support/obsidian";
import { reserve } from "./support/fixtures";

const TYPES = ["Daily", "Interaction", "Person", "Web", "Weekly"];

describe("Settings", () => {
  it("lists types with icons and exposes them to search", () => {
    const { shown, found } = evaluate(async ({ openSettings }) => {
      const settings = await openSettings();
      try {
        return {
          shown: settings.shown(),
          found: await settings.search("interaction"),
        };
      } finally {
        settings.close();
      }
    });
    expect(shown).toEqual({
      headings: ["Defined types"],
      types: TYPES,
      problems: [],
      empty: false,
    });
    expect(found).toMatch(/Shelftype\s+Interaction/);
  });

  it("updates type rows and diagnostics while the tab is open", () => {
    const gizmo = "_meta/types/gizmo";
    reserve(gizmo);
    const { added, found, removed } = evaluate(
      async ({ app, until, openSettings }, gizmo) => {
        const settings = await openSettings();
        try {
          await app.vault.createFolder(gizmo);
          await app.vault.create(
            `${gizmo}/type.md`,
            "---\nicon: wrench\nfolder: objects/gizmos\nfields:\n  - name: name\n    type: nope\n---\n",
          );
          const added = await until(
            () => settings.shown().types.includes("Gizmo") && settings.shown(),
          );
          const found = await settings.search("gizmo");
          await app.vault.delete(app.vault.getAbstractFileByPath(gizmo)!, true);
          const removed = await until(
            () => !settings.shown().types.includes("Gizmo") && settings.shown(),
          );
          return { added, found, removed };
        } finally {
          settings.close();
        }
      },
      gizmo,
    );
    expect
      .soft(added, "a new type shows with its icon, and its problem")
      .toEqual({
        headings: ["Defined types", "Problems"],
        types: ["Daily", "Gizmo", "Interaction", "Person", "Web", "Weekly"],
        problems: ["_meta/types/gizmo/type.md:6"],
        empty: false,
      });
    expect.soft(found, "settings search finds it").toMatch(/Shelftype\s+Gizmo/);
    expect
      .soft(removed, "deleting it takes it and its problem out of the tab")
      .toEqual({
        headings: ["Defined types"],
        types: TYPES,
        problems: [],
        empty: false,
      });
  });

  it("saves folder edits while typing and reloads types on blur", () => {
    const result = evaluate(
      async ({ app, sleep, until, type, find, openSettings }) => {
        const plugin = app.plugins.plugins.shelftype;
        const settings = await openSettings();
        const input = find<HTMLInputElement>(settings.el, "input");
        const saved = async () =>
          ((await plugin.loadData()) as { typesFolder: string }).typesFolder;
        try {
          type(input, "_meta/no-such");
          await sleep(300);
          const whileTyping = {
            saved: await saved(),
            types: plugin.registry.all().length,
          };
          input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
          await until(() => plugin.registry.all().length === 0);
          const afterLeaving = { empty: settings.shown().empty };
          type(input, "  ");
          await sleep(300);
          settings.close();
          await until(() => plugin.registry.all().length > 0);
          return {
            whileTyping,
            afterLeaving,
            cleared: {
              saved: await saved(),
              types: plugin.registry.all().length,
            },
          };
        } finally {
          settings.close();
          if (plugin.settings.typesFolder !== "_meta/types") {
            plugin.settings.typesFolder = "_meta/types";
            await plugin.saveSettings();
            await plugin.registry.load();
          }
        }
      },
    );
    expect(result).toEqual({
      whileTyping: { saved: "_meta/no-such", types: 5 },
      afterLeaving: { empty: true },
      cleared: { saved: "_meta/types", types: 5 },
    });
  });
});
