import { describe, it, expect } from "vitest";
import { evaluate, frontmatter, ob, waitFor } from "./support/obsidian";
import {
  cliInteraction,
  formPerson,
  INTERACTIONS,
  PEOPLE,
  reserve,
  seedCliPerson,
  seedInteractions,
  seedPerson,
  seedPrimaryInteraction,
  setRename,
} from "./support/fixtures";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { vault } from "./support/obsidian";

const exists = (path: string) => existsSync(join(vault, path));
const renamed = `${PEOPLE}/Form Persson.md`;

describe("Renaming notes", () => {
  it("offers to rename a note whose fields name it differently", async () => {
    seedPerson();
    reserve(renamed);
    const offer = evaluate(
      async ({ find, type, until, openNote, panelOf }, path) => {
        const el = await panelOf(await openNote(path, "preview"), path);
        type(
          find<HTMLInputElement>(el, '[data-field="last_name"] input'),
          "Persson",
        );
        const hint = await until(
          () => {
            const hint = el.querySelector<HTMLElement>(".shelftype-rename");
            return hint?.isShown() ? hint : undefined;
          },
          8000,
          "the rename hint to appear",
        );
        const text = hint.innerText;
        find(hint, "button").click();
        return text;
      },
      formPerson,
    );
    expect
      .soft(offer, "person: the panel names the note its fields give it")
      .toContain('Its fields name this note "Form Persson".');
    await waitFor("the note to be renamed", () => exists(renamed));
    expect.soft(exists(formPerson), "the old path is gone").toBe(false);
    expect
      .soft(
        evaluate(async ({ until, openNote, panelOf }, path) => {
          const el = await panelOf(await openNote(path, "preview"), path);
          return until(
            () =>
              !el.querySelector<HTMLElement>(".shelftype-rename")?.isShown(),
            8000,
            "the rename hint to go away",
          );
        }, renamed),
        "person: once renamed, the hint goes away",
      )
      .toBe(true);
  });

  it("renames on a finished edit when the type says auto", async () => {
    setRename("person", "auto");
    seedPerson();
    reserve(renamed);
    evaluate(async ({ find, type, openNote, panelOf }, path) => {
      const el = await panelOf(await openNote(path, "preview"), path);
      type(
        find<HTMLInputElement>(el, '[data-field="last_name"] input'),
        "Persson",
      );
    }, formPerson);
    await waitFor("the note to be renamed", () => exists(renamed));
    expect.soft(exists(formPerson), "the old path is gone").toBe(false);
    expect
      .soft(
        evaluate(async ({ app, until }, path) => {
          await until(() => app.workspace.getActiveFile()?.path === path);
          return until(() => {
            const el = document.querySelector<HTMLElement>(
              `.shelftype-panel[data-path="${CSS.escape(path)}"]`,
            );
            const input = el?.querySelector<HTMLInputElement>(
              '[data-field="last_name"] input',
            );
            return input?.value;
          });
        }, renamed),
        "person: the panel follows the note to its new name",
      )
      .toBe("Persson");
    expect(frontmatter(renamed).last_name).toBe("Persson");
  });

  it("renames from the CLI when setting fields on an auto type", () => {
    setRename("person", "auto");
    seedPerson();
    reserve(renamed);
    expect(
      ob(
        "shelftype:set:person",
        `path=${formPerson}`,
        "values.last_name=Persson",
      ),
    ).toBe(renamed);
    expect(exists(formPerson)).toBe(false);
    expect(frontmatter(renamed).last_name).toBe("Persson");
  });

  it("leaves the name alone when the type says never, until asked", async () => {
    setRename("person", "never");
    seedPerson();
    reserve(renamed);
    expect(
      ob(
        "shelftype:set:person",
        `path=${formPerson}`,
        "values.last_name=Persson",
      ),
    ).toBe(formPerson);
    expect
      .soft(
        evaluate(async ({ until, sleep, openNote, panelOf }, path) => {
          const el = await panelOf(await openNote(path, "preview"), path);
          await until(
            () =>
              el.querySelector<HTMLInputElement>(
                '[data-field="last_name"] input',
              )?.value === "Persson",
          );
          await sleep(500);
          return el.querySelector<HTMLElement>(".shelftype-rename")?.isShown();
        }, formPerson),
        "person: with rename: never, the panel offers nothing",
      )
      .toBe(false);
    evaluate(async ({ app, until, note }, path) => {
      await app.workspace.getLeaf(false).openFile(note(path));
      await until(() => app.workspace.getActiveFile()?.path === path);
      app.commands.executeCommandById("shelftype:rename-from-fields");
    }, formPerson);
    await waitFor("the command to rename the note", () => exists(renamed));
    expect(exists(formPerson)).toBe(false);
  });

  it("refuses a name another note has, changing nothing", () => {
    seedPerson();
    seedCliPerson();
    // The person type asks, so setting the fields leaves the name.
    ob("shelftype:set:person", `path=${formPerson}`, "values.first_name=Cli");
    expect(ob("shelftype:refile", `path=${formPerson}`)).toMatch(
      /^Error: A note already exists at objects\/people\/Cli Person\.md, so the note was not renamed\./,
    );
    expect(
      ob(
        "shelftype:set:person",
        `path=${formPerson}`,
        "values.last_name=Person",
        "values.job_title=Countess",
        "location=rename",
      ),
    ).toMatch(/^Error: A note already exists at .*, so nothing was changed\./);
    expect(frontmatter(formPerson)).toEqual({
      tags: ["inbox", "person"],
      first_name: "Cli",
      last_name: "Person",
    });
  });

  it("names an interaction from its date and title", () => {
    seedPrimaryInteraction();
    const target = `${INTERACTIONS}/2026-12-05 Planning.md`;
    reserve(target);
    ob(
      "shelftype:set:interaction",
      `path=${cliInteraction}`,
      "values.title=Planning",
      "values.date=2026-12-05",
    );
    expect(ob("shelftype:refile", `path=${cliInteraction}`, "dry-run")).toBe(
      `Would rename ${cliInteraction} to ${target}`,
    );
    expect(exists(cliInteraction), "a dry run renames nothing").toBe(true);
    expect(ob("shelftype:refile", `path=${cliInteraction}`)).toBe(
      `${cliInteraction} -> ${target}`,
    );
    expect(ob("shelftype:refile", `path=${target}`)).toBe(
      `Nothing to do: ${target} already has the name its fields give it.`,
    );
  });

  it("updates links to a renamed note", async () => {
    seedInteractions();
    const cliPerson = `${PEOPLE}/Cli Personne.md`;
    reserve(cliPerson);
    const result = evaluate(async ({ app, until }, path) => {
      const vault = app.vault as typeof app.vault & {
        getConfig(key: string): unknown;
        setConfig(key: string, value: unknown): void;
      };
      const previous = vault.getConfig("alwaysUpdateLinks");
      vault.setConfig("alwaysUpdateLinks", true);
      try {
        const { api } = app.plugins.plugins.shelftype;
        await api.setFields(
          path,
          "person",
          { last_name: "Personne" },
          { location: "keep" },
        );
        const result = await api.refile(path);
        await until(() => app.vault.getFileByPath(result.path));
        return result;
      } finally {
        vault.setConfig("alwaysUpdateLinks", previous);
      }
    }, `${PEOPLE}/Cli Person.md`);
    expect(result).toEqual({
      from: `${PEOPLE}/Cli Person.md`,
      path: cliPerson,
      changed: true,
    });
    await waitFor("the interaction's link to follow the rename", () =>
      (frontmatter(cliInteraction).participants as string[]).includes(
        "[[Cli Personne]]",
      ),
    );
  });
});
