import { describe, expect, it } from "vitest";
import { valueProblems } from "../src/core/conformance";
import type { FieldDef } from "../src/core/schema";
import { normalizeKeeping } from "../src/core/values";

const field = (extra: Partial<FieldDef>): FieldDef => ({
  name: "f",
  type: "text",
  label: "F",
  required: false,
  ...extra,
});
const kind = field({
  name: "kind",
  type: "select",
  options: [
    { value: "mobile", label: "Mobile" },
    { value: "home", label: "Home" },
  ],
});
const phones = field({
  name: "phone_numbers",
  type: "list",
  of: field({
    name: "item",
    type: "object",
    fields: [kind, field({ name: "number" })],
  }),
});

describe("valueProblems", () => {
  it("reports a required field with no value, and says when it has a default", () => {
    const fields = [
      field({ name: "first_name", required: true }),
      field({ name: "status", required: true, default: "new" }),
      field({ name: "nickname" }),
    ];
    expect(valueProblems(fields, { status: "" })).toEqual([
      {
        kind: "required",
        field: "first_name",
        at: "first_name",
        problem: "This field is required, and the note has no value for it.",
        fix: "Give it a value.",
      },
      expect.objectContaining({
        kind: "required",
        field: "status",
        fix: "Give it a value, or fill in its default.",
      }),
    ]);
  });

  it("reports a select value that is no longer an option, with the nearest one", () => {
    expect(valueProblems([kind], { kind: "mobil" })).toEqual([
      {
        kind: "option",
        field: "kind",
        at: "kind",
        problem: '"mobil" is not one of the options.',
        fix: 'Did you mean "mobile"? Pick one of: mobile, home.',
      },
    ]);
    // A label is not the stored value: the panel could not show it.
    expect(valueProblems([kind], { kind: "Home" })[0]?.fix).toBe(
      'Did you mean "home"? Pick one of: mobile, home.',
    );
    expect(valueProblems([kind], { kind: "home" })).toEqual([]);
  });

  it("reports values of the wrong shape", () => {
    const fields = [
      field({ name: "age", type: "number" }),
      field({ name: "birthday", type: "date" }),
      field({ name: "emails", type: "list" }),
    ];
    const problems = valueProblems(fields, {
      age: "old",
      birthday: "Dec 3",
      emails: "ada@example.com",
    });
    expect(problems.map(p => [p.field, p.kind, p.problem])).toEqual([
      ["age", "shape", '"old" is not a number.'],
      ["birthday", "shape", '"Dec 3" is not a date.'],
      ["emails", "shape", '"ada@example.com" is a single value, not a list.'],
    ]);
    expect(problems[1]?.fix).toBe(
      "Set it again in the fields panel, or write it as YYYY-MM-DD.",
    );
  });

  it("checks list items and object keys one by one, under the note's field", () => {
    const problems = valueProblems([phones], {
      phone_numbers: [
        { kind: "mobile", number: "1" },
        { kind: "work", number: "2" },
        { kind: "home", nubmer: "3" },
      ],
    });
    expect(problems.map(p => [p.field, p.at, p.kind])).toEqual([
      ["phone_numbers", "phone_numbers[2].kind", "option"],
      ["phone_numbers", "phone_numbers[3]", "key"],
    ]);
    expect(problems[1]?.fix).toBe(
      'Rename it to "number", or remove it. Its keys are: kind, number.',
    );
  });

  it("leaves out computed links and the tags marker", () => {
    const fields = [
      field({ name: "previous", type: "link", relation: "previous" }),
      field({ name: "tags", type: "tags", required: true }),
    ];
    expect(valueProblems(fields, { previous: 4 })).toEqual([]);
  });
});

describe("normalizeKeeping", () => {
  it("tidies what fits, as normalizeValue does", () => {
    expect(normalizeKeeping(kind, "Mobile")).toBe("mobile");
    expect(normalizeKeeping(field({ type: "number" }), "4")).toBe(4);
  });

  it("keeps the parts that do not fit as they are", () => {
    expect(normalizeKeeping(kind, "work")).toBe("work");
    expect(
      normalizeKeeping(phones, [
        { kind: "Home", number: "1" },
        { kind: "work", nubmer: "2" },
      ]),
    ).toEqual([
      { kind: "home", number: "1" },
      { kind: "work", nubmer: "2" },
    ]);
  });
});
