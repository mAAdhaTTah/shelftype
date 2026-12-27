import { ValueError } from "../values";
import { shown, type ContainerBehavior } from "./types";

export const object: ContainerBehavior = {
  expected: "a set of keys",
  noun: "an object",
  split(field, value, at) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return undefined;
    }
    const known = field.fields ?? [];
    return {
      parts: Object.entries(value as Record<string, unknown>).map(
        ([key, v]) => {
          const sub = known.find(f => f.name === key);
          return {
            key,
            ...(sub ? { field: { ...sub, name: `${field.name}.${key}` } } : {}),
            value: v,
            at: `${at}.${key}`,
          };
        },
      ),
      keys: known.map(f => f.name),
    };
  },
  join(parts) {
    const out: Record<string, unknown> = {};
    for (const [key, v] of parts) if (v !== undefined) out[key] = v;
    return out;
  },
  wrongShape: (field, value, fields) => ({
    kind: "shape",
    problem: `${shown(value)} is not a set of keys.`,
    fix: `Write it as ${fields.hint(field)}.`,
  }),
  hint: (field, fields) =>
    `{${(field.fields ?? [])
      .map(f => `"${f.name}":"${fields.hint(f)}"`)
      .join(",")}}`,
  example: (field, fields) =>
    `{${(field.fields ?? [])
      .map(
        f =>
          `"${f.name}":${JSON.stringify(fields.example(f).replace(/^["']|["']$/g, ""))}`,
      )
      .join(",")}}`,
  fromCli(field, raw, fields) {
    try {
      return JSON.parse(raw.trim()) as unknown;
    } catch {
      throw new ValueError(
        `${field.name}: expected a JSON object, such as ${fields.hint(field)}`,
      );
    }
  },
};
