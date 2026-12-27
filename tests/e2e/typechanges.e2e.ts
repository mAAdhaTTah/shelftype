import { describe, expect, it, onTestFinished } from "vitest";
import {
  evaluate,
  frontmatter,
  ob,
  obReadOnly,
  read,
  waitFor,
} from "./support/obsidian";
import {
  cliInteraction,
  formMeeting,
  formPerson,
  PEOPLE,
  reserve,
  seed,
  seedCliPerson,
  seedPerson,
} from "./support/fixtures";

const PERSON_TYPE = "_meta/types/person/type.md";
const grace = `${PEOPLE}/Grace Hopper.md`;

/** Form meeting, with these fields in place of its usual ones. */
const seedMeeting = (fields: Record<string, unknown>) =>
  seed([formMeeting, { tags: ["inbox", "interaction"], ...fields }]);

/**
 * Put files back as they are now when the test finishes, and wait for the
 * person type to load as it was. For tests that rename a field.
 */
function restoreAfter(...paths: string[]) {
  const originals = paths.map((path): [string, string] => [path, read(path)]);
  onTestFinished(() =>
    evaluate(async ({ app, until, note }, originals) => {
      for (const [path, content] of originals) {
        const file = note(path);
        if ((await app.vault.read(file)) !== content)
          await app.vault.modify(file, content);
      }
      await until(
        () =>
          app.plugins.plugins.shelftype.registry
            .get("person")
            ?.fields.some(f => f.name === "last_name"),
        8000,
        "person to load with last_name again",
      );
    }, originals),
  );
}

describe("Fields panel", () => {
  it("keeps a venue that is no longer an option while the summary is edited", async () => {
    seedMeeting({ title: "Form meeting", date: "2026-12-04", venue: "teams" });
    const shown = evaluate(
      async ({ until, find, openNote, panelOf, type }, path) => {
        const view = await openNote(path, "source");
        const el = await panelOf(view, path);
        const venue = find(el, '[data-field="venue"]');
        const select = find<HTMLSelectElement>(venue, "select");
        const flag = await until(() =>
          venue
            .querySelector<HTMLElement>(".shelftype-field-problem")
            ?.innerText.trim(),
        );
        const option = select.selectedOptions[0]?.text;
        type(
          find<HTMLTextAreaElement>(
            find(el, '[data-field="summary"]'),
            "textarea",
          ),
          "Talked about types",
        );
        return { flag, option };
      },
      formMeeting,
    );
    expect.soft(shown).toEqual({
      flag: '"teams" is not one of the options. Pick one of: google-meet, zoom, in-person, call.',
      option: "teams (not an option)",
    });
    const saved = await waitFor("the summary to be saved", () => {
      const fm = frontmatter(formMeeting);
      return fm.summary === "Talked about types" ? fm : undefined;
    });
    expect(saved.venue).toBe("teams");
  });

  it("keeps a phone number's unknown key and old option while another number is edited", async () => {
    const work = { type: "work", number: "555-0100", ext: "12" };
    seedPerson({
      phone_numbers: [work, { type: "mobile", number: "555-0101" }],
    });
    const flags = evaluate(
      async ({ until, find, openNote, panelOf, type }, path) => {
        const view = await openNote(path, "source");
        const el = await panelOf(view, path);
        const field = find(el, '[data-field="phone_numbers"]');
        const problems = () =>
          [
            ...field.querySelectorAll<HTMLElement>(".shelftype-field-problem"),
          ].map(p => p.innerText.trim());
        const shown = await until(() => problems().length === 2 && problems());
        const second = field.querySelectorAll(".shelftype-list-row")[1]!;
        const number = [
          ...second.querySelectorAll<HTMLInputElement>("input"),
        ].find(i => i.value === "555-0101")!;
        type(number, "555-0199");
        return shown;
      },
      formPerson,
    );
    expect
      .soft(flags)
      .toEqual([
        '"work" is not one of the options. Pick one of: mobile, home, unknown.',
        '"ext" is not one of its keys, so the fields panel does not show it. Remove it. Its keys are: type, number.',
      ]);
    const saved = await waitFor("the edited number to be saved", () => {
      const phones = frontmatter(formPerson).phone_numbers as {
        number: string;
      }[];
      return phones[1]?.number === "555-0199" && phones;
    });
    expect(saved).toEqual([work, { type: "mobile", number: "555-0199" }]);
  });

  it("flags a missing required date and fills in its default", async () => {
    // A blank key must not stand in for the {{date}} placeholder.
    seedMeeting({ title: "Form meeting", date: null });
    const result = evaluate(
      async ({ until, find, openNote, panelOf }, path) => {
        const view = await openNote(path, "source");
        const el = await panelOf(view, path);
        const date = find(el, '[data-field="date"]');
        const flag = await until(() =>
          date
            .querySelector<HTMLElement>(".shelftype-problem-text")
            ?.innerText.trim(),
        );
        find<HTMLButtonElement>(
          date,
          ".shelftype-field-problem-button",
        ).click();
        return { flag, today: window.moment().format("YYYY-MM-DD") };
      },
      formMeeting,
    );
    expect
      .soft(result.flag)
      .toBe("This field is required, and the note has no value for it.");
    await waitFor(
      "the default date",
      () => frontmatter(formMeeting).date === result.today,
    );
  });
});

