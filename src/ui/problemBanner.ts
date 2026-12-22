/**
 * The problems in a type definition, listed at the top of the definition
 * itself while it is open, in the editor and in reading view. Each problem
 * with a line goes to it when clicked. The banner follows the definition as
 * it reloads, and goes once nothing is wrong.
 */
import { App, MarkdownView, Component } from "obsidian";
import type { Problem } from "../core/schema";
import type { TypeRegistry } from "../registry";
import { goToLine } from "./problemList";
import { viewSlot } from "./embed";

interface Mounted {
  key: string;
  el: HTMLElement;
}

export class ProblemBanner extends Component {
  private mounted = new Map<MarkdownView, Mounted>();

  constructor(
    private app: App,
    private registry: TypeRegistry,
  ) {
    super();
  }

  onunload(): void {
    for (const view of [...this.mounted.keys()]) this.unmount(view);
  }

  refreshAll(): void {
    const seen = new Set<MarkdownView>();
    this.app.workspace.iterateAllLeaves(leaf => {
      if (leaf.view instanceof MarkdownView) {
        seen.add(leaf.view);
        this.refresh(leaf.view);
      }
    });
    for (const view of [...this.mounted.keys()]) {
      if (!seen.has(view)) this.unmount(view);
    }
  }

  private unmount(view: MarkdownView): void {
    this.mounted.get(view)?.el.remove();
    this.mounted.delete(view);
  }

  private refresh(view: MarkdownView): void {
    const path = view.file?.path;
    const problems = path ? this.registry.problems.get(path) : undefined;
    const slot = viewSlot(view, "header");
    if (!path || !problems?.length || !slot) {
      this.unmount(view);
      return;
    }
    const key = JSON.stringify([path, view.getMode(), problems]);
    const existing = this.mounted.get(view);
    if (existing?.key === key && existing.el.parentElement === slot.parent) {
      return;
    }
    this.unmount(view);
    const el = this.render(view, path, problems);
    slot.place(el);
    this.mounted.set(view, { key, el });
  }

  private render(
    view: MarkdownView,
    path: string,
    problems: Problem[],
  ): HTMLElement {
    const el = createDiv({
      cls: "shelftype-problem-banner",
      attr: { "data-path": path, role: "status", contenteditable: "false" },
    });
    el.createDiv({
      cls: "shelftype-problem-banner-title",
      text:
        problems.length === 1
          ? "Shelftype found a problem in this file"
          : `Shelftype found ${problems.length} problems in this file`,
    });
    for (const problem of problems) {
      const row = el.createDiv({ cls: "shelftype-problem-banner-row" });
      const where = [
        problem.line === undefined ? "" : `Line ${problem.line}`,
        problem.at,
      ].filter(Boolean);
      if (where.length > 0) {
        row.createDiv({
          cls: "shelftype-problem-location",
          text: where.join(" · "),
        });
      }
      row.createDiv({ cls: "shelftype-problem-text", text: problem.problem });
      row.createDiv({
        cls: "shelftype-problem-fix",
        text: `Fix: ${problem.fix}`,
      });
      const line = problem.line;
      if (line === undefined) continue;
      row.addClass("is-clickable");
      row.setAttrs({ "data-line": String(line), tabindex: "0" });
      const go = (event: Event) => {
        event.preventDefault();
        void goToLine(view, line);
      };
      row.addEventListener("click", go);
      row.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") go(event);
      });
    }
    return el;
  }
}
