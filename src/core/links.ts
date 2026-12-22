/**
 * Checking a note's links against the notes they point at: whether the
 * target exists, and whether it has the type the field names in `to`. Also
 * whether a link Shelftype computes from the note's period (`relation`) is
 * still what it would compute. Pure: the vault is reached through a lookup.
 *
 * None of these stop a value being saved from the fields panel or the
 * creation dialog. Obsidian allows links to notes that do not exist yet,
 * and a link to a note of another type may be meant. The CLI refuses a link
 * to a note of the wrong type, as an agent cannot see a warning before it
 * acts.
 */
import type { FieldDef, Problem, Relation } from "./schema";
import { valueToText } from "./template";
import { isEmpty, linkTarget } from "./values";

/** What a link check needs to know about the vault. */
export interface LinkLookup {
  /** The tags of the note a link's target names, or undefined if none. */
  resolve(target: string): { tags: string[] } | undefined;
  /** The type a field's `to` names, when it is defined. */
  type(name: string): { label: string; tag: string } | undefined;
}

export type LinkProblemKind = "missing" | "type" | "relation";

/** A problem with a link in a note, and the field it is in. */
export interface LinkProblem extends Problem {
  kind: LinkProblemKind;
  /** The name of the note's field the link is in. */
  field: string;
}

/** A relation link that differs from what Shelftype would compute. */
export interface RelationProblem extends LinkProblem {
  kind: "relation";
  /** What Shelftype would set the field to, or undefined to clear it. */
  expected?: string;
}

const article = (noun: string) => (/^[aeiou]/i.test(noun) ? "an" : "a");
const withArticle = (noun: string) => `${article(noun)} ${noun}`;

/** The link targets in a link value: one, or none when it is empty. */
const targetsOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value])
    .filter(v => !isEmpty(v))
    .map(v => linkTarget(valueToText(v)).trim())
    .filter(t => t !== "");

/**
 * The problems with the links in one field's value. A list is checked item
 * by item, an object key by key. Fields Shelftype computes are left to
 * `relationProblems`.
 */
export function linkProblems(
  field: FieldDef,
  value: unknown,
  lookup: LinkLookup,
  /** The note's field the value is in, when this is part of one. */
  top: string = field.name,
): LinkProblem[] {
  if (isEmpty(value) || field.relation) return [];
  switch (field.type) {
    case "link":
      return targetsOf(value).flatMap(target =>
        targetProblems(field, target, lookup, top),
      );
    case "list": {
      const item = field.of;
      if (!item || !Array.isArray(value)) return [];
      return value.flatMap(v =>
        linkProblems({ ...item, name: field.name }, v, lookup, top),
      );
    }
    case "object": {
      if (typeof value !== "object" || Array.isArray(value)) return [];
      const record = value as Record<string, unknown>;
      return (field.fields ?? []).flatMap(sub =>
        linkProblems(
          { ...sub, name: `${field.name}.${sub.name}` },
          record[sub.name],
          lookup,
          top,
        ),
      );
    }
    default:
      return [];
  }
}

function targetProblems(
  field: FieldDef,
  target: string,
  lookup: LinkLookup,
  top: string,
): LinkProblem[] {
  // An undefined `to` is a problem in the definition, reported there.
  const type = field.to ? lookup.type(field.to) : undefined;
  const noun = type?.label.toLowerCase();
  const note = lookup.resolve(target);
  if (!note) {
    return [
      {
        kind: "missing",
        field: top,
        at: field.name,
        problem: `No note named "${target}" exists.`,
        fix: `Create ${noun ? withArticle(noun) : "a note"} named "${target}", or pick ${noun ? `another ${noun}` : "a note that exists"}.`,
      },
    ];
  }
  if (type && noun && !note.tags.includes(type.tag)) {
    return [
      {
        kind: "type",
        field: top,
        at: field.name,
        problem: `"${target}" is not ${withArticle(noun)}: its tags do not include "${type.tag}".`,
        fix: `Pick ${withArticle(noun)}, or give "${target}" the ${noun} type.`,
      },
    ];
  }
  return [];
}

const RELATION_TEXT: Record<Relation, string> = {
  previous: "the nearest earlier note",
  next: "the nearest later note",
  week: "the week this note is in",
  month: "the month this note is in",
  quarter: "the quarter this note is in",
  year: "the year this note is in",
};

/**
 * The computed links whose stored value is not what Shelftype would set
 * now: `expected` holds the computed values by field name.
 */
export function relationProblems(
  fields: FieldDef[],
  stored: Record<string, unknown>,
  expected: Record<string, unknown>,
): RelationProblem[] {
  const out: RelationProblem[] = [];
  for (const field of fields) {
    if (field.type !== "link" || !field.relation) continue;
    const want = targetsOf(expected[field.name])[0];
    const have = targetsOf(stored[field.name])[0];
    if (want === have) continue;
    const what = RELATION_TEXT[field.relation];
    const problem: RelationProblem = {
      kind: "relation",
      field: field.name,
      at: field.name,
      problem:
        want === undefined
          ? `This links to "${have}", but there is no ${what.replace(/^the /, "")}, so it should be empty.`
          : `This should link to "${want}", ${what}.`,
      fix: "Shelftype sets this link itself. Update it from the note's fields panel.",
    };
    if (want !== undefined) problem.expected = `[[${want}]]`;
    out.push(problem);
  }
  return out;
}

/** One problem on one line, as the CLI prints it. */
export const linkProblemText = (problem: LinkProblem): string =>
  `${problem.at}: ${problem.problem} ${problem.fix}`;
