import { describe, it, expect } from "vitest";
import {
  ob,
  evaluate,
  frontmatter,
  read,
  body,
  waitFor,
} from "./support/obsidian";
import {
  PEOPLE,
  seedCliPerson,
  seedPerson,
  seedPrimaryInteraction,
  formPerson,
  cliInteraction,
  reserve,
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

describe("Reading a note from the CLI", () => {
  it("shows a note's types, values and actions as JSON", () => {
    seedPrimaryInteraction();
    expect(
      JSON.parse(ob("shelftype:get", `path=${cliInteraction}`, "format=json")),
    ).toMatchObject({
      path: cliInteraction,
      types: ["interaction"],
      fields: {
        title: "1:1 Cli Person",
        date: "2026-12-03",
        summary: "Talked about types",
        participants: ["[[Cli Person]]", "[[Ada Lovelace]]"],
      },
      actions: [
        { id: "remove-from-inbox", label: "Remove from inbox", applies: true },
      ],
    });
  });

  it("shows a value set just before", () => {
    seedCliPerson();
    ob("shelftype:set:person", `path=${cliPerson}`, "values.company=Acme");
    const text = ob("shelftype:get", `path=${cliPerson}`);
    expect(text).toMatch(/^objects\/people\/Cli Person\.md\nTypes: person\n/);
    expect(text).toContain("  company\tAcme");
    expect(text).toContain("  birthday\t(empty)");
  });

  it("reports a note that does not exist", () => {
    expect(ob("shelftype:get", "path=Nowhere.md")).toBe(
      "Error: path: there is no note at Nowhere.md.",
    );
  });
});

describe("Listing objects from the CLI", () => {
  it("lists a type's notes by path with the chosen fields", () => {
    seedCliPerson();
    expect(
      JSON.parse(
        ob(
          "shelftype:list",
          "type=person",
          "fields=first_name,emails",
          "format=json",
        ),
      ),
    ).toEqual([
      {
        path: `${PEOPLE}/Ada Lovelace.md`,
        values: { first_name: "Ada", emails: ["ada@example.com"] },
      },
      {
        path: `${PEOPLE}/Cli Person.md`,
        values: { first_name: "Cli", emails: null },
      },
      {
        path: `${PEOPLE}/Grace Hopper.md`,
        values: { first_name: "Grace", emails: null },
      },
    ]);
  });

  it("shows the form's fields as a table by default", () => {
    seedCliPerson();
    expect(ob("shelftype:list", "type=person").split("\n")).toEqual([
      "path\tfirst_name\tlast_name",
      `${PEOPLE}/Ada Lovelace.md\tAda\tLovelace`,
      `${PEOPLE}/Cli Person.md\tCli\tPerson`,
      `${PEOPLE}/Grace Hopper.md\tGrace\tHopper`,
    ]);
  });

  it("rejects a field the type does not have", () => {
    expect(ob("shelftype:list", "type=person", "fields=shoe_size")).toMatch(
      /^Error: fields: the type "person" has no field "shoe_size"\. Its fields are: first_name, /,
    );
  });
});

describe("Running actions from the CLI", () => {
  it("runs a tag action, then reports that there is nothing to do", () => {
    seedPrimaryInteraction();
    expect(
      ob("shelftype:action", `path=${cliInteraction}`, "id=remove-from-inbox"),
    ).toBe(cliInteraction);
    expect(frontmatter(cliInteraction).tags).toEqual(["interaction"]);
    expect(
      ob("shelftype:action", `path=${cliInteraction}`, "id=remove-from-inbox"),
    ).toBe(
      `Nothing to do: the "Remove from inbox" action would not change ${cliInteraction}.`,
    );
  });

  it("rejects an action the note does not have", () => {
    seedPrimaryInteraction();
    expect(ob("shelftype:action", `path=${cliInteraction}`, "id=archive")).toBe(
      `Error: id: ${cliInteraction} has no action "archive". Its actions are: remove-from-inbox.`,
    );
  });

  it("runs a command action on the given note, not the open one", async () => {
    const ritual = "_meta/types/ritual/type.md";
    const target = "Ritual note.md";
    reserve("_meta/types/ritual", target);
    evaluate(
      async ({ app, until }, ritual, target) => {
        await app.vault.createFolder("_meta/types/ritual");
        await app.vault.create(
          ritual,
          "---\nactions:\n  - id: perform\n    label: Perform\n    do: command\n    command: templater-obsidian:replace-in-file-templater\n---\n",
        );
        await until(() => app.plugins.plugins.shelftype.registry.get("ritual"));
        const file = await app.vault.create(
          target,
          '---\ntags:\n  - ritual\n---\n<% "performed" %>\n',
        );
        await until(() => app.metadataCache.getFileCache(file)?.frontmatter);
      },
      ritual,
      target,
    );
    const ada = `${PEOPLE}/Ada Lovelace.md`;
    const before = read(ada);
    evaluate(async ({ openNote }, ada) => {
      await openNote(ada, "source");
    }, ada);
    expect(ob("shelftype:action", `path=${target}`, "id=perform")).toBe(target);
    await waitFor(
      "Templater to run on the note",
      () => !body(target).includes("<%"),
    );
    expect(body(target).trim()).toBe("performed");
    expect(read(ada)).toBe(before);
    expect(evaluate(({ app }) => app.workspace.getActiveFile()?.path)).toBe(
      target,
    );
  });
});
