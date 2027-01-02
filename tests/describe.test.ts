import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  applyObjectDescription,
  applyObjectFlags,
  describeTypeJson,
  describeTypeText,
  exampleCommand,
  newObjectDescription,
  newObjectFlags,
  setObjectDescription,
  setObjectFlags,
} from "../src/core/describe";
import { parseTypeDefinition } from "../src/core/schema";

const make = (name: string, yaml: string) =>
  parseTypeDefinition(`---\n${yaml}\n---`, name, parse).type!;

const interaction = make(
  "interaction",
  `folder: objects/interactions
filename: "{{date}} {{title}}"
tags: [inbox]
fields:
  - { name: date, type: date, required: true, default: "{{date}}" }
  - { name: title, required: true, description: What it was about. }
  - { name: venue, type: select, options: [zoom, call] }
  - { name: private, type: boolean }
  - { name: participants, type: list, of: { type: link, to: person } }
  - { name: content }
form: [title, participants]
actions:
  - { id: archive, do: remove-tag, tag: inbox }`,
);
const daily = make(
  "daily",
  `periodic: daily
folder: objects/daily
fields:
  - { name: date, type: date, default: "{{date}}" }
  - { name: previous, type: link, to: daily, relation: previous }`,
);

describe("newObjectFlags", () => {
  it("turns input fields into values.<name> flags after the options", () => {
    const flags = newObjectFlags(interaction);
    expect(Object.keys(flags)).toEqual([
      "content",
      "open",
      "with",
      "values.date",
      "values.title",
      "values.venue",
      "values.private",
      "values.participants",
      "values.content",
    ]);
    expect(flags["values.title"]).toEqual({
      value: "<text>",
      description: "Title (text). What it was about.",
      required: true,
    });
    // Required but defaulted: the CLI must not insist on it.
    expect(flags["values.date"]?.required).toBeUndefined();
    expect(flags["values.venue"]?.value).toBe("<zoom|call>");
    // A boolean is a bare flag.
    expect(flags["values.private"]?.value).toBeUndefined();
    expect(flags["values.participants"]).toEqual({
      value: "<person name,... or JSON array>",
      description: "Participants (list of links to person)",
    });
    // A field named like an option keeps its own flag.
    expect(flags.content?.description).toMatch(/after the type's body/);
    expect(flags["values.content"]?.description).toBe("Content (text)");
  });

  it("gives a periodic type a date option and hides computed fields", () => {
    const flags = newObjectFlags(daily);
    expect(Object.keys(flags)).toEqual(["date", "content", "open", "with"]);
    expect(flags.date?.description).toMatch(/default: today/);
  });
});

describe("applyObjectFlags", () => {
  it("takes a path, the apply options and every input field", () => {
    const flags = applyObjectFlags(interaction);
    expect(Object.keys(flags)).toEqual([
      "path",
      "frontmatter",
      "body",
      "location",
      "templater",
      "open",
      "values.date",
      "values.title",
      "values.venue",
      "values.private",
      "values.participants",
      "values.content",
    ]);
    expect(flags.path?.required).toBe(true);
    // Values merge into a note that may have them, so none is required.
    expect(flags["values.title"]?.required).toBeUndefined();
    expect(flags.location?.value).toBe("<move|rename|keep>");
  });

  it("keeps every option when fields share their names", () => {
    const place = make(
      "place",
      'filename: "{{location}}"\nfields: [location, path]',
    );
    const flags = applyObjectFlags(place);
    expect(flags.location?.value).toBe("<move|rename|keep>");
    expect(flags["values.location"]?.description).toBe("Location (text)");
    expect(flags.path?.required).toBe(true);
    expect(flags["values.path"]?.description).toBe("Path (text)");
  });

  it("only keeps a mixin in place", () => {
    const web = make("web", "fields: [slug]");
    expect(applyObjectFlags(web).location?.value).toBe("<keep>");
    expect(applyObjectDescription(web)).toMatch(/^Give an existing note/);
  });
});

describe("setObjectFlags", () => {
  it("takes a path and every input field, none of them required", () => {
    const flags = setObjectFlags(interaction);
    expect(Object.keys(flags)).toEqual([
      "path",
      "location",
      "open",
      "values.date",
      "values.title",
      "values.venue",
      "values.private",
      "values.participants",
      "values.content",
    ]);
    expect(flags.path?.required).toBe(true);
    expect(flags["values.title"]?.required).toBeUndefined();
    expect(setObjectDescription(interaction)).toMatch(
      /^Set fields of an existing interaction note and change nothing else/,
    );
  });

  it("leaves out fields Shelftype computes", () => {
    expect(Object.keys(setObjectFlags(daily))).toEqual([
      "path",
      "location",
      "open",
      "values.date",
    ]);
  });
});

describe("descriptions", () => {
  it("says where a new note lands", () => {
    expect(newObjectDescription(interaction)).toBe(
      "Create a new interaction note at objects/interactions/{{date}} {{title}}.md, with no form. Prints the new path",
    );
    expect(newObjectDescription(daily)).toBe(
      "Create a new daily note named by its date, with no form. Prints the new path, or the path of the note already there for that date, which is left as it was",
    );
  });

  it("builds a runnable example from the form fields", () => {
    expect(exampleCommand(interaction)).toBe(
      'obsidian shelftype:new:interaction values.date=2026-01-31 values.title="text" values.participants="First note,Second note"',
    );
    expect(exampleCommand(daily)).toBe(
      "obsidian shelftype:new:daily date=2026-01-31",
    );
  });

  it("shows how to add a mixin with a form to a creatable primary", () => {
    const web = make("web", "fields: [slug]\nform: [slug]");
    const example =
      'obsidian shelftype:new:<primary> with=web values.slug="text"';
    const text = describeTypeText(web, "");
    expect(text).toContain(example);
    expect(text).not.toContain("shelftype:new:web");
    expect(text).not.toContain("Filename: .md");
    expect(describeTypeJson(web, "")).toMatchObject({
      create: { command: "shelftype:new:<primary>", example },
      apply: { command: "shelftype:apply:web" },
      set: { command: "shelftype:set:web" },
    });
  });

  it.each([interaction, daily])("keeps standalone creation for $name", type => {
    const example = exampleCommand(type);
    expect(describeTypeText(type, type.folder)).toContain(
      `Create one:\n  ${example}`,
    );
    expect(describeTypeJson(type, type.folder)).toMatchObject({
      create: { command: `shelftype:new:${type.name}`, example },
    });
  });

  it("describes a type as JSON an agent can act on", () => {
    expect(describeTypeJson(interaction, "objects/interactions")).toMatchObject(
      {
        name: "interaction",
        tag: "interaction",
        tags: ["inbox", "interaction"],
        folder: "objects/interactions",
        filename: "{{date}} {{title}}",
        rename: "ask",
        form: ["title", "participants"],
        actions: [{ id: "archive", label: "Archive", do: "remove-tag" }],
        create: { command: "shelftype:new:interaction" },
        apply: { command: "shelftype:apply:interaction" },
        set: { command: "shelftype:set:interaction" },
      },
    );
    const json = describeTypeJson(daily, "objects/daily") as {
      fields: Record<string, unknown>[];
    };
    expect(json.fields[1]).toMatchObject({
      name: "previous",
      computed: "previous",
    });
    expect(json.fields[1]).not.toHaveProperty("value");
  });

  it("serializes every interaction field from the bundled definition in order", () => {
    const source = readFileSync(
      new URL("../vault/_meta/types/interaction/type.md", import.meta.url),
      "utf8",
    );
    const { type } = parseTypeDefinition(source, "interaction", parse);
    const json = describeTypeJson(type!, "objects/interactions") as {
      fields: { name: string; type: string }[];
    };
    expect(json.fields.map(field => `${field.name}:${field.type}`)).toEqual([
      "event-id:text",
      "date:date",
      "title:text",
      "venue:select",
      "summary:textarea",
      "participants:list",
    ]);
    expect(json.fields[3]).toMatchObject({
      options: ["google-meet", "zoom", "in-person", "call"],
    });
    expect(json.fields[5]).toMatchObject({
      of: { type: "link", to: "person" },
    });
  });

  it("describes a type as text", () => {
    const text = describeTypeText(interaction, "objects/interactions");
    expect(text).toContain("Identified by tag: #interaction");
    expect(text).toContain("New notes get tags: inbox, interaction");
    expect(text).toContain(
      "title  Title (text). What it was about. [required]",
    );
    expect(text).toContain("archive  Archive");
    expect(text).toContain(
      "obsidian shelftype:set:interaction path=<note> plus values.<name> flags",
    );
  });
});
