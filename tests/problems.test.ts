import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  checkReport,
  formatProblem,
  starterDefinition,
} from "../src/core/problems";
import { parseTypeDefinition } from "../src/core/schema";

describe("starterDefinition", () => {
  it("writes a definition that loads with no problems", () => {
    const text = starterDefinition({
      name: "book",
      folder: "/objects/books/",
      filename: "{{author}} - {{title}} ({{date:YYYY}})",
    });
    const { type, problems } = parseTypeDefinition(text, "book", parse);
    expect(problems).toEqual([]);
    expect(type).toMatchObject({
      name: "book",
      folder: "objects/books",
      filename: "{{author}} - {{title}} ({{date:YYYY}})",
    });
    expect(type?.fields.map(f => [f.name, f.required])).toEqual([
      ["author", true],
      ["title", true],
    ]);
  });

  it("defaults to a title", () => {
    const { type, problems } = parseTypeDefinition(
      starterDefinition({ name: "thing" }),
      "thing",
      parse,
    );
    expect(problems).toEqual([]);
    expect([type?.folder, type?.filename]).toEqual(["", "{{title}}"]);
    expect(type?.fields.map(f => f.name)).toEqual(["title"]);
  });
});

describe("problem reports", () => {
  const problem = {
    at: "fields › venue › type",
    line: 12,
    problem: '"choice" is not a field type, so the field is left out.',
    fix: "Use one of: text.",
  };

  it("gives the file and line, the place, the problem and the fix", () => {
    expect(formatProblem("_meta/types/a/type.md", problem)).toBe(
      [
        "_meta/types/a/type.md:12  (fields › venue › type)",
        '  "choice" is not a field type, so the field is left out.',
        "  Fix: Use one of: text.",
      ].join("\n"),
    );
  });

  it("formats filename and field diagnostics with source locations and corrections", () => {
    const definition = `---
folder: objects/books
filename: "{{author}} - {{titel}}"
fields:
  - name: author
    required: true
  - title
  - name: format
    type: choice
  - name: owner
    type: link
    to: persn
---
`;
    const path = "_meta/types/book/type.md";
    const { problems } = parseTypeDefinition(definition, "book", parse);
    expect(
      problems
        .sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
        .map(problem => formatProblem(path, problem)),
    ).toEqual([
      [
        "_meta/types/book/type.md:3  (filename)",
        "  The filename uses {{titel}}, which is not one of the type's fields, so it would appear in a note's name as written.",
        "  Fix: Did you mean {{title}}? A filename can use the type's fields (author, title, owner) and {{date}}, {{time}} and {{type}}.",
      ].join("\n"),
      [
        "_meta/types/book/type.md:9  (fields › format › type)",
        '  "choice" is not a field type, so the field is left out.',
        "  Fix: Use one of: text, textarea, number, boolean, date, datetime, select, link, list, object, tags.",
      ].join("\n"),
    ]);
  });

  it("says so when there is nothing wrong", () => {
    expect(checkReport(new Map(), ["a", "b"], "_meta/types")).toBe(
      "No problems found in _meta/types/. 2 types are loaded: a, b.",
    );
  });

  it("counts the problems and lists them", () => {
    const report = checkReport(
      new Map([["_meta/types/a/type.md", [problem]]]),
      [],
      "_meta/types",
    );
    expect(report).toMatch(
      /^1 problem found in _meta\/types\/\. No types are loaded\./,
    );
    expect(report).toContain("_meta/types/a/type.md:12");
  });
});
