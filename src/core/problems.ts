/**
 * How problems in type definitions are shown, to a person or an agent: the
 * file and line, the place in the definition, what is wrong, and the fix.
 * Pure.
 */
import type { Problem } from "./schema";

/** `path:line`, the form editors and terminals turn into a link. */
export const problemLocation = (path: string, problem: Problem): string =>
  problem.line === undefined ? path : `${path}:${problem.line}`;

export function formatProblem(path: string, problem: Problem): string {
  const at = problem.at === "" ? "" : `  (${problem.at})`;
  return [
    `${problemLocation(path, problem)}${at}`,
    `  ${problem.problem}`,
    `  Fix: ${problem.fix}`,
  ].join("\n");
}

export function formatProblems(
  problems: Iterable<[string, Problem[]]>,
): string {
  const out: string[] = [];
  for (const [path, list] of problems) {
    for (const problem of list) out.push(formatProblem(path, problem));
  }
  return out.join("\n\n");
}

/** A problem with the path of the file or folder it is in. */
export type ProblemEntry = [path: string, problem: Problem];

/** Every problem, in the order the map lists them. */
export const problemEntries = (
  problems: Iterable<[string, Problem[]]>,
): ProblemEntry[] =>
  [...problems].flatMap(([path, list]) =>
    list.map((problem): ProblemEntry => [path, problem]),
  );

/**
 * What makes two problems the same problem. The line is left out, so a
 * problem stays the same one while lines are added or removed above it.
 */
const problemKey = ([path, problem]: ProblemEntry): string =>
  JSON.stringify([path, problem.at, problem.problem]);

/**
 * The problems in `after` that are not in `before`, in `after`'s order.
 * Both are counted as multisets: a second copy of a problem is new.
 */
export function newProblems(
  before: Iterable<[string, Problem[]]>,
  after: Iterable<[string, Problem[]]>,
): ProblemEntry[] {
  const seen = new Map<string, number>();
  for (const entry of problemEntries(before)) {
    const key = problemKey(entry);
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return problemEntries(after).filter(entry => {
    const key = problemKey(entry);
    const left = seen.get(key) ?? 0;
    if (left === 0) return true;
    seen.set(key, left - 1);
    return false;
  });
}

/** The name of the command that lists every problem. */
export const SHOW_PROBLEMS_COMMAND = "Show problems in type definitions";

/**
 * What the notice says when a change leaves new problems: the first one,
 * where it is, and how to see the rest.
 */
export function problemNoticeText(news: ProblemEntry[]): string {
  const [first, ...rest] = news;
  if (!first) return "";
  const [path, problem] = first;
  const more =
    rest.length === 0
      ? ""
      : ` ${rest.length} more new ${rest.length === 1 ? "problem" : "problems"}.`;
  return [
    `Shelftype: a problem in ${problemLocation(path, problem)}`,
    `${problem.problem}${more}`,
    `Click to see ${news.length === 1 ? "the fix" : "every problem"}, or run "${SHOW_PROBLEMS_COMMAND}".`,
  ].join("\n");
}

/** The result of checking every definition, as `shelftype:check` prints it. */
export function checkReport(
  problems: Map<string, Problem[]>,
  loaded: string[],
  folder: string,
): string {
  const count = [...problems.values()].reduce((n, l) => n + l.length, 0);
  const types =
    loaded.length === 0
      ? "No types are loaded."
      : `${loaded.length} ${loaded.length === 1 ? "type is" : "types are"} loaded: ${loaded.join(", ")}.`;
  if (count === 0) {
    return `No problems found in ${folder}/. ${types}`;
  }
  return [
    `${count} ${count === 1 ? "problem" : "problems"} found in ${folder}/. ${types}`,
    "",
    formatProblems(problems),
    "",
    "Definitions reload when a file is saved, so fix one and run shelftype:check again. Run shelftype:docs for the format.",
  ].join("\n");
}

export interface NewTypeOptions {
  name: string;
  folder?: string;
  filename?: string;
}

/** The text of a starter `type.md`. It loads as written. */
export function starterDefinition(options: NewTypeOptions): string {
  const filename = options.filename?.trim() || "{{title}}";
  const builtIn = ["title", "type", "date", "time"];
  const names = [
    ...new Set(
      [...filename.matchAll(/\{\{\s*([A-Za-z0-9_-]+)\s*(?::[^}]*)?\}\}/g)]
        .map(m => m[1] ?? "")
        // {{title}} is the note's name once it exists, so in a filename it
        // has to be a field of its own.
        .filter(n => n === "title" || !builtIn.includes(n)),
    ),
  ];
  const quote = (text: string) => JSON.stringify(text);
  const folder = options.folder?.trim().replace(/^\/+|\/+$/g, "");
  return [
    "---",
    ...(folder ? [`folder: ${quote(folder)}`] : []),
    `filename: ${quote(filename)}`,
    ...(names.length > 0
      ? [
          "fields:",
          ...names.flatMap(n => [`  - name: ${n}`, "    required: true"]),
        ]
      : []),
    "---",
    "",
    `What a ${options.name} is. This text is documentation only; the frontmatter above is the definition.`,
    "",
    "Next steps:",
    "",
    "- Add fields under `fields:`. A field is a name (`- author`) or a name with settings (`type:`, `required:`, `default:`, `options:`).",
    "- Add `template.md` beside this file for the body of a new note, and `header.md` or `footer.md` for content shown on every note of the type.",
    "- `obsidian shelftype:docs` prints the full format, and `obsidian shelftype:check` reports problems in definitions.",
    "",
  ].join("\n");
}