describe("Checking notes", () => {
  it("reports a venue that is no longer an option and a required field with no value", () => {
    seedMeeting({ venue: "teams", date: "2026-12-04" });
    const all = JSON.parse(
      obReadOnly("shelftype:check-notes", "type=interaction", "format=json"),
    ) as { path: string }[];
    expect(all.filter(p => p.path === formMeeting)).toEqual([
      {
        path: formMeeting,
        field: "title",
        at: "title",
        kind: "required",
        problem: "This field is required, and the note has no value for it.",
        fix: "Give it a value.",
      },
      {
        path: formMeeting,
        field: "venue",
        at: "venue",
        kind: "option",
        problem: '"teams" is not one of the options.',
        fix: "Pick one of: google-meet, zoom, in-person, call.",
      },
    ]);
    expect(obReadOnly("shelftype:check-notes", "type=interaction")).toContain(
      `${formMeeting}  (venue)\n  "teams" is not one of the options.\n  Fix: Pick one of: google-meet, zoom, in-person, call.`,
    );
  });
});

describe("Renaming a field", () => {
  it("previews a rename and lists a Bases filter it would not change, changing nothing", () => {
    seedPerson();
    const base = "Rename check.base";
    reserve(base);
    evaluate(async ({ app }, base) => {
      await app.vault.create(
        base,
        'filters:\n  and:\n    - last_name == "Person"\n',
      );
    }, base);
    const definition = read(PERSON_TYPE);
    const output = ob(
      "shelftype:rename-field",
      "type=person",
      "from=last_name",
      "to=surname",
    );
    expect
      .soft(output)
      .toContain(
        'Would rename "last_name" to "surname" in 3 notes and 1 definition file.',
      );
    expect.soft(output).toContain(`  ${formPerson}\n`);
    expect.soft(output).toContain(`${base}:3  - last_name == "Person"`);
    expect.soft(output).toContain("Nothing was changed.");
    expect.soft(read(PERSON_TYPE)).toBe(definition);
    expect(frontmatter(formPerson).last_name).toBe("Person");
  });

  it("renames a field in type.md and in every person note, keeping key order", async () => {
    restoreAfter(PERSON_TYPE, grace);
    seedPerson();
    const output = ob(
      "shelftype:rename-field",
      "type=person",
      "from=last_name",
      "to=surname",
      "confirm",
    );
    expect
      .soft(output)
      .toContain(
        'Renamed "last_name" to "surname" in 3 notes and 1 definition file.',
      );
    const loaded = evaluate(async ({ app, until }) =>
      until(
        () => {
          const person = app.plugins.plugins.shelftype.registry.get("person");
          return (
            person?.fields.some(f => f.name === "surname") && {
              filename: person.filename,
              form: person.form,
            }
          );
        },
        8000,
        "person to load with surname",
      ),
    );
    expect.soft(loaded).toEqual({
      filename: "{{first_name}} {{surname}}",
      form: ["first_name", "surname"],
    });
    expect.soft(read(PERSON_TYPE)).toContain("  - name: surname\n");
    expect.soft(Object.entries(frontmatter(formPerson))).toEqual([
      ["tags", ["inbox", "person"]],
      ["first_name", "Form"],
      ["surname", "Person"],
    ]);
    expect(frontmatter(grace)).toEqual({
      tags: ["person"],
      first_name: "Grace",
      surname: "Hopper",
    });
  });

  it("refuses when a note has values under both names", () => {
    seedPerson({ surname: "Persson" });
    seedCliPerson();
    const definition = read(PERSON_TYPE);
    const output = ob(
      "shelftype:rename-field",
      "type=person",
      "from=last_name",
      "to=surname",
      "confirm",
    );
    expect
      .soft(output)
      .toBe(
        `Error: ${formPerson}: it has values under both "last_name" and "surname". Keep one: clear the other, then run the command again.\nNothing was changed.`,
      );
    expect.soft(read(PERSON_TYPE)).toBe(definition);
    expect(frontmatter(`${PEOPLE}/Cli Person.md`).last_name).toBe("Person");
  });
});

describe("Filling defaults", () => {
  it("fills in a missing date on interactions and keeps the ones there", async () => {
    seedMeeting({ title: "Form meeting" });
    seed([
      cliInteraction,
      { tags: ["interaction"], title: "1:1 Cli Person", date: "2026-12-03" },
    ]);
    const preview = ob("shelftype:fill-defaults", "type=interaction");
    expect
      .soft(preview)
      .toMatch(
        new RegExp(
          `^Would fill in defaults on 1 note:\n  ${formMeeting}: date=\\d{4}-\\d{2}-\\d{2}\n\nNothing was changed\\.`,
        ),
      );
    expect.soft(frontmatter(formMeeting).date).toBeUndefined();
    const today = evaluate(() => window.moment().format("YYYY-MM-DD"));
    expect(ob("shelftype:fill-defaults", "type=interaction", "confirm")).toBe(
      `Filled in defaults on 1 note:\n  ${formMeeting}: date=${today}`,
    );
    await waitFor(
      "the date to be filled in",
      () => frontmatter(formMeeting).date === today,
    );
    expect(frontmatter(cliInteraction).date).toBe("2026-12-03");
  });
});
