import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  describeTypeJson,
  describeTypeText,
  exampleCommand,
  newObjectDescription,
  newObjectFlags,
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
  it("turns input fields into flags", () => {
    const flags = newObjectFlags(interaction);
    expect(Object.keys(flags)).toEqual([
      "date",
      "title",
      "venue",
      "private",
      "participants",
      "content",
      "open",
    ]);
    expect(flags.title).toEqual({
      value: "<text>",
      description: "Title (text). What it was about.",
      required: true,
    });
    // Required but defaulted: the CLI must not insist on it.
    expect(flags.date?.required).toBeUndefined();
    expect(flags.venue?.value).toBe("<zoom|call>");
    // A boolean is a bare flag.
    expect(flags.private?.value).toBeUndefined();
    expect(flags.participants).toEqual({
      value: "<person name,... or JSON array>",
      description: "Participants (list of links to person)",
    });
    // A field called content gives way to the reserved flag.
    expect(flags.content?.description).toMatch(/after the type's body/);
  });

  it("gives a periodic type a date flag and hides computed fields", () => {
    const flags = newObjectFlags(daily);
    expect(Object.keys(flags)).toEqual(["date", "content", "open"]);
    expect(flags.date?.description).toMatch(/default: today/);
  });
});

describe("descriptions", () => {
  it("says where a new note lands", () => {
    expect(newObjectDescription(interaction)).toBe(
      "Create a new interaction note at objects/interactions/{{date}} {{title}}.md, with no form. Prints the new path",
    );
    expect(newObjectDescription(daily)).toMatch(/named by its date/);
  });

  it("builds a runnable example from the form fields", () => {
    expect(exampleCommand(interaction)).toBe(
      'obsidian shelftype:new:interaction date=2026-01-31 title="text" participants="First note,Second note"',
    );
    expect(exampleCommand(daily)).toBe(
      "obsidian shelftype:new:daily date=2026-01-31",
    );
  });

  it("describes a type as JSON an agent can act on", () => {
    expect(describeTypeJson(interaction, "objects/interactions")).toMatchObject(
      {
        name: "interaction",
        tag: "interaction",
        tags: ["inbox", "interaction"],
        folder: "objects/interactions",
        filename: "{{date}} {{title}}",
        form: ["title", "participants"],
        actions: [{ id: "archive", label: "Archive", do: "remove-tag" }],
        create: { command: "shelftype:new:interaction" },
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
  });
});
