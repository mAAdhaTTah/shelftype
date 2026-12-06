/**
 * Per-type embedded content: each type's header is rendered above the
 * content of every note of that type, and its footer below, in reading view
 * and in the editor. The note itself is not changed.
 */
import { App, Component, MarkdownRenderer, MarkdownView } from "obsidian";
import type { ObjectService } from "../objects";

const POSITIONS = ["header", "footer"] as const;
type Position = (typeof POSITIONS)[number];

interface Mounted {
  key: string;
  component: Component;
  el: HTMLElement;
}

export class EmbedManager extends Component {
  private mounted = new Map<MarkdownView, Partial<Record<Position, Mounted>>>();

  constructor(
    private app: App,
    private objects: ObjectService,
  ) {
    super();
  }

  onunload(): void {
    for (const view of [...this.mounted.keys()]) this.unmountAll(view);
  }

  refreshAll(): void {
    const seen = new Set<MarkdownView>();
    this.app.workspace.iterateAllLeaves(leaf => {
      if (leaf.view instanceof MarkdownView) {
        seen.add(leaf.view);
        for (const position of POSITIONS) this.refresh(leaf.view, position);
      }
    });
    for (const view of [...this.mounted.keys()]) {
      if (!seen.has(view)) this.unmountAll(view);
    }
  }

  private unmountAll(view: MarkdownView): void {
    for (const position of POSITIONS) this.unmount(view, position);
    this.mounted.delete(view);
  }

  private unmount(view: MarkdownView, position: Position): void {
    const slots = this.mounted.get(view);
    const mounted = slots?.[position];
    if (!slots || !mounted) return;
    this.removeChild(mounted.component);
    mounted.el.parentElement?.removeClass(`shelftype-has-${position}`);
    mounted.el.remove();
    delete slots[position];
  }

  /**
   * Where a position's content goes, and how to put it there.
   *
   * Reading view rebuilds its sizer and drops anything foreign, but keeps
   * the header and footer elements it sets aside for this. The editor's
   * sizer leaves extra children alone: the header goes just before the
   * note's text, after the title and properties, and the footer goes last.
   */
  private slot(
    view: MarkdownView,
    position: Position,
  ): { parent: HTMLElement; place: (el: HTMLElement) => void } | null {
    if (view.getMode() === "preview") {
      const parent = view.contentEl.querySelector<HTMLElement>(
        `.markdown-preview-sizer > .mod-${position}`,
      );
      return parent && { parent, place: el => parent.appendChild(el) };
    }
    const parent = view.contentEl.querySelector<HTMLElement>(".cm-sizer");
    if (!parent) return null;
    if (position === "footer") {
      return { parent, place: el => parent.appendChild(el) };
    }
    const text = parent.querySelector(":scope > .cm-contentContainer");
    return text && { parent, place: el => parent.insertBefore(el, text) };
  }

  private refresh(view: MarkdownView, position: Position): void {
    const file = view.file;
    const types = file
      ? this.objects.typesOf(file).filter(t => t[position] !== "")
      : [];
    const slot = this.slot(view, position);
    if (!file || types.length === 0 || !slot) {
      this.unmount(view, position);
      return;
    }
    const key = JSON.stringify([
      file.path,
      view.getMode(),
      types.map(t => [t.name, t[position]]),
    ]);
    const existing = this.mounted.get(view)?.[position];
    if (existing?.key === key && existing.el.parentElement === slot.parent) {
      // Keep the footer last, after anything Obsidian added since.
      if (
        position === "footer" &&
        slot.parent.lastElementChild !== existing.el
      ) {
        slot.place(existing.el);
      }
      return;
    }
    this.unmount(view, position);

    const component = this.addChild(new Component());
    const el = createDiv({
      cls: `shelftype-embed shelftype-${position} markdown-rendered`,
      attr: { "data-path": file.path, "data-position": position },
    });
    slot.place(el);
    for (const type of types) {
      const section = el.createDiv({
        cls: "shelftype-embed-section",
        attr: { "data-type": type.name },
      });
      void MarkdownRenderer.render(
        this.app,
        type[position],
        section,
        file.path,
        component,
      );
    }
    slot.parent.addClass(`shelftype-has-${position}`);
    const slots = this.mounted.get(view) ?? {};
    slots[position] = { key, component, el };
    this.mounted.set(view, slots);
  }
}
