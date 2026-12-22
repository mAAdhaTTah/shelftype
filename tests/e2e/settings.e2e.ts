import { describe, it, expect } from "vitest";
import { evaluate } from "./support/obsidian";
import { reserve } from "./support/fixtures";

const TYPES = ["Daily", "Interaction", "Person", "Web", "Weekly"];

describe("Settings type discovery", () => {
  it("lists types with icons and exposes them to search", () => {
    const { shown, found } = evaluate(async ({ openSettings }) => {
      const settings = await openSettings();
      try {
        return {
          shown: settings.shown(),
          found: await settings.search(
            "interaction",
            /Shelftype\s+Interaction/,
          ),
        };
      } finally {
        settings.close();
      }
    });
    expect(shown).toEqual({
      headings: ["Defined types"],
      types: TYPES,
      icons: TYPES,
      problems: [],
      empty: false,
    });
    expect(found).toMatch(/Shelftype\s+Interaction/);
  });

  it("updates type rows and diagnostics while the tab is open", () => {
    const gizmo = "_meta/types/gizmo";
    reserve(gizmo);
    const { added, found, invalidIcon, iconless, removed } = evaluate(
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
          const found = await settings.search("gizmo", /Shelftype\s+Gizmo/);
          const file = app.vault.getFileByPath(`${gizmo}/type.md`)!;
          const registry = app.plugins.plugins.shelftype.registry;
          const unknownIcon = "shelftype-test-unknown-icon";
          const definition = await app.vault.read(file);
          await app.vault.modify(
            file,
            definition.replace("icon: wrench", `icon: ${unknownIcon}`),
          );
          const invalidIcon = await until(
            () => {
              const shown = settings.shown();
              return (
                registry.get("gizmo") !== undefined &&
                registry.get("gizmo")?.icon === undefined &&
                shown.types.includes("Gizmo") &&
                !shown.icons.includes("Gizmo") &&
                shown.problems.includes(`${gizmo}/type.md:2`) &&
                shown
              );
            },
            8000,
            "the unknown icon to be reported and the row to fall back to text",
          );
          await app.vault.modify(
            file,
            definition.replace("icon: wrench\n", ""),
          );
          const iconless = await until(
            () => {
              const shown = settings.shown();
              return (
                shown.types.includes("Gizmo") &&
                !shown.icons.includes("Gizmo") &&
                shown.problems.includes(`${gizmo}/type.md:5`) &&
                shown
              );
            },
            8000,
            "the iconless type to keep its row",
          );
          await app.vault.delete(app.vault.getAbstractFileByPath(gizmo)!, true);
          const removed = await until(
            () => !settings.shown().types.includes("Gizmo") && settings.shown(),
          );
          return { added, found, invalidIcon, iconless, removed };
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
        icons: ["Daily", "Gizmo", "Interaction", "Person", "Web", "Weekly"],
        problems: ["_meta/types/gizmo/type.md:6"],
        empty: false,
      });
    expect
      .soft(
        invalidIcon,
        "an unknown icon is a problem, and the row has no icon",
      )
      .toEqual({
        ...added,
        icons: TYPES,
        problems: [
          "_meta/types/gizmo/type.md:2",
          "_meta/types/gizmo/type.md:6",
        ],
      });
    expect.soft(iconless).toEqual({
      ...added,
      icons: TYPES,
      problems: ["_meta/types/gizmo/type.md:5"],
    });
    expect.soft(found, "settings search finds it").toMatch(/Shelftype\s+Gizmo/);
    expect
      .soft(removed, "deleting it takes it and its problem out of the tab")
      .toEqual({
        headings: ["Defined types"],
        types: TYPES,
        icons: TYPES,
        problems: [],
        empty: false,
      });
  });
});

describe("Settings types folder", () => {
  it.each(["blur", "tab close"] as const)(
    "persists typing and reloads on %s",
    trigger => {
      const result = evaluate(
        async ({ app, until, type, find, openSettings }, trigger) => {
          const plugin = app.plugins.plugins.shelftype;
          const original = plugin.settings.typesFolder;
          let settings = await openSettings();
          const input = () => find<HTMLInputElement>(settings.el, "input");
          const saved = async () =>
            ((await plugin.loadData()) as { typesFolder: string } | null)
              ?.typesFolder;
          const change = async (
            value: string,
            expected: string,
            count: number,
          ) => {
            const field = input();
            type(field, value);
            await until(
              async () => (await saved()) === expected,
              8000,
              `persisted types folder ${expected}`,
            );
            const before = plugin.registry.all().length;
            if (trigger === "blur")
              field.dispatchEvent(
                new FocusEvent("focusout", { bubbles: true }),
              );
            else settings.close();
            await until(
              () => plugin.registry.all().length === count,
              8000,
              `registry to reload on ${trigger}`,
            );
            if (trigger === "tab close") settings = await openSettings();
            await until(
              () => settings.shown().empty === (count === 0),
              8000,
              "the Settings type list to update",
            );
            return { before, empty: settings.shown().empty };
          };
          try {
            return {
              missing: await change("_meta/no-such", "_meta/no-such", 0),
              cleared: await change("  ", "_meta/types", 5),
            };
          } finally {
            settings.close();
            plugin.settings.typesFolder = original;
            await plugin.saveSettings();
            await plugin.registry.load();
          }
        },
        trigger,
      );
      expect(result).toEqual({
        missing: { before: 5, empty: true },
        cleared: { before: 0, empty: false },
      });
    },
  );
});

describe("Settings automatic type application", () => {
  it("persists the Apply types toggle and shows its saved state when reopened", () => {
    const result = evaluate(async ({ app, until, openSettings, find }) => {
      const plugin = app.plugins.plugins.shelftype;
      const original = plugin.settings.applyOnCreate;
      let settings = await openSettings();
      const toggle = () => {
        const row = [...settings.el.querySelectorAll(".setting-item")].find(
          row =>
            row.querySelector(".setting-item-name")?.textContent ===
            "Apply types to new notes",
        );
        if (!row) throw new Error("Missing Apply types setting");
        return find(row, ".checkbox-container");
      };
      try {
        const before = toggle().classList.contains("is-enabled");
        toggle().click();
        await until(
          async () =>
            ((await plugin.loadData()) as { applyOnCreate: boolean } | null)
              ?.applyOnCreate === !original,
          8000,
          "Apply types toggle to persist",
        );
        settings.close();
        settings = await openSettings();
        return {
          before,
          reopened: toggle().classList.contains("is-enabled"),
          original,
        };
      } finally {
        settings.close();
        plugin.settings.applyOnCreate = original;
        await plugin.saveSettings();
      }
    });
    expect(result.before).toBe(result.original);
    expect(result.reopened).toBe(!result.original);
  });
});
