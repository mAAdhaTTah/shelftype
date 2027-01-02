import { describe, it, expect } from "vitest";
import { parse } from "yaml";
import { valueProblems } from "../src/core/conformance";
import { describeTypeJson, describeTypeText } from "../src/core/describe";
import { exampleValue, normalizeValue, parseValue } from "../src/core/fields";
import { parseTypeDefinition } from "../src/core/schema";

function definition(options: string, type = "number") {
  return parseTypeDefinition(
    `---
filename: "{{rank}}"
fields:
  - { name: rank, type: ${type}, ${options} }
---`,
    "person",
    parse,
  );
}

describe("Number fields", () => {
  const rank = definition("min: 1, max: 5, step: 1").type!.fields[0]!;
  it("accepts either endpoint and rejects out-of-range or off-step writes", () => {
    expect(parseValue(rank, "1")).toBe(1);
    expect(normalizeValue(rank, 5)).toBe(5);
    expect(parseValue(rank, "")).toBeUndefined();
    for (const n of [0, 3.5, 6]) {
      expect(() => parseValue(rank, String(n))).toThrow(/rank: expected/);
      expect(() => normalizeValue(rank, n)).toThrow(/rank: expected/);
      const [problem] = valueProblems([rank], { rank: n });
      expect(problem?.field).toBe("rank");
      expect(problem?.problem).toMatch(/at least|steps of|at most/);
    }
  });
  it("aligns decimals to min or zero without rounding off-step values", () => {
    const decimal = { ...rank, min: -0.1, step: 0.2 };
    expect(parseValue(decimal, "0.3")).toBe(0.3);
    expect(() => normalizeValue(decimal, 0.30001)).toThrow(
      /steps of 0.2 from -0.1/,
    );
    const tiny = { ...rank, min: undefined, step: 2e-8 };
    expect(parseValue(tiny, "-6e-8")).toBe(-6e-8);
    expect(() => parseValue(tiny, "1e-8")).toThrow(/from 0/);
  });
  it("describes constraints and gives a valid CLI example", () => {
    const { type, problems } = definition("max: -0.25, step: 0.1");
    expect(problems).toEqual([]);
    expect(describeTypeJson(type!, "")).toMatchObject({
      fields: [{ max: -0.25, step: 0.1 }],
    });
    expect(describeTypeText(type!, "")).toContain("max -0.25, step 0.1 from 0");
    const field = type!.fields[0]!;
    expect(parseValue(field, exampleValue(field))).toBe(-0.3);
  });
  it.each([
    "step: 0",
    "step: -1",
    "step: .inf",
    "min: '1'",
    "max: null",
    "min: 5, max: 1",
  ])("reports and ignores %s", options => {
    const { type, problems } = definition(options);
    expect(problems).toHaveLength(1);
    expect(problems[0]!.at).toContain("rank");
    expect(parseValue(type!.fields[0]!, "0.5")).toBe(0.5);
  });
  it("warns when constraints appear on other types", () => {
    expect(definition("min: 0", "text").problems[0]?.problem).toContain(
      "Only number",
    );
  });
});
