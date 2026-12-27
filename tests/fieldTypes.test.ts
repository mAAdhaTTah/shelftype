import { describe, expect, it } from "vitest";
import {
  exampleValue,
  normalizeValue,
  parseValue,
  partsOf,
} from "../src/core/fields";
import { FIELD_TYPE_BEHAVIORS } from "../src/core/fieldTypes";
import { FIELD_TYPES, type FieldDef } from "../src/core/schema";
import { ValueError } from "../src/core/values";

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
const phone = field({
  name: "item",
  type: "object",
  fields: [kind, field({ name: "number" })],
});
const phones = field({ name: "phones", type: "list", of: phone });

describe("FIELD_TYPE_BEHAVIORS", () => {
  it("has a behavior for every field type", () => {
    expect(Object.keys(FIELD_TYPE_BEHAVIORS).sort()).toEqual(
      [...FIELD_TYPES].sort(),
    );
  });

  it("parses the example each field type shows, once the shell's quotes are off", () => {
    const samples = [
      field({ type: "text" }),
      field({ type: "textarea" }),
      field({ type: "number" }),
      field({ type: "boolean" }),
      field({ type: "date" }),
      field({ type: "datetime" }),
      kind,
      field({ type: "link" }),
      field({ type: "list", of: field({ name: "item" }) }),
      field({ type: "list", of: field({ name: "item", type: "link" }) }),
      phones,
      phone,
    ];
    for (const sample of samples) {
      const unquoted = exampleValue(sample).replace(/^(["'])(.*)\1$/s, "$2");
      expect(
        () => parseValue(sample, unquoted),
        `${sample.type} example ${exampleValue(sample)}`,
      ).not.toThrow();
    }
  });
});

describe("partsOf", () => {
  it("gives a list's items, named for the list, with their place", () => {
    expect(partsOf(phones, [{ kind: "home" }], "phones")?.parts).toEqual([
      {
        key: 0,
        field: { ...phone, name: "phones" },
        value: { kind: "home" },
        at: "phones[1]",
      },
    ]);
  });

  it("gives an object's keys in its own order, unknown ones without a field", () => {
    const split = partsOf(phone, { nubmer: "1", kind: "home" }, "x");
    expect(split?.parts?.map(p => [p.key, p.field?.name, p.at])).toEqual([
      ["nubmer", undefined, "x.nubmer"],
      ["kind", "item.kind", "x.kind"],
    ]);
    expect(split && "keys" in split && split.keys).toEqual(["kind", "number"]);
  });

  it("has no parts for a value of the wrong shape, and is undefined for a leaf", () => {
    expect(partsOf(phones, "555-0100")).toEqual({
      behavior: FIELD_TYPE_BEHAVIORS.list,
    });
    expect(partsOf(kind, "home")).toBeUndefined();
  });
});

describe("normalizeValue", () => {
  it("names the first unknown key of an object, in its own order", () => {
    expect(() =>
      normalizeValue(phone, { kind: "home", ext: "1", nubmer: "2" }),
    ).toThrow(
      new ValueError(
        'item: "ext" is not one of its keys. Remove it, or use one of: kind, number',
      ),
    );
  });
});
