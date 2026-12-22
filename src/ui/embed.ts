/**
 * Per-type embedded content: each type's header is rendered above the
 * content of every note of that type, and its footer below. That holds in
 * the note's own tab, in reading view and in the editor, and wherever the
 * whole note is shown inside something else: a hover preview, in either of
 * its modes, a `![[note]]` embed, or a canvas card. The note itself is not
 * changed.
 */
import {
  App,
  Component,
  MarkdownRenderChild,
  MarkdownRenderer,
  MarkdownView,
  TFile,
  type MarkdownPostProcessorContext,
} from "obsidian";
import type { TypeDef } from "../core/schema";
import { renderContainer } from "../internals";
import type { ObjectService } from "../objects";

const POSITIONS = ["header", "footer"] as const;
type Position = (typeof POSITIONS)[number];

/** Where a position's content goes, and how to put it there. */
interface Slot {
  parent: HTMLElement;
  place: (el: HTMLElement) => void;
}

interface Mounted {
  key: string;
  component: Component;
  el: HTMLElement;
}

/**
 * Reading view rebuilds its sizer and drops anything foreign, but keeps the
 * header and footer elements it sets aside. A note shown inside something
 * else has a header element and no footer element, so its footer goes last
 * in the sizer, and is kept there.
 */
function readingSlot(sizer: HTMLElement | null, position: Position) {
  if (!sizer) return null;
  const parent =
    sizer.querySelector<HTMLElement>(`:scope > .mod-${position}`) ??
    (position === "footer" ? sizer : null);
  return parent && { parent, place: (el: HTMLElement) => parent.append(el) };
}

/**
 * The editor's sizer leaves extra children alone: the header goes just
 * before the note's text, after the title and properties, and the footer
 * goes last.
 */
function editingSlot(sizer: HTMLElement | null, position: Position) {
  if (!sizer) return null;
  if (position === "footer") {
    return { parent: sizer, place: (el: HTMLElement) => sizer.append(el) };
  }
  const text = sizer.querySelector(":scope > .cm-contentContainer");
  return (
    text && {
      parent: sizer,
      place: (el: HTMLElement) => sizer.insertBefore(el, text),
    }
  );
}

/**
 * The header and footer of one note in one place: a tab, or one mode of a
 * note shown inside something else. Each is rendered again only when the
 * note, its types' content or the place changes.
 */
class Placement {
  private mounted: Partial<Record<Position, Mounted>> = {};

  constructor(
    private app: App,
    private owner: Component,
  ) {}

  update(
    file: TFile | null,
    types: TypeDef[],
    mode: string,
    slot: (position: Position) => Slot | null,
  ): void {
    for (const position of POSITIONS) {
      this.updateOne(file, types, mode, position, slot(position));
    }
  }

  clear(): void {
    for (const position of POSITIONS) this.unmount(position);
  }

  private unmount(position: Position): void {
    const mounted = this.mounted[position];
    if (!mounted) return;
    this.owner.removeChild(mounted.component);
    mounted.el.parentElement?.removeClass(`shelftype-has-${position}`);
    mounted.el.remove();
    delete this.mounted[position];
  }

  private updateOne(
    file: TFile | null,
    allTypes: TypeDef[],
    mode: string,
    position: Position,
    slot: Slot | null,
  ): void {
    const types = allTypes.filter(t => t[position] !== "");
    if (!file || types.length === 0 || !slot) {
      this.unmount(position);
      return;
    }
    const key = JSON.stringify([
      file.path,
      mode,
      types.map(t => [t.name, t[position]]),
    ]);
    const existing = this.mounted[position];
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
    this.unmount(position);

    const component = this.owner.addChild(new Component());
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
    this.mounted[position] = { key, component, el };
  }
}

/**
 * A whole note shown inside something else, for as long as that rendering
 * lasts. Its reading and editing modes each get the header and footer: a
 * hover preview or canvas card keeps its reading view, hidden, while it
 * edits. Obsidian announces neither a switch of mode nor the content it
 * adds later, so this watches the embed and tidies up after each change.
 */
class EmbeddedNote extends MarkdownRenderChild {
  private reading: Placement;
  private editing: Placement;
  private observer: MutationObserver | null = null;
  private frame = 0;

  constructor(
    private manager: EmbedManager,
    readonly embedEl: HTMLElement,
    sizer: HTMLElement,
    readonly file: TFile,
  ) {
    super(sizer);
    this.reading = new Placement(manager.app, this);
    this.editing = new Placement(manager.app, this);
  }

  onload(): void {
    this.observer = new MutationObserver(() => this.schedule());
    this.observer.observe(this.embedEl, { childList: true, subtree: true });
    this.refresh();
  }

