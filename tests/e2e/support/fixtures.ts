import type { TFile } from "obsidian";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, onTestFinished } from "vitest";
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
      async (
        { app, until, closeModals, closePreviews, clearNotices, note },
        paths,
        originals,
      ) => {
        await closeModals();
        await closePreviews();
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
          () => {
            const { registry, notifier } = app.plugins.plugins.shelftype;
            // A reload the notifier has not settled yet would carry this
            // test's problems into the next one.
            return (
              registry.all().length === 5 &&
              registry.problems.size === 0 &&
              notifier.idle
            );
          },
          8000,
          "the bundled types, clean diagnostics and a settled notifier",
        );
        // A notice outlives its test; the next would take it for its own.
        clearNotices();
      },
      [...created],
      originals,
    );
    expect(obReadOnly("dev:errors")).toMatch(/^No errors/);
  };
});

export type Fixture = [
  path: string,
  fields: Record<string, unknown>,
  body?: string,
];

export function seed(...fixtures: Fixture[]) {
  reserve(...fixtures.map(([path]) => path));
  const contents = fixtures.map(
    ([path, fields, body = ""]): [string, string] => [
      path,
      `---\n${stringify(fields)}---\n${body}`,
    ],
  );
  evaluate(async ({ app, until }, contents) => {
    const files: TFile[] = [];
    for (const [path, content] of contents)
      files.push(await app.vault.create(path, content));
    await until(() =>
      files.every(file => app.metadataCache.getFileCache(file)?.frontmatter),
    );
  }, contents);
}

const person: Fixture = [
  formPerson,
  {
    tags: ["inbox", "person"],
    first_name: "Form",
    last_name: "Person",
  },
];
const cliPerson: Fixture = [
  `${PEOPLE}/Cli Person.md`,
  {
    tags: ["inbox", "person"],
    first_name: "Cli",
    last_name: "Person",
  },
];
const primaryInteraction: Fixture = [
  cliInteraction,
  {
    tags: ["inbox", "interaction"],
    title: "1:1 Cli Person",
    date: "2026-12-03",
    summary: "Talked about types",
    participants: ["[[Cli Person]]", "[[Ada Lovelace]]"],
  },
  "# Notes",
];
const relatedInteraction: Fixture = [
  formMeeting,
  {
    tags: ["inbox", "interaction"],
    title: "Form meeting",
    date: "2026-12-04",
    participants: ["[[Ada Lovelace]]", "[[Form Person]]"],
  },
];

export function seedDaily(day: number) {
  seed([daily(day), { date: `2026-12-0${day}`, tags: ["daily"] }]);
}
export function seedPerson(fields: Record<string, unknown> = {}, body = "") {
  seed([person[0], { ...person[1], ...fields }, body]);
}
export function seedCliPerson() {
  seed(cliPerson);
}
export function seedPrimaryInteraction() {
  seed(primaryInteraction);
}
export function seedRelatedInteraction() {
  seed(relatedInteraction);
}
export function seedInteractions(includeParticipants = true) {
  seed(
    ...(includeParticipants ? [person, cliPerson] : []),
    primaryInteraction,
    relatedInteraction,
  );
}

/**
 * Give a bundled type a `rename` mode for one test. Its type.md is put back,
 * and the type reloaded, when the test finishes.
 */
export function setRename(type: string, mode: "ask" | "auto" | "never") {
  const path = `_meta/types/${type}/type.md`;
  const original = read(path);
  const load = (content: string, mode: string) =>
    evaluate(
      async ({ app, until, note }, path, type, content, mode) => {
        await app.vault.modify(note(path), content);
        await until(
          () =>
            app.plugins.plugins.shelftype.registry.get(type)?.rename === mode,
          8000,
          `${type} to load with rename: ${mode}`,
        );
      },
      path,
      type,
      content,
      mode,
    );
  onTestFinished(() => load(original, "ask"));
  load(
    original.replace(/^filename: .*$/m, line => `${line}\nrename: ${mode}`),
    mode,
  );
}
