import { describe, expect, it } from "vitest";
import {
  linkProblems,
  linkProblemText,
  relationProblems,
  type LinkLookup,
} from "../src/core/links";
import type { FieldDef } from "../src/core/schema";

const field = (extra: Partial<FieldDef>): FieldDef => ({
  name: "f",
  type: "text",
  label: "F",
  required: false,
  ...extra,
});

const notes: Record<string, string[]> = {
  "Ada Lovelace": ["person"],
  "Grace Hopper": ["person", "inbox"],
  "Analytical Engines": ["company"],
};
const lookup: LinkLookup = {
  resolve: target => (target in notes ? { tags: notes[target]! } : undefined),
  type: name =>
    name === "person"
      ? { label: "Person", tag: "person" }
      : name === "interaction"
        ? { label: "Interaction", tag: "interaction" }
        : undefined,
};

const manager = field({ name: "manager", type: "link", to: "person" });
const participants = field({
  name: "participants",
  type: "list",
  of: field({ name: "item", type: "link", to: "person" }),
});

describe("linkProblems", () => {
  it("accepts a link to an existing note of the type", () => {
    expect(linkProblems(manager, "[[Ada Lovelace]]", lookup)).toEqual([]);
    expect(linkProblems(manager, "[[Grace Hopper|Grace]]", lookup)).toEqual([]);
    expect(linkProblems(manager, "[[Ada Lovelace#Notes]]", lookup)).toEqual([]);
  });

  it("ignores an empty value", () => {
    expect(linkProblems(manager, undefined, lookup)).toEqual([]);
    expect(linkProblems(manager, "", lookup)).toEqual([]);
    expect(linkProblems(participants, [], lookup)).toEqual([]);
  });

  it("reports a link to a note that does not exist", () => {
    expect(linkProblems(manager, "[[Bob]]", lookup)).toEqual([
      {
        kind: "missing",
        field: "manager",
        at: "manager",
        problem: 'No note named "Bob" exists.',
        fix: 'Create a person named "Bob", or pick another person.',
      },
    ]);
  });

  it("reports a link to a note of another type", () => {
    expect(linkProblems(manager, "[[Analytical Engines]]", lookup)).toEqual([
      {
        kind: "type",
        field: "manager",
        at: "manager",
        problem:
          '"Analytical Engines" is not a person: its tags do not include "person".',
        fix: 'Pick a person, or give "Analytical Engines" the person type.',
      },
    ]);
  });

  it("uses an for a type that starts with a vowel", () => {
    const met = field({ name: "met", type: "link", to: "interaction" });
    expect(linkProblems(met, "[[Ada Lovelace]]", lookup)[0]?.problem).toBe(
      '"Ada Lovelace" is not an interaction: its tags do not include "interaction".',
    );
  });

  it("checks each link in a list", () => {
    const problems = linkProblems(
      participants,
      ["[[Ada Lovelace]]", "[[Bob]]", "[[Analytical Engines]]"],
      lookup,
    );
    expect(problems.map(p => [p.kind, p.field, p.at])).toEqual([
      ["missing", "participants", "participants"],
      ["type", "participants", "participants"],
    ]);
  });

  it("checks links in an object by key", () => {
    const contact = field({
      name: "contact",
      type: "object",
      fields: [field({ name: "who", type: "link", to: "person" })],
    });
    const problems = linkProblems(contact, { who: "[[Bob]]" }, lookup);
    expect(problems.map(p => [p.field, p.at])).toEqual([
      ["contact", "contact.who"],
    ]);
  });

  it("only checks existence without a defined type", () => {
    const any = field({ name: "see", type: "link" });
    const unknown = field({ name: "see", type: "link", to: "book" });
    for (const f of [any, unknown]) {
      expect(linkProblems(f, "[[Analytical Engines]]", lookup)).toEqual([]);
      expect(linkProblems(f, "[[Bob]]", lookup)[0]?.fix).toBe(
        'Create a note named "Bob", or pick a note that exists.',
      );
    }
  });

  it("leaves computed links alone", () => {
    const week = field({
      name: "week",
      type: "link",
      to: "weekly",
      relation: "week",
    });
    expect(linkProblems(week, "[[2026-W49]]", lookup)).toEqual([]);
  });
});

describe("relationProblems", () => {
  const fields = [
    field({ name: "previous", type: "link", relation: "previous" }),
    field({ name: "week", type: "link", relation: "week" }),
    field({ name: "title" }),
  ];

  it("accepts links that match what would be computed", () => {
    expect(
      relationProblems(
        fields,
        { previous: "[[2026-12-01]]", week: "[[2026-W49]]" },
        { previous: "[[2026-12-01]]", week: "[[2026-W49]]" },
      ),
    ).toEqual([]);
    expect(relationProblems(fields, {}, {})).toEqual([]);
  });

  it("reports a link that differs, with the value to set", () => {
    const [problem, ...rest] = relationProblems(
      fields,
      { previous: "[[2026-11-30]]", week: "[[2026-W49]]" },
      { previous: "[[2026-12-01]]", week: "[[2026-W49]]" },
    );
    expect(rest).toEqual([]);
    expect(problem).toMatchObject({
      kind: "relation",
      field: "previous",
      expected: "[[2026-12-01]]",
      problem: 'This should link to "2026-12-01", the nearest earlier note.',
    });
  });

  it("reports a link that should be empty", () => {
    const [problem] = relationProblems(
      fields,
      { previous: "[[2026-11-30]]" },
      {},
    );
    expect(problem?.expected).toBeUndefined();
    expect(problem?.problem).toBe(
      'This links to "2026-11-30", but there is no nearest earlier note, so it should be empty.',
    );
  });

  it("reports a computed link that is missing", () => {
    const [problem] = relationProblems(fields, {}, { week: "[[2026-W49]]" });
    expect(problem).toMatchObject({ field: "week", expected: "[[2026-W49]]" });
  });
});

describe("linkProblemText", () => {
  it("puts the place, problem and fix on one line", () => {
    const [problem] = linkProblems(manager, "[[Bob]]", lookup);
    expect(linkProblemText(problem!)).toBe(
      'manager: No note named "Bob" exists. Create a person named "Bob", or pick another person.',
    );
  });
});
