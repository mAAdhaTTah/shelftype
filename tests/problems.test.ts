import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  checkReport,
  formatProblem,
  newProblems,
  problemNoticeText,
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

describe("new problems", () => {
  const a = "_meta/types/a/type.md";
  const b = "_meta/types/b/type.md";
  const choice = {
    at: "fields › format › type",
    line: 9,
    problem: '"choice" is not a field type, so the field is left out.',
    fix: "Use one of: text.",
  };
  const titel = {
    at: "filename",
    line: 3,
    problem: "The filename uses {{titel}}.",
    fix: "Did you mean {{title}}?",
  };

  it("leaves out the problems that were already there", () => {
    expect(
      newProblems(new Map([[a, [choice]]]), new Map([[a, [titel, choice]]])),
    ).toEqual([[a, titel]]);
  });

  it("keeps a problem the same one when its line moves", () => {
    expect(
      newProblems(
        new Map([[a, [choice]]]),
        new Map([[a, [{ ...choice, line: 14 }]]]),
      ),
    ).toEqual([]);
  });

  it("tells the same problem in another file apart", () => {
    expect(
      newProblems(new Map([[a, [choice]]]), new Map([[b, [choice]]])),
    ).toEqual([[b, choice]]);
  });

  it("counts a second copy of a problem as new", () => {
    expect(
      newProblems(new Map([[a, [choice]]]), new Map([[a, [choice, choice]]])),
    ).toEqual([[a, choice]]);
  });

  it("finds nothing new when problems are only fixed", () => {
    expect(
      newProblems(new Map([[a, [titel, choice]]]), new Map([[a, [choice]]])),
    ).toEqual([]);
  });

  it("keeps the order of the problems after the change", () => {
    expect(
      newProblems(
        new Map(),
        new Map([
          [b, [choice]],
          [a, [titel]],
        ]),
      ),
    ).toEqual([
      [b, choice],
      [a, titel],
    ]);
  });
});

describe("problem notice", () => {
  const path = "_meta/types/book/type.md";
  const choice = {
    at: "fields › format › type",
    line: 9,
    problem: '"choice" is not a field type, so the field is left out.',
    fix: "Use one of: text.",
  };

  it("names the file and line, and the problem", () => {
    expect(problemNoticeText([[path, choice]])).toBe(
      [
        "Shelftype: a problem in _meta/types/book/type.md:9",
        '"choice" is not a field type, so the field is left out.',
        'Click to see the fix, or run "Show problems in type definitions".',
      ].join("\n"),
    );
  });

  it("counts the other new problems", () => {
    const text = problemNoticeText([
      [path, choice],
      [path, choice],
      [path, choice],
    ]);
    expect(text).toContain(
      "is left out. 2 more new problems.\nClick to see every problem,",
    );
    expect(
      problemNoticeText([
        [path, choice],
        [path, choice],
      ]),
    ).toContain(" 1 more new problem.\n");
  });

  it("names a folder when the problem has no line", () => {
    const folder = {
      at: "",
      problem: "This folder has no type.md, so it does not define a type.",
      fix: "Add one.",
    };
    expect(problemNoticeText([["_meta/types/gizmo", folder]])).toMatch(
      /^Shelftype: a problem in _meta\/types\/gizmo\n/,
    );
  });

  it("says nothing when nothing is new", () => {
    expect(problemNoticeText([])).toBe("");
  });
});
