import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  inputFields,
  isCreatable,
  mergeActions,
  mergeFields,
  orderTypes,
  parseTypeDefinition,
  splitFrontmatter,
} from "../src/core/schema";

const person = `---
label: Person
plural: People
folder: objects/people
filename: "{{first_name}}"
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
`;

describe("splitFrontmatter", () => {
  it("splits frontmatter from the body", () => {
    const { frontmatter, body } = splitFrontmatter(person);
    expect(frontmatter).toContain("label: Person");
    expect(body).toBe("Docs about the type.\n");
  });

  it("leaves a file with no frontmatter whole", () => {
    expect(splitFrontmatter("one\n\n---\n\ntwo")).toEqual({
      frontmatter: null,
      body: "one\n\n---\n\ntwo",
    });
  });
});

describe("parseTypeDefinition", () => {
  it("parses a full definition with defaults filled in", () => {
    const { type, problems } = parseTypeDefinition(person, "person", parse, {
      template: "\n# Notes\n\n---\n\nmore\n\n",
      header: "Above the note.\n",
      footer: "```dataview\nLIST\n```\n",
    });
    expect(problems).toEqual([]);
    expect(type).toMatchObject({
      name: "person",
      label: "Person",
      plural: "People",
      tag: "person",
      tags: ["inbox"],
      folder: "objects/people",
      form: ["first_name"],
      // Parts are trimmed; a rule inside one is kept.
      template: "# Notes\n\n---\n\nmore",
      header: "Above the note.",
      footer: "```dataview\nLIST\n```",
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

  describe("icon", () => {
    const definition = `---
label: Book
icon: calndar
---`;
    const parseWith = (isIcon?: (name: string) => boolean) =>
      parseTypeDefinition(
        definition,
        "book",
        parse,
        {},
        isIcon ? { isIcon } : {},
      );

    it("reports an unknown icon name at its line and leaves the type without an icon", () => {
      const { type, problems } = parseWith(() => false);
      expect(problems).toEqual([
        {
          at: "icon",
          line: 3,
          problem:
            '"calndar" is not a Lucide icon name, so the type has no icon.',
          fix: "Use a Lucide icon name, such as `calendar`. The full list is at lucide.dev/icons.",
        },
      ]);
      expect(type?.name).toBe("book");
      expect(type?.icon).toBeUndefined();
    });

    it("keeps an icon name the lookup knows", () => {
      const seen: string[] = [];
      const { type, problems } = parseWith(name => {
        seen.push(name);
        return true;
      });
      expect(problems).toEqual([]);
      expect(seen).toEqual(["calndar"]);
      expect(type?.icon).toBe("calndar");
    });

    it("keeps any icon name when no lookup is given", () => {
      const { type, problems } = parseWith();
      expect(problems).toEqual([]);
      expect(type?.icon).toBe("calndar");
    });
  });

  it("reports problems without throwing: where, what and the fix", () => {
    const { type, problems } = parseTypeDefinition(
      `---
feilds: []
filename: "{{titel}}"
fields:
  - name: title
  - name: a
    type: nope
  - name: b
    type: select
  - name: c
    type: link
    relation: previous
  - name: d
    type: chekbox
    requried: true
  - name: e
    required: "yes"
form: [zzz, titl]
actions:
  - id: x
    do: remove-tag
  - id: y
    do: delete-tag
---`,
      "thing",
      parse,
    );
    expect(type?.fields.map(f => f.name)).toEqual(["title", "b", "c", "e"]);
    const found = (at: string) => problems.find(p => p.at === at);
    // Every problem says what to change.
    for (const problem of problems) {
      expect(problem.problem).not.toBe("");
      expect(problem.fix).not.toBe("");
    }
    expect(found("feilds")).toMatchObject({
      line: 2,
      problem: '"feilds" is not a setting of a type, so it is ignored.',
    });
    expect(found("feilds")?.fix).toMatch(/Rename it to "fields"/);
    expect(found("filename")).toMatchObject({ line: 3 });
    expect(found("filename")?.fix).toMatch(/Did you mean \{\{title\}\}\?/);
    expect(found("fields › a › type")).toMatchObject({
      line: 7,
      problem: '"nope" is not a field type, so the field is left out.',
    });
    expect(found("fields › a › type")?.fix).toMatch(/Use one of: text, /);
    expect(found("fields › b")).toMatchObject({ line: 8 });
    expect(found("fields › b")?.problem).toMatch(/select field has no options/);
    expect(found("fields › c › relation")).toMatchObject({ line: 12 });
    expect(found("fields › d › requried")?.fix).toMatch(/"required"/);
    expect(found("fields › d › type")?.fix).toMatch(/one of: text/i);
    expect(found("fields › e › required")).toMatchObject({ line: 17 });
    expect(problems.filter(p => p.at === "form").map(p => p.line)).toEqual([
      18, 18,
    ]);
    expect(problems.find(p => /"titl"/.test(p.problem))?.fix).toMatch(
      /Did you mean "title"\?/,
    );
    expect(found("actions › x")).toMatchObject({ line: 20 });
    expect(found("actions › x")?.problem).toMatch(/needs "tag"/);
    expect(found("actions › y › do")).toMatchObject({ line: 23 });
    expect(found("actions › y › do")?.fix).toMatch(/Use one of: remove-tag/);
  });

  it("reads rename, asking by default", () => {
    const read = (extra: string) =>
      parseTypeDefinition(
        `---\nfilename: "{{title}}"\n${extra}fields: [title]\n---`,
        "thing",
        parse,
      );
    expect(read("").type?.rename).toBe("ask");
    expect(read("rename: auto\n").type?.rename).toBe("auto");
    expect(read("rename: auto\n").problems).toEqual([]);
    const wrong = read("rename: autoo\n");
    expect(wrong.type?.rename).toBe("ask");
    expect(wrong.problems[0]).toMatchObject({ at: "rename", line: 3 });
    expect(wrong.problems[0]?.fix).toMatch(/Did you mean "auto"\?/);
  });

  it("says when rename can have no effect", () => {
    const problem = (frontmatter: string) =>
      parseTypeDefinition(`---\n${frontmatter}\n---`, "thing", parse)
        .problems[0];
    expect(
      problem('filename: "{{time}} {{title}}"\nrename: auto\nfields: [title]')
        ?.problem,
    ).toMatch(/\{\{time\}\}, the moment a note was made/);
    expect(problem("periodic: daily\nrename: ask")?.problem).toMatch(
      /Periodic Notes names/,
    );
    expect(problem("rename: auto\nfields: [slug]")?.problem).toMatch(/mixin/);
    // A date field backs {{date}}; "never" needs no warning.
    expect(
      problem(
        'filename: "{{date}}"\nrename: auto\nfields: [{ name: date, type: date }]',
      ),
    ).toBeUndefined();
    expect(
      problem('filename: "{{time}}"\nrename: never\nfields: [title]'),
    ).toBeUndefined();
  });

  it("says which line broken YAML is on", () => {
    const { type, problems } = parseTypeDefinition(
      "---\nfolder: a\nfields:\n  - name: x\n   type: text\n---\n",
      "thing",
      parse,
    );
    expect(type).toBeNull();
    expect(problems).toHaveLength(1);
    expect(problems[0]?.problem).toMatch(/not valid YAML.*not loaded/);
    expect(problems[0]?.line).toBeGreaterThanOrEqual(4);
  });

  it("has empty parts when their files are missing", () => {
    const { type } = parseTypeDefinition(person, "person", parse);
    expect([type?.template, type?.header, type?.footer]).toEqual(["", "", ""]);
  });

  it("ignores frontmatter in the template, and says so", () => {
    const { type, problems } = parseTypeDefinition(person, "person", parse, {
      template: "---\ntags: [x]\n---\n\n# Notes\n",
    });
    expect(type?.template).toBe("# Notes");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ at: "template.md", line: 1 });
    expect(problems[0]?.fix).toMatch(/Delete the block/);
  });

  it("rejects a file with no frontmatter or a bad name", () => {
    const none = parseTypeDefinition("hello", "x", parse);
    expect(none.type).toBeNull();
    expect(none.problems[0]?.fix).toMatch(
      /Start the file with a line of "---"/,
    );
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

describe("link queries", () => {
  const parseField = (query: string) =>
    parseTypeDefinition(
      `---\nfields:\n  - name: target\n    type: link\n    query: ${query}\n---`,
      "example",
      parse,
    );

  it("keeps native filters and sorting without registering a target", () => {
    const { type, references, problems } = parseTypeDefinition(
      `---
fields:
  - name: circles
    type: list
    of:
      type: link
      query:
        filters:
          and:
            - file.hasTag("circle")
            - not: ['file.inFolder("_meta")']
        sort: [{property: file.basename, direction: ASC}]
---`,
      "person",
      parse,
    );
    expect(problems).toEqual([]);
    expect(references).toEqual([]);
    expect(type?.fields[0]?.of?.query).toEqual({
      filters: {
        and: ['file.hasTag("circle")', { not: ['file.inFolder("_meta")'] }],
      },
      sort: [{ property: "file.basename", direction: "ASC" }],
    });
  });

  it("accepts a saved view", () => {
    const { type, problems } = parseField("{base: Lists.base, view: Active}");
    expect(problems).toEqual([]);
    expect(type?.fields[0]?.query).toEqual({
      base: "Lists.base",
      view: "Active",
    });
  });

  it.each([
    "null",
    "{}",
    "{base: Lists.base}",
    "{base: Lists.base, view: Active, filters: true}",
    "{filters: {any: [x]}}",
    "{filters: {and: []}}",
    "{sort: [{property: file.basename, direction: up}]}",
    "{filter: typo}",
  ])("disables invalid query %s without dropping the field", query => {
    const { type, problems } = parseField(query);
    expect(problems[0]?.problem).toContain("Invalid link query");
    expect(type?.fields[0]?.query).toBeNull();
  });
});

describe("link extensions", () => {
  const definition = (field: string) =>
    parseTypeDefinition(
      `---\nfields:\n  - name: pictures\n    ${field}\n---`,
      "example",
      parse,
    );

  it("normalizes dots and case on list items", () => {
    const { type, problems } = definition(
      "type: list\n    of: {type: link, extensions: [.PNG, jpeg, WebP]}",
    );
    expect(problems).toEqual([]);
    expect(type?.fields[0]?.of?.extensions).toEqual(["png", "jpeg", "webp"]);
  });

  it.each([
    "png",
    "[]",
    "[png, 1]",
    "['*.jpg']",
    "[png]\n    to: person",
    "[png]\n    query: {filters: true}",
    "[png]\n    relation: previous",
  ])("disables suggestions for %s", value => {
    const { type, problems } = definition(
      `type: link\n    extensions: ${value}`,
    );
    expect(problems[0]?.problem).toContain("Suggestions are disabled");
    expect(type?.fields[0]?.extensions).toEqual([]);
  });

  it("reports extensions placed on the list itself", () => {
    const { problems } = definition(
      "type: list\n    of: link\n    extensions: [png]",
    );
    expect(problems[0]?.problem).toContain("Only link fields");
  });
});
