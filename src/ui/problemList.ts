/**
 * Getting from a problem in a type definition to the place it is: the
 * command that lists every problem, and going to a problem's line.
 */
import {
  App,
  MarkdownView,
  Notice,
  SuggestModal,
  TFile,
  TFolder,
} from "obsidian";
import {
  problemEntries,
  problemLocation,
  type ProblemEntry,
} from "../core/problems";
import { revealInFileExplorer } from "../internals";
import type { TypeRegistry } from "../registry";

/**
 * Put the cursor at the start of a line, counting from 1, and scroll it
 * into view. A definition is frontmatter, which live preview and reading
 * view show as properties, so the view switches to source mode to show
 * the line as written.
 */
export async function goToLine(
  view: MarkdownView,
  line: number,
): Promise<void> {
  const state = view.getState();
  if (state.mode !== "source" || state.source !== true) {
    // Through the leaf, so the switch announces a layout change, which is
    // what puts the banner and other per-view content back in place.
    const { leaf } = view;
    await leaf.setViewState({
      ...leaf.getViewState(),
      state: { ...state, mode: "source", source: true },
    });
  }
  const position = { line: line - 1, ch: 0 };
  view.editor.setCursor(position);
  view.editor.scrollIntoView({ from: position, to: position }, true);
  view.editor.focus();
}

/** Open the file a problem is in, at its line; a folder is revealed. */
export async function openProblem(
  app: App,
  [path, problem]: ProblemEntry,
): Promise<void> {
  const target = app.vault.getAbstractFileByPath(path);
  if (target instanceof TFolder) {
    if (!revealInFileExplorer(app, target)) {
      new Notice(`The problem is with the folder ${path}.`);
    }
    return;
  }
  if (!(target instanceof TFile)) {
    new Notice(`${path} does not exist. ${problem.fix}`, 10000);
    return;
  }
  const leaf = app.workspace.getLeaf(false);
  await leaf.openFile(target, { active: true });
  if (problem.line !== undefined && leaf.view instanceof MarkdownView) {
    await goToLine(leaf.view, problem.line);
  }
}

/** Every problem in the type definitions, to pick one and go to it. */
export class ProblemListModal extends SuggestModal<ProblemEntry> {
  constructor(
    app: App,
    private problems: ProblemEntry[],
  ) {
    super(app);
    this.setPlaceholder("Go to a problem in a type definition");
    this.emptyStateText = "No problem matches.";
    this.modalEl.addClass("shelftype-problem-list");
  }

  getSuggestions(query: string): ProblemEntry[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return this.problems.filter(([path, problem]) => {
      const text =
        `${problemLocation(path, problem)} ${problem.at} ${problem.problem}`.toLowerCase();
      return words.every(word => text.includes(word));
    });
  }

  renderSuggestion([path, problem]: ProblemEntry, el: HTMLElement): void {
    el.addClass("shelftype-problem-suggestion");
    el.createDiv({
      cls: "shelftype-problem-location",
      text:
        problem.at === ""
          ? problemLocation(path, problem)
          : `${problemLocation(path, problem)}  (${problem.at})`,
    });
    el.createDiv({ cls: "shelftype-problem-text", text: problem.problem });
    el.createDiv({ cls: "shelftype-problem-fix", text: `Fix: ${problem.fix}` });
  }

  onChooseSuggestion(entry: ProblemEntry): void {
    void openProblem(this.app, entry);
  }
}

/** Open the problem list, or say there is nothing to list. */
export function showProblems(app: App, registry: TypeRegistry): void {
  const problems = problemEntries(registry.problems);
  if (problems.length === 0) {
    new Notice("Shelftype found no problems in the type definitions.");
    return;
  }
  new ProblemListModal(app, problems).open();
}
