import { isEmpty, ValueError } from "../values";
import { shown, type ContainerBehavior } from "./types";

export const list: ContainerBehavior = {
  expected: "a list",
  noun: "a list",
  split(field, value, at) {
    const item = field.of;
    if (!Array.isArray(value) || !item) return undefined;
    return {
      // Items are named for the list, so a problem names the note's field.
      parts: (value as unknown[]).map((v, i) => ({
        key: i,
        field: { ...item, name: field.name },
        value: v,
        at: `${at}[${i + 1}]`,
      })),
      keys: [],
    };
  },
  join: parts => parts.map(([, v]) => v).filter(v => !isEmpty(v)),
  wrongShape: (_field, value) => ({
    kind: "shape",
    problem: `${shown(value)} is a single value, not a list.`,
    fix: 'Make it a list: one item per line, each starting with "- ". Editing the field in the fields panel does this.',
  }),
  hint(field, fields) {
    const item = field.of;
    if (item?.type === "object") return `[${fields.hint(item)},...]`;
    return `${item ? fields.hint(item) : "text"},... or JSON array`;
  },
  example(field, fields) {
    if (field.of?.type === "object") return `'[${fields.example(field.of)}]'`;
    if (field.of?.type === "link") return '"First note,Second note"';
    return '"one,two"';
  },
  // A JSON array, or comma-separated items when the items are simple.
  fromCli(field, raw, fields) {
    const text = raw.trim();
    if (text.startsWith("[") && !text.startsWith("[[")) {
      try {
        return JSON.parse(text) as unknown;
      } catch (error) {
        throw new ValueError(
          `${field.name}: the value starts with [ but is not a valid JSON array (${(error as Error).message}). Write it as ${fields.hint(field)}`,
        );
      }
    }
    if (field.of?.type === "object") {
      throw new ValueError(
        `${field.name}: expected a JSON array of objects, such as ${fields.hint(field)}`,
      );
    }
    return text === "" ? [] : text.split(",").map(s => s.trim());
  },
};
