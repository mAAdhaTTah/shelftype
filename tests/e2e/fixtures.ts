import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect } from "vitest";
import { stringify } from "yaml";
import { evaluate, ob, obReadOnly, read, vault } from "./obsidian";

export const PEOPLE = "objects/people";
export const INTERACTIONS = "objects/interactions";
export const DAILY = "objects/daily";
export const daily = (day: number) => `${DAILY}/2026-12-0${day}.md`;
export const formPerson = `${PEOPLE}/Form Person.md`;
export const formMeeting = `${INTERACTIONS}/2026-12-04 Form meeting.md`;
export const cliInteraction = `${INTERACTIONS}/2026-12-03 1-1 Cli Person.md`;

const created = new Set<string>();
// Register before writing, including paths created indirectly by a command.
export function reserve(...paths: string[]) {
  for (const path of paths) {
    if (existsSync(join(vault, path)))
      throw new Error("Fixture already exists: " + path);
    created.add(path);
  }
}
beforeEach(() => {
  created.clear();
  // Inserting a period can also change links on neighbouring notes.
  const seeds = [`${PEOPLE}/Ada Lovelace.md`];
  for (const folder of [DAILY, "objects/weekly"]) {
    for (const name of readdirSync(join(vault, folder))) {
      if (name.endsWith(".md")) seeds.push(`${folder}/${name}`);
    }
  }
  const originals = seeds.map((path): [string, string] => [path, read(path)]);
  ob("dev:errors", "clear");
  return () => {
    evaluate(
      async ({ app, until, closeModals, note }, paths, originals) => {
        await closeModals();
        for (const path of paths) {
          const file = app.vault.getAbstractFileByPath(path);
          if (file) await app.vault.delete(file, true);
        }
        for (const [path, content] of originals) {
          const file = note(path);
          if ((await app.vault.read(file)) !== content)
            await app.vault.modify(file, content);
        }
        await until(
          () => app.plugins.plugins.shelftype.registry.all().length === 5,
        );
      },
      [...created],
      originals,
    );
    expect(obReadOnly("dev:errors")).toMatch(/^No errors/);
  };
});

function seed(path: string, fields: Record<string, unknown>, body = "") {
  reserve(path);
  const content = `---\n${stringify(fields)}---\n${body}`;
  evaluate(
    async ({ app, until }, path, content) => {
      const file = await app.vault.create(path, content);
      await until(() => app.metadataCache.getFileCache(file)?.frontmatter);
    },
    path,
    content,
  );
}
export function seedDaily(day: number) {
  seed(daily(day), { date: `2026-12-0${day}`, tags: ["daily"] });
}
export function seedPerson() {
  seed(formPerson, {
    tags: ["inbox", "person"],
    first_name: "Form",
    last_name: "Person",
  });
}
export function seedInteractions() {
  seedPerson();
  seed(`${PEOPLE}/Cli Person.md`, {
    tags: ["inbox", "person"],
    first_name: "Cli",
    last_name: "Person",
  });
  seed(
    cliInteraction,
    {
      tags: ["inbox", "interaction"],
      title: "1:1 Cli Person",
      date: "2026-12-03",
      summary: "Talked about types",
      participants: ["[[Cli Person]]", "[[Ada Lovelace]]"],
    },
    "# Notes",
  );
  seed(formMeeting, {
    tags: ["inbox", "interaction"],
    title: "Form meeting",
    date: "2026-12-04",
    participants: ["[[Ada Lovelace]]", "[[Form Person]]"],
  });
}
