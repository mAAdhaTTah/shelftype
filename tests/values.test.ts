import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { parseTypeDefinition, type FieldDef } from "../src/core/schema";
import {
  buildFrontmatter,
  inTypeOrder,
  ValueError,
  withTags,
} from "../src/core/values";
import { parseValue, valueHint } from "../src/core/fields";

const field = (extra: Partial<FieldDef>): FieldDef => ({
  name: "f",
  type: "text",
  label: "F",
  required: false,
  ...extra,
});
const text = field({ name: "item" });
const venue = field({
  type: "select",
  options: [
    { value: "google-meet", label: "Google Meet" },
    { value: "zoom", label: "Zoom" },
  ],
});
const phones = field({
  type: "list",
  of: field({
    name: "item",
    type: "object",
    fields: [
      field({ name: "type", type: "select", options: venue.options }),
      field({ name: "number" }),
    ],
  }),
});

describe("parseValue", () => {
  it("handles scalars", () => {
    expect(parseValue(field({}), " as given ")).toBe(" as given ");
    expect(parseValue(field({ type: "number" }), "4.5")).toBe(4.5);
    expect(parseValue(field({ type: "boolean" }), "true")).toBe(true);
    expect(parseValue(field({ type: "date" }), "2026-12-03")).toBe(
      "2026-12-03",
    );
    expect(parseValue(venue, "zoom")).toBe("zoom");
    expect(parseValue(venue, "Google Meet")).toBe("google-meet");
    expect(parseValue(field({ type: "link" }), "Ada Lovelace")).toBe(
      "[[Ada Lovelace]]",
    );
    expect(parseValue(field({ type: "link" }), "[[Ada Lovelace]]")).toBe(
      "[[Ada Lovelace]]",
    );
  });

  it("rejects bad scalars with the field name", () => {
    expect(() => parseValue(field({ type: "date" }), "Dec 3")).toThrow(
      ValueError,
    );
    expect(() => parseValue(venue, "skype")).toThrow(
      /f: expected one of google-meet, zoom/,
    );
    expect(() => parseValue(field({ type: "number" }), "x")).toThrow(/number/);
  });

  it("reads lists as JSON or comma-separated", () => {
    const emails = field({ type: "list", of: text });
    expect(parseValue(emails, "a@b.c, d@e.f")).toEqual(["a@b.c", "d@e.f"]);
    expect(parseValue(emails, '["a, b","c"]')).toEqual(["a, b", "c"]);
    const people = field({ type: "list", of: field({ type: "link" }) });
    expect(parseValue(people, "Ada Lovelace,[[Sam Smith]]")).toEqual([
      "[[Ada Lovelace]]",
      "[[Sam Smith]]",
    ]);
    expect(parseValue(people, "[[Ada Lovelace]]")).toEqual([
      "[[Ada Lovelace]]",
    ]);
  });

  it("reads lists of objects as JSON only", () => {
    expect(parseValue(phones, '[{"type":"zoom","number":"555"}]')).toEqual([
      { type: "zoom", number: "555" },
    ]);
    expect(() => parseValue(phones, "555")).toThrow(/JSON array of objects/);
    expect(() => parseValue(phones, '[{"nope":1}]')).toThrow(
      /"nope" is not one of its keys/,
    );
  });
});

describe("valueHint", () => {
  it("describes each shape", () => {
    expect(valueHint(venue)).toBe("google-meet|zoom");
    expect(valueHint(field({ type: "list", of: text }))).toBe(
      "text,... or JSON array",
    );
    expect(valueHint(phones)).toBe(
      '[{"type":"google-meet|zoom","number":"text"},...]',
    );
  });
});

describe("buildFrontmatter", () => {
  const make = (yaml: string) =>
    parseTypeDefinition(`---\n${yaml}\n---`, "interaction", parse).type!;

  it("puts tags first by default and skips empty values", () => {
    const type = make(
      "filename: x\ntags: [inbox]\nfields:\n  - name: a\n  - name: b\n  - { name: c, type: list }",
    );
    expect(Object.entries(buildFrontmatter(type, { b: "B", c: [] }))).toEqual([
      ["tags", ["inbox", "interaction"]],
      ["b", "B"],
    ]);
  });

  it("puts tags where the tags field sits", () => {
    const type = make(
      "filename: x\nfields:\n  - name: a\n  - { name: tags, type: tags }\n  - name: b",
    );
    expect(Object.keys(buildFrontmatter(type, { a: 1, b: 2 }))).toEqual([
      "a",
      "tags",
      "b",
    ]);
  });
});

describe("withTags", () => {
  it("adds missing tags to a list, a string or nothing, without #", () => {
    expect(withTags(["#inbox", "person"], ["inbox", "web"])).toEqual([
      "inbox",
      "person",
      "web",
    ]);
    expect(withTags("a, #b", ["c"])).toEqual(["a", "b", "c"]);
    expect(withTags(undefined, ["interaction"])).toEqual(["interaction"]);
  });
});

describe("inTypeOrder", () => {
  const type = parseTypeDefinition(
    `---\nfields: [date, title, { name: tags, type: tags }, venue]\n---`,
    "interaction",
    parse,
  ).type!;

  it("lays out a note's keys in field order when all are the type's", () => {
    const out = inTypeOrder(type, {
      venue: "zoom",
      tags: ["interaction"],
      title: "T",
      date: "2026-12-21",
    });
    expect(Object.keys(out)).toEqual(["date", "title", "tags", "venue"]);
  });

  it("keeps the order of a note with keys of its own", () => {
    const note = { first_name: "Ada", tags: ["person"], title: "T" };
    expect(Object.keys(inTypeOrder(type, note))).toEqual([
      "first_name",
      "tags",
      "title",
    ]);
  });
});
