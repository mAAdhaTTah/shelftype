import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  mentions,
  renameFieldInDefinition,
  renameKey,
  renamePlaceholders,
} from "../src/core/fieldRename";
import { ValueError } from "../src/core/values";

const definition = `---
label: Person
folder: objects/people
filename: "{{first_name}} {{surname}}"
fields:
  - name: first_name
    required: true
  - name: surname # family name
    required: true
  - company
  - name: phone_numbers
    type: list
    of:
      type: object
      fields:
        - name: surname
        - name: number
  - name: joined
    default: "{{date:YYYY}} via {{ company }}"
form:
  - first_name
  - surname
actions:
  - id: hire
    do: set
    field: company
    value: Acme
  - { id: clear, do: set, field: company, value: "" }
---
The company field is documented here.
`;

const rename = (text: string, from: string, to: string) =>
  renameFieldInDefinition(text, "person", from, to, parse);

describe("renameFieldInDefinition", () => {
  it("renames a field written with name:, keeping its comment, and its form entry and placeholders", () => {
    const out = rename(definition, "surname", "last_name");
    expect(out).toContain('filename: "{{first_name}} {{last_name}}"');
    expect(out).toContain("  - name: last_name # family name");
    expect(out).toContain("form:\n  - first_name\n  - last_name\n");
    // A key of the same name inside an object field is another field.
    expect(out).toContain("        - name: surname\n");
  });

  it("renames a bare field, the actions that set it, and placeholders in defaults", () => {
    const out = rename(definition, "company", "employer");
    expect(out).toContain("  - employer\n");
    expect(out).toContain("    field: employer\n");
    expect(out).toContain("field: employer, value");
    expect(out).toContain('default: "{{date:YYYY}} via {{ employer }}"');
    // The body is documentation, left as written.
    expect(out).toContain("The company field is documented here.");
  });

  it("renames in a flow form list and a name: under the item", () => {
    const text = `---
fields:
  - type: date
    name: met
  - other
form: [other, met]
---
`;
    const out = rename(text, "met", "met_on");
    expect(out).toContain("    name: met_on\n");
    expect(out).toContain("form: [other, met_on]");
  });

  it("refuses a definition laid out in a way it does not edit", () => {
    const text = `---\nfields: [first_name, surname]\n---\n`;
    expect(() => rename(text, "surname", "last_name")).toThrow(ValueError);
    expect(() => rename(text, "surname", "last_name")).toThrow(
      /block under "fields:"/,
    );
  });

  it("refuses a field it cannot find", () => {
    expect(() => rename(definition, "nickname", "alias")).toThrow(
      /entry for "nickname" could not be found/,
    );
  });
});

describe("renamePlaceholders", () => {
  it("renames the field's placeholders, with or without a format", () => {
    expect(
      renamePlaceholders(
        "{{met}} {{ met:YYYY }} {{metric}} {{title}}",
        "met",
        "met_on",
      ),
    ).toBe("{{met_on}} {{ met_on:YYYY }} {{metric}} {{title}}");
  });
});

describe("renameKey", () => {
  it("renames a key where it is, and gives way over an empty new key", () => {
    const frontmatter: Record<string, unknown> = {
      tags: ["person"],
      last_name: "",
      surname: "Lovelace",
      company: "Engines",
    };
    renameKey(frontmatter, "surname", "last_name");
    expect(Object.entries(frontmatter)).toEqual([
      ["tags", ["person"]],
      ["last_name", "Lovelace"],
      ["company", "Engines"],
    ]);
  });
});

describe("mentions", () => {
  it("finds the name as a word, not inside another", () => {
    expect(
      mentions(
        "a.base",
        'filters: surname == "x"\nsurnames: 1\nnote.surname',
        "surname",
      ),
    ).toEqual([
      { path: "a.base", line: 1, text: 'filters: surname == "x"' },
      { path: "a.base", line: 3, text: "note.surname" },
    ]);
  });
});
