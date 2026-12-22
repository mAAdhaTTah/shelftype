import { describe, expect, it } from "vitest";
import {
  listJson,
  listText,
  objectJson,
  objectText,
  valueText,
  type ObjectView,
} from "../src/core/view";

const ada: ObjectView = {
  path: "objects/people/Ada Lovelace.md",
  types: ["person", "web"],
  fields: [
    { name: "first_name", label: "First name", value: "Ada" },
    { name: "emails", label: "Emails", value: ["ada@example.com", "a@b.c"] },
    { name: "company", label: "Company", value: undefined },
  ],
  actions: [
    { id: "remove-from-inbox", label: "Remove from inbox", applies: false },
  ],
  problems: [],
};

describe("valueText", () => {
  it("writes each kind of value on one line", () => {
    expect(valueText("Ada")).toBe("Ada");
    expect(valueText(3)).toBe("3");
    expect(valueText(false)).toBe("false");
    expect(valueText(undefined)).toBe("");
    expect(valueText([])).toBe("");
    expect(valueText(["[[Ada]]", "[[Bob]]"])).toBe("[[Ada]], [[Bob]]");
    expect(valueText([{ type: "mobile", number: "1" }])).toBe(
      '[{"type":"mobile","number":"1"}]',
    );
    expect(valueText("two\nlines\tand a tab")).toBe("two lines and a tab");
  });
});

describe("objectText", () => {
  it("shows the types, every field and the actions", () => {
    expect(objectText(ada)).toBe(
      [
        "objects/people/Ada Lovelace.md",
        "Types: person, web",
        "",
        "Fields:",
        "  first_name\tAda",
        "  emails\tada@example.com, a@b.c",
        "  company\t(empty)",
        "",
        "Actions (run with shelftype:action id=<id>):",
        "  remove-from-inbox\tRemove from inbox\t(would change nothing)",
      ].join("\n"),
    );
  });

  it("lists problems with links after the actions", () => {
    const text = objectText({
      ...ada,
      problems: [{ field: "company", problem: "Bad.", fix: "Fix it." }],
    });
    expect(text.split("\n").slice(-3)).toEqual([
      "",
      "Problems with links:",
      "  company\tBad. Fix it.",
    ]);
  });

  it("says how to type a note that has no type", () => {
    const text = objectText({
      path: "Loose.md",
      types: [],
      fields: [],
      actions: [],
      problems: [],
    });
    expect(text).toMatch(/^Loose\.md\nTypes: \(none\)\nThe note's tags/);
    expect(text).toContain("shelftype:apply:<type>");
  });
});

describe("objectJson", () => {
  it("keys fields by name, with null for no value", () => {
    expect(objectJson(ada)).toEqual({
      path: "objects/people/Ada Lovelace.md",
      types: ["person", "web"],
      fields: {
        first_name: "Ada",
        emails: ["ada@example.com", "a@b.c"],
        company: null,
      },
      actions: [
        { id: "remove-from-inbox", label: "Remove from inbox", applies: false },
      ],
      problems: [],
    });
  });
});

describe("listText and listJson", () => {
  const rows = [
    { path: "a.md", values: { title: "A", tags: ["x"] } },
    { path: "b.md", values: { participants: ["[[Ada]]"] } },
  ];

  it("writes a header row and one tab-separated row per note", () => {
    expect(listText(rows, ["title", "participants"])).toBe(
      "path\ttitle\tparticipants\na.md\tA\t\nb.md\t\t[[Ada]]",
    );
    expect(listText([], [])).toBe("path");
  });

  it("gives each note the listed fields, null when missing", () => {
    expect(listJson(rows, ["title"])).toEqual([
      { path: "a.md", values: { title: "A" } },
      { path: "b.md", values: { title: null } },
    ]);
  });
});
