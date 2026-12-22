import type { TFile } from "obsidian";
import type { FieldDef, LinkQuery } from "../../src/core/schema";
import { it, expect } from "vitest";
import { evaluate } from "./support/obsidian";

it("Bases link suggestions", async () => {
  const savedBase = `filters: '!file.inFolder("_meta")'
views:
  - type: table
    name: Circles
    filters: file.hasTag("circle")
    sort: [{property: file.basename, direction: DESC}]
  - type: table
    name: First
    filters: file.hasTag("circle")
    limit: 1
`;
  const suggestions = evaluate(
    async ({ app, until, find, type }, savedBase) => {
      const plugin = app.plugins.plugins.shelftype;
      const leaf = app.workspace.getMostRecentLeaf() as {
        containerEl: HTMLElement;
      } | null;
      if (!leaf) throw new Error("Missing active leaf");
      const toolbars = () =>
        leaf.containerEl.querySelectorAll<HTMLElement>(".bases-toolbar").length;
      const before = toolbars();
      const paths = async (field: Partial<FieldDef>, file?: TFile) =>
        (
          await plugin.host.linkCandidates(
            {
              name: "circle",
              label: "Circle",
              type: "link",
              required: false,
              ...field,
            },
            file,
          )
        ).map(f => f.path);
      const item = (name: string) =>
        plugin.registry.get("person")!.fields.find(f => f.name === name)!.of!;
      const files: TFile[] = [];
      try {
        for (const [path, tag] of [
          ["Zebra.md", "circle"],
          ["Alpha.md", "circle"],
          ["_meta/Hidden.md", "circle"],
          ["Campaign.md", "outreach"],
        ] as const) {
          files.push(
            await app.vault.create(path, "---\ntags: [" + tag + "]\n---\n"),
          );
        }
        const base = await app.vault.create("Pick.base", savedBase);
        files.push(base);
        await until(() =>
          files
            .slice(0, 4)
            .every(f => app.metadataCache.getFileCache(f)?.frontmatter),
        );
        const named = {
          type: "link" as const,
          query: { base: base.path, view: "Circles" },
        };
        const person = plugin.registry.get("person")!;
        const modal = plugin.openCreateForm({
          ...person,
          form: ["circle"],
          fields: [
            { ...named, name: "circle", label: "Circle", required: false },
          ],
        });
        let dropdown;
        try {
          const input = find<HTMLInputElement>(modal.contentEl, "input");
          input.focus();
          type(input, "a");
          await until(
            () =>
              document.querySelectorAll<HTMLElement>(".suggestion-item")
                .length === 2,
          );
          dropdown = [
            ...document.querySelectorAll<HTMLElement>(".suggestion-item"),
          ].map(el => el.textContent);
        } finally {
          modal.close();
        }
        const broken = await app.vault.create(
          "Broken.base",
          "formulas: {r2: 'bad('}\n" + savedBase,
        );
        files.push(broken);
        const rejects = async (query: LinkQuery, message: string) => {
          try {
            await paths({ type: "link", query });
          } catch (error) {
            return error instanceof Error && error.message.includes(message);
          }
          return false;
        };
        const formulas = { r2: "bad(" };
        const sort = [{ property: "formula.r2", direction: "ASC" as const }];
        return {
          unregistered:
            !plugin.registry.get("circle") && !plugin.registry.get("outreach"),
          circles: await paths(item("circles")),
          outreaches: await paths(item("outreaches")),
          named: await paths(named),
          dropdown,
          unknown: await paths({ ...named, to: "circle" }),
          intersection: await paths({ ...named, to: "person" }),
          first: await paths({ query: { base: base.path, view: "First" } }),
          current: await paths(
            { query: { filters: "file.path == this.file.path" } },
            files[0],
          ),
          invalid: await rejects({ filters: "bad(" }, "parse"),
          formula: await rejects({ formulas, filters: "formula.r2 > 2" }, "r2"),
          negated: await rejects(
            { formulas, filters: { not: ["formula.r2 > 2"] } },
            "r2",
          ),
          sorted: await rejects({ formulas, sort }, "r2"),
          missing: await rejects({ sort }, "formula.r2"),
          saved: await rejects({ base: broken.path, view: "Circles" }, "r2"),
          addedToolbars: toolbars() - before,
        };
      } finally {
        for (const file of files) await app.vault.delete(file);
      }
    },
    savedBase,
  );
  expect
    .soft(
      suggestions,
      "link lists and single links use native filters and ordering",
    )
    .toEqual({
      unregistered: true,
      circles: ["Alpha.md", "Zebra.md"],
      outreaches: ["Campaign.md"],
      named: ["Zebra.md", "Alpha.md"],
      dropdown: ["Zebra", "Alpha"],
      unknown: [],
      intersection: [],
      first: ["Alpha.md"],
      current: ["Zebra.md"],
      invalid: true,
      formula: true,
      negated: true,
      sorted: true,
      missing: true,
      saved: true,
      addedToolbars: 0,
    });
});
