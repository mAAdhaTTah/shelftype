import type { TFile } from "obsidian";
import type { FieldDef, LinkQuery } from "../../src/core/schema";
import { describe, it, expect } from "vitest";
import { reserve } from "./support/fixtures";
import { evaluate } from "./support/obsidian";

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
const notes: [string, string][] = [
  ["Zebra.md", "circle"],
  ["Alpha.md", "circle"],
  ["_meta/Hidden.md", "circle"],
  ["Campaign.md", "outreach"],
];
const brokenPath = "Broken.base";
const savedPath = "Pick.base";

function runScenario(scenario: "selection" | "dropdown" | "diagnostics") {
  const basePath = scenario === "diagnostics" ? brokenPath : savedPath;
  reserve(
    basePath,
    ...(scenario === "diagnostics" ? [] : notes.map(([path]) => path)),
  );
  return evaluate(
    async (
      { app, until, find, type },
      savedBase,
      scenario,
      basePath,
      notes,
    ) => {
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
        if (scenario === "diagnostics") {
          const broken = await app.vault.create(
            basePath,
            "formulas: {r2: 'bad('}\n" + savedBase,
          );
          files.push(broken);
          const diagnostic = async (query: LinkQuery) => {
            try {
              await paths({ query });
            } catch (error) {
              return error instanceof Error ? error.message : String(error);
            }
            return null;
          };
          const formulas = { r2: "bad(" };
          const sort = [{ property: "formula.r2", direction: "ASC" as const }];
          return {
            diagnostics: {
              invalid: await diagnostic({ filters: "bad(" }),
              formula: await diagnostic({
                formulas,
                filters: "formula.r2 > 2",
              }),
              negated: await diagnostic({
                formulas,
                filters: { not: ["formula.r2 > 2"] },
              }),
              sorted: await diagnostic({ formulas, sort }),
              missing: await diagnostic({ sort }),
              saved: await diagnostic({ base: broken.path, view: "Circles" }),
            },
            addedToolbars: toolbars() - before,
          };
        }
        for (const [path, tag] of notes) {
          files.push(
            await app.vault.create(path, "---\ntags: [" + tag + "]\n---\n"),
          );
        }
        const base = await app.vault.create(basePath, savedBase);
        files.push(base);
        await until(() =>
          files
            .slice(0, notes.length)
            .every(f => app.metadataCache.getFileCache(f)?.frontmatter),
        );
        const named = {
          type: "link" as const,
          query: { base: base.path, view: "Circles" },
        };
        if (scenario === "dropdown") {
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
          return { dropdown, addedToolbars: toolbars() - before };
        }
        return {
          unregistered:
            !plugin.registry.get("circle") && !plugin.registry.get("outreach"),
          circles: await paths(item("circles")),
          outreaches: await paths(item("outreaches")),
          named: await paths(named),
          unknown: await paths({ ...named, to: "circle" }),
          intersection: await paths({ ...named, to: "person" }),
          first: await paths({ query: { base: base.path, view: "First" } }),
          current: await paths(
            { query: { filters: "file.path == this.file.path" } },
            files[0],
          ),
          addedToolbars: toolbars() - before,
        };
      } finally {
        for (const file of files) await app.vault.delete(file);
      }
    },
    savedBase,
    scenario,
    basePath,
    notes,
  );
}
describe("Bases link queries", () => {
  it("reports invalid filters, formulas and sort fields without leaking a toolbar", () => {
    const result = runScenario("diagnostics");
    expect(result.addedToolbars).toBe(0);
    const diagnostics = result.diagnostics!;
    expect.soft(diagnostics.invalid, "invalid filter").toContain("parse");
    expect
      .soft(diagnostics.formula, "invalid referenced formula")
      .toContain("r2");
    expect
      .soft(diagnostics.negated, "invalid formula in a negated filter")
      .toContain("r2");
    expect.soft(diagnostics.sorted, "invalid sort formula").toContain("r2");
    expect
      .soft(diagnostics.missing, "missing sort formula")
      .toContain("formula.r2");
    expect.soft(diagnostics.saved, "invalid saved formula").toContain("r2");
  });
  it("uses native filtering, sorting, limits and current-note context", () => {
    expect(runScenario("selection")).toEqual({
      unregistered: true,
      circles: ["Alpha.md", "Zebra.md"],
      outreaches: ["Campaign.md"],
      named: ["Zebra.md", "Alpha.md"],
      unknown: [],
      intersection: [],
      first: ["Alpha.md"],
      current: ["Zebra.md"],
      addedToolbars: 0,
    });
  });
  it("shows matching suggestions in the native query order", () => {
    expect(runScenario("dropdown")).toEqual({
      dropdown: ["Zebra", "Alpha"],
      addedToolbars: 0,
    });
  });
});
