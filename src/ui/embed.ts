/**
 * Per-type embedded content: each type's embed section is rendered at the
 * foot of every note of that type, in reading view and in the editor. The
 * note itself is not changed.
 */
import { App, Component, MarkdownRenderer, MarkdownView } from "obsidian";
import type { ObjectService } from "../objects";

interface Mounted {
  key: string;
  component: Component;
  el: HTMLElement;
}

export class EmbedManager extends Component {
  private mounted = new Map<MarkdownView, Mounted>();

  constructor(
    private app: App,
    private objects: ObjectService,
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
    const mounted = this.mounted.get(view);
    if (!mounted) return;
    this.removeChild(mounted.component);
    mounted.el.parentElement?.removeClass("shelftype-has-embed");
    mounted.el.remove();
    this.mounted.delete(view);
  }

  private refresh(view: MarkdownView): void {
    const file = view.file;
    const types = file
      ? this.objects.typesOf(file).filter(t => t.embed !== "")
      : [];
    const mode = view.getMode();
    // Reading view rebuilds its sizer and drops anything foreign, but keeps
    // the footer it sets aside for this; the editor's sizer leaves an extra
    // child alone.
    const target = view.contentEl.querySelector<HTMLElement>(
      mode === "preview"
        ? ".markdown-preview-sizer > .mod-footer"
        : ".cm-sizer",
    );
    if (!file || types.length === 0 || !target) {
      this.unmount(view);
      return;
    }
    const key = JSON.stringify([
      file.path,
      mode,
      types.map(t => [t.name, t.embed]),
    ]);
    const existing = this.mounted.get(view);
    if (existing?.key === key && existing.el.parentElement === target) {
      // Keep it last, after anything Obsidian added since.
      if (target.lastElementChild !== existing.el) {
        target.appendChild(existing.el);
      }
      return;
    }
    this.unmount(view);

    const component = this.addChild(new Component());
    const el = target.createDiv({
      cls: "shelftype-embed markdown-rendered",
      attr: { "data-path": file.path },
    });
    for (const type of types) {
      const section = el.createDiv({
        cls: "shelftype-embed-section",
        attr: { "data-type": type.name },
      });
      void MarkdownRenderer.render(
        this.app,
        type.embed,
        section,
        file.path,
        component,
      );
    }
    target.addClass("shelftype-has-embed");
    this.mounted.set(view, { key, component, el });
  }
}
