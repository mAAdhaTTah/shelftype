import { describe, it, expect } from "vitest";
import { ob, evaluate, frontmatter, read } from "./support/obsidian";
import {
  PEOPLE,
  seedCliPerson,
  seedPerson,
  formPerson,
} from "./support/fixtures";

const cliPerson = `${PEOPLE}/Cli Person.md`;

describe("Setting fields from the CLI", () => {
  it("sets the given fields and changes nothing else", () => {
    seedCliPerson();
    expect(
      ob(
        "shelftype:set:person",
        `path=${cliPerson}`,
        "values.company=Analytical Engines",
        "values.emails=cli@example.com,person@example.com",
      ),
    ).toBe(cliPerson);
    expect(frontmatter(cliPerson)).toEqual({
      tags: ["inbox", "person"],
      first_name: "Cli",
      last_name: "Person",
      company: "Analytical Engines",
      emails: ["cli@example.com", "person@example.com"],
    });
  });

  it("clears a field given an empty value", () => {
    seedPerson({ company: "Analytical Engines", github: "form" });
    expect(
      ob("shelftype:set:person", `path=${formPerson}`, "values.company="),
    ).toBe(formPerson);
    expect(frontmatter(formPerson)).toEqual({
      tags: ["inbox", "person"],
      first_name: "Form",
      last_name: "Person",
      github: "form",
    });
  });

  it("refuses to clear a required field and writes nothing", () => {
    seedCliPerson();
    const before = read(cliPerson);
    expect(
      ob(
        "shelftype:set:person",
        `path=${cliPerson}`,
        "values.company=Analytical Engines",
        "values.first_name=",
      ),
    ).toMatch(/^Error: first_name: this field is required/);
    expect(read(cliPerson)).toBe(before);
  });

  it("rejects a note that does not have the type", () => {
    seedCliPerson();
    const before = read(cliPerson);
    expect(
      ob(
        "shelftype:set:interaction",
        `path=${cliPerson}`,
        "values.title=Not an interaction",
      ),
    ).toMatch(
      /^Error: objects\/people\/Cli Person\.md: the note does not have the type "interaction"/,
    );
    expect(read(cliPerson)).toBe(before);
  });

  it("rejects a value in the wrong format", () => {
    seedCliPerson();
    const before = read(cliPerson);
    expect(
      ob("shelftype:set:person", `path=${cliPerson}`, "values.birthday=soon"),
    ).toMatch(/^Error: birthday: expected a date as YYYY-MM-DD/);
    expect(read(cliPerson)).toBe(before);
  });
});

describe("Setting fields through the API", () => {
  it("sets and clears fields and resolves to the path", () => {
    seedPerson({ company: "Analytical Engines" });
    const result = evaluate(
      async ({ app }, path) =>
        app.plugins.plugins.shelftype.api.setFields(path, "person", {
          company: null,
          job_title: "Countess",
        }),
      formPerson,
    );
    expect(result).toEqual({ path: formPerson });
    expect(frontmatter(formPerson)).toEqual({
      tags: ["inbox", "person"],
      first_name: "Form",
      last_name: "Person",
      job_title: "Countess",
    });
  });
});