  onunload(): void {
    this.observer?.disconnect();
    if (this.frame) this.embedEl.win.cancelAnimationFrame(this.frame);
    this.reading.clear();
    this.editing.clear();
    this.manager.forget(this);
  }

  schedule(): void {
    if (this.frame) return;
    this.frame = this.embedEl.win.requestAnimationFrame(() => {
      this.frame = 0;
      this.refresh();
    });
  }

  refresh(): void {
    const types = this.manager.objects.typesOf(this.file);
    this.reading.update(this.file, types, "preview", position =>
      readingSlot(this.containerEl, position),
    );
    const editor = this.own(this.embedEl.querySelector(".cm-sizer"));
    this.editing.update(this.file, types, "source", position =>
      editingSlot(editor, position),
    );
  }

  /** An element of this embed's own, not of a note embedded in it. */
  private own(el: HTMLElement | null): HTMLElement | null {
    return el?.closest(".markdown-embed") === this.embedEl ? el : null;
  }
}

/**
 * Is this embed only part of a note, such as `![[note#Heading]]` or a hover
 * over a link to a block? The header and footer frame a whole note.
 */
function showsPart(embedEl: HTMLElement): boolean {
  return (
    embedEl.hasAttribute("data-type") ||
    (embedEl.getAttribute("src") ?? "").includes("#")
  );
}

export class EmbedManager extends Component {
  private views = new Map<MarkdownView, Placement>();
  private embeds = new Map<HTMLElement, EmbeddedNote>();

  constructor(
    readonly app: App,
    readonly objects: ObjectService,
  ) {
    super();
  }

  onunload(): void {
    for (const placement of this.views.values()) placement.clear();
    this.views.clear();
    for (const embed of [...this.embeds.values()]) embed.unload();
  }

  refreshAll(): void {
    const seen = new Set<MarkdownView>();
    this.app.workspace.iterateAllLeaves(leaf => {
      if (leaf.view instanceof MarkdownView) {
        seen.add(leaf.view);
        this.refreshView(leaf.view);
      }
    });
    for (const [view, placement] of this.views) {
      if (!seen.has(view)) {
        placement.clear();
        this.views.delete(view);
      }
    }
    for (const embed of [...this.embeds.values()]) {
      // Live preview drops an embed without unloading what it rendered, so
      // one that has left the page is let go here.
      if (embed.embedEl.isConnected) embed.refresh();
      else embed.unload();
    }
  }

  /**
   * A markdown post-processor: Obsidian runs it on each section of every
   * rendering, including those of a note shown inside something else.
   * Those are the ones this takes, once per rendering; a note's own tab is
   * left to `refreshAll`.
   */
  onRender(ctx: MarkdownPostProcessorContext): void {
    const sizer = renderContainer(ctx);
    if (!sizer?.hasClass("markdown-preview-sizer")) return;
    const embedEl =
      sizer.parentElement?.closest<HTMLElement>(".markdown-embed");
    if (!embedEl || showsPart(embedEl)) return;
    const file = this.app.vault.getFileByPath(ctx.sourcePath);
    if (!file) return;
    const existing = this.embeds.get(embedEl);
    if (existing?.file === file && existing.containerEl === sizer) {
      existing.schedule();
      return;
    }
    existing?.unload();
    const embed = new EmbeddedNote(this, embedEl, sizer, file);
    this.embeds.set(embedEl, embed);
    ctx.addChild(embed);
  }

  forget(embed: EmbeddedNote): void {
    if (this.embeds.get(embed.embedEl) === embed) {
      this.embeds.delete(embed.embedEl);
    }
  }

  private refreshView(view: MarkdownView): void {
    let placement = this.views.get(view);
    if (!placement) {
      placement = new Placement(this.app, this);
      this.views.set(view, placement);
    }
    const file = view.file;
    const types = file ? this.objects.typesOf(file) : [];
    const mode = view.getMode();
    placement.update(file, types, mode, position => viewSlot(view, position));
  }
}

/**
 * Where a position's content goes in a tab, in whichever mode it shows: in
 * the tab's own sizer, not one of a note embedded in it. The editor comes
 * first in the tab, and keeps its embeds while reading view shows.
 */
export function viewSlot(view: MarkdownView, position: Position): Slot | null {
  const reading = view.getMode() === "preview";
  const sizer = view.contentEl.querySelector<HTMLElement>(
    reading
      ? ":scope > .markdown-reading-view > .markdown-preview-view > .markdown-preview-sizer"
      : ":scope > .markdown-source-view .cm-sizer",
  );
  return reading ? readingSlot(sizer, position) : editingSlot(sizer, position);
}
