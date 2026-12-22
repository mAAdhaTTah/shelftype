import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { combineTypes, typeRemoval } from "../src/core/compose";
import { inputFields, parseTypeDefinition } from "../src/core/schema";
import { buildFrontmatter, inTypeOrder, ValueError } from "../src/core/values";

const make = (name: string, yaml: string) =>
  parseTypeDefinition(`---\n${yaml}\n---`, name, parse, {
    template: `Body of ${name}.`,
  }).type!;

const essay = make(
  "essay",
  `folder: objects/essays
filename: "{{title}}"
tags: [draft]
fields:
  - name: title
    required: true
  - { name: url, label: Essay URL }
  - name: tags
    type: tags
  - name: words
    type: number
form: [title]
actions:
  - { id: publish, do: add-tag, tag: published }`,
);
const web = make(
  "web",
  `tags: [inbox]
fields:
  - { name: url, label: Web URL }
  - name: slug
    required: true
  - name: share
    type: boolean
    default: true
actions:
  - { id: publish, do: add-tag, tag: live }
  - { id: unpublish, do: remove-tag, tag: live }`,
);
const effort = make(
  "effort",
  `folder: objects/efforts
filename: "{{title}}"
fields:
  - name: title
  - name: intensity
    type: select
    options: [ongoing, complete]
form: [intensity, title]`,
);
const daily = make(
  "daily",
  `periodic: daily
folder: objects/daily
fields:
  - name: previous
    type: link
    relation: previous`,
);

describe("Creating a note as several types", () => {
  it("keeps the primary type's name, path and body", () => {
    const combined = combineTypes(essay, [web, effort]);
    expect(combined.name).toBe("essay");
    expect(combined.folder).toBe("objects/essays");
    expect(combined.filename).toBe("{{title}}");
    expect(combined.template).toBe("Body of essay.");
  });

  it("merges fields in type order, the primary winning a clash", () => {
    const combined = combineTypes(essay, [web, effort]);
    expect(inputFields(combined).map(f => f.name)).toEqual([
      "title",
      "url",
      "words",
      "slug",
      "share",
      "intensity",
    ]);
    expect(combined.fields.find(f => f.name === "url")?.label).toBe(
      "Essay URL",
    );
  });

  it("asks for each type's form fields, primary first, once each", () => {
    expect(combineTypes(essay, [web, effort]).form).toEqual([
      "title",
      "url",
      "slug",
      "share",
      "intensity",
    ]);
  });

  it("requires the added types' required fields", () => {
    const combined = combineTypes(essay, [web]);
    expect(
      inputFields(combined)
        .filter(f => f.required)
        .map(f => f.name),
    ).toEqual(["title", "slug"]);
  });

  it("writes every type's tags, the primary's tag ahead of the others'", () => {
    const combined = combineTypes(essay, [web, effort]);
    const frontmatter = buildFrontmatter(combined, {
      title: "Hello",
      slug: "hello",
      intensity: "ongoing",
    });
    expect(frontmatter.tags).toEqual([
      "draft",
      "essay",
      "inbox",
      "web",
      "effort",
    ]);
  });

  it("keeps tags where the primary type's tags field puts them", () => {
    const combined = combineTypes(essay, [web]);
    const frontmatter = buildFrontmatter(combined, {
      title: "Hello",
      url: "https://example.com",
      words: 3,
      slug: "hello",
    });
    expect(Object.keys(frontmatter)).toEqual([
      "title",
      "url",
      "tags",
      "words",
      "slug",
    ]);
    expect(
      Object.keys(
        inTypeOrder(combined, { slug: "hello", tags: [], title: "Hello" }),
      ),
    ).toEqual(["title", "tags", "slug"]);
  });

  it("merges actions, the primary's winning a clash", () => {
    expect(combineTypes(essay, [web]).actions.map(a => [a.id, a.tag])).toEqual([
      ["publish", "published"],
      ["unpublish", "live"],
    ]);
  });

  it("returns the primary type alone when nothing is added", () => {
    expect(combineTypes(essay, [])).toBe(essay);
  });

  it("refuses a periodic type as an added type", () => {
    expect(() => combineTypes(essay, [daily])).toThrow(ValueError);
    expect(() => combineTypes(essay, [daily])).toThrow(/daily type/);
  });

  it("allows a periodic primary type", () => {
    expect(combineTypes(daily, [web]).periodic).toBe("daily");
  });

  it("refuses the primary type or a repeated type", () => {
    expect(() => combineTypes(essay, [essay])).toThrow(/already being created/);
    expect(() => combineTypes(essay, [web, web])).toThrow(/listed twice/);
  });
});

describe("Removing a type", () => {
  const frontmatter = {
    tags: ["draft", "essay", "inbox", "web"],
    title: "Hello",
    url: "https://example.com",
    slug: "hello",
    share: false,
  };

  it("drops only the type's own tag", () => {
    expect(typeRemoval([essay, web], web, frontmatter).tags).toEqual([
      "draft",
      "essay",
      "inbox",
    ]);
  });

  it("lists the fields with values that only the removed type defines", () => {
    expect(typeRemoval([essay, web], web, frontmatter).fields).toEqual([
      "slug",
      "share",
    ]);
    expect(typeRemoval([essay, web], essay, frontmatter).fields).toEqual([
      "title",
    ]);
  });

  it("leaves out fields with no value", () => {
    expect(
      typeRemoval([essay, web], web, { ...frontmatter, slug: "" }).fields,
    ).toEqual(["share"]);
  });

  it("reads tags written as a string", () => {
    expect(typeRemoval([web], web, { tags: "#inbox web" }).tags).toEqual([
      "inbox",
    ]);
  });
});
