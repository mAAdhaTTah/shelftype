import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  inputFields,
  isCreatable,
  mergeActions,
  mergeFields,
  orderTypes,
  parseTypeDefinition,
  splitDefinition,
} from "../src/core/schema";

const person = `---
label: Person
plural: People
folder: objects/people
filename: "{{first_name}} {{last_name}}"
tags: [inbox]
fields:
  - name: first_name
    required: true
  - name: emails
    type: list
  - name: phone_numbers
    type: list
    of:
      type: object
      fields:
        - name: type
          type: select
          options: [mobile, home]
        - name: number
form: [first_name]
actions:
  - id: remove-from-inbox
    do: remove-tag
    tag: inbox
---
Docs about the type.

%% shelftype:template %%

# Notes

%% shelftype:embed %%
\`field:first_name\`

\`\`\`dataview
LIST
\`\`\`
`;

describe("splitDefinition", () => {
  it("splits frontmatter and sections", () => {
    const { frontmatter, sections } = splitDefinition(person);
    expect(frontmatter).toContain("label: Person");
    expect(sections.template).toBe("# Notes");
    expect(sections.embed).toBe("`field:first_name`\n\n```dataview\nLIST\n```");
  });

  it("keeps a horizontal rule inside a section", () => {
    const { sections } = splitDefinition(
      "---\na: 1\n---\n%% shelftype:template %%\none\n\n---\n\ntwo\n",
    );
    expect(sections.template).toBe("one\n\n---\n\ntwo");
  });
});

describe("parseTypeDefinition", () => {
  it("parses a full definition with defaults filled in", () => {
    const { type, problems } = parseTypeDefinition(person, "person", parse);
    expect(problems).toEqual([]);
    expect(type).toMatchObject({
      name: "person",
      label: "Person",
      plural: "People",
      tag: "person",
      tags: ["inbox"],
      folder: "objects/people",
      form: ["first_name"],
      template: "# Notes",
    });
    expect(type?.fields[0]).toMatchObject({
      name: "first_name",
      type: "text",
      label: "First name",
      required: true,
    });
    expect(type?.fields[1]?.of?.type).toBe("text");
    expect(type?.fields[2]?.of?.fields?.[0]?.options).toEqual([
      { value: "mobile", label: "Mobile" },
      { value: "home", label: "Home" },
    ]);
    expect(type?.actions[0]).toMatchObject({
      id: "remove-from-inbox",
      label: "Remove from inbox",
      do: "remove-tag",
      tag: "inbox",
    });
  });

  it("leaves computed fields out of the form", () => {
    const { type, problems } = parseTypeDefinition(
      `---
periodic: daily
fields:
  - { name: date, type: date, default: "{{date}}" }
  - { name: tags, type: tags }
  - { name: previous, type: link, to: daily, relation: previous }
---`,
      "daily",
      parse,
    );
    expect(problems).toEqual([]);
    expect(type?.form).toEqual(["date"]);
    expect(inputFields(type!).map(f => f.name)).toEqual(["date"]);
  });

  it("reports problems without throwing", () => {
    const { type, problems } = parseTypeDefinition(
      `---
fields:
  - name: a
    type: nope
  - name: b
    type: select
  - name: c
    type: link
    relation: previous
form: [zzz]
actions:
  - id: x
    do: remove-tag
---`,
      "thing",
      parse,
    );
    expect(type?.fields.map(f => f.name)).toEqual(["b", "c"]);
    expect(problems.join("\n")).toMatch(/unknown type "nope"/);
    expect(problems.join("\n")).toMatch(/select needs options/);
    expect(problems.join("\n")).toMatch(/relation only works on a periodic/);
    expect(problems.join("\n")).toMatch(/"zzz" is not an editable field/);
    expect(problems.join("\n")).toMatch(/remove-tag needs a tag/);
  });

  it("rejects a file with no frontmatter or a bad name", () => {
    expect(parseTypeDefinition("hello", "x", parse).type).toBeNull();
    expect(
      parseTypeDefinition("---\nfilename: a\n---", "bad name", parse).type,
    ).toBeNull();
  });
});

describe("notes with several types", () => {
  const make = (name: string, yaml: string) =>
    parseTypeDefinition(`---\n${yaml}\n---`, name, parse).type!;
  const essay = make(
    "essay",
    "folder: objects/essays\nfilename: '{{title}}'\nfields:\n  - name: title\n  - { name: url, label: Essay URL }\nactions:\n  - { id: publish, do: add-tag, tag: published }",
  );
  const web = make(
    "web",
    "fields:\n  - { name: url, label: Web URL }\n  - name: published_at\nactions:\n  - { id: publish, do: add-tag, tag: live }\n  - { id: unpublish, do: remove-tag, tag: live }",
  );
  const gallery = make(
    "gallery",
    "folder: objects/galleries\nfilename: '{{title}}'\nfields:\n  - name: images",
  );
  const all = [web, gallery, essay].map(type => ({
    type,
    folder: type.folder,
  }));

  it("treats a type with no filename as a mixin", () => {
    expect(isCreatable(essay)).toBe(true);
    expect(isCreatable(web)).toBe(false);
  });

  it("puts the type whose folder holds the note first, then tag order", () => {
    const order = (path: string, tags: string[]) =>
      orderTypes(all, path, tags).map(t => t.name);
    expect(
      order("objects/galleries/Trip.md", ["essay", "web", "gallery"]),
    ).toEqual(["gallery", "essay", "web"]);
    expect(order("elsewhere/Trip.md", ["web", "inbox", "essay"])).toEqual([
      "web",
      "essay",
    ]);
    expect(order("objects/essays/Trip.md", ["inbox"])).toEqual([]);
  });

  it("merges fields and actions, first definition winning", () => {
    const fields = mergeFields([essay, web]);
    expect(fields.map(f => f.name)).toEqual(["title", "url", "published_at"]);
    expect(fields[1]?.label).toBe("Essay URL");
    const actions = mergeActions([essay, web]);
    expect(actions.map(a => [a.id, a.tag])).toEqual([
      ["publish", "published"],
      ["unpublish", "live"],
    ]);
  });
});
