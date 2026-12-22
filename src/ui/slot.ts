import type { MarkdownView } from "obsidian";

/** Where Shelftype puts its own content in a note's view. */
export type SlotPosition = "header" | "footer";

export interface Slot {
  parent: HTMLElement;
  place: (el: HTMLElement) => void;
}

/**
 * Where a position's content goes, and how to put it there.
 *
 * Reading view rebuilds its sizer and drops anything foreign, but keeps
 * the header and footer elements it sets aside for this. The editor's
 * sizer leaves extra children alone: the header goes just before the
 * note's text, after the title and properties, and the footer goes last.
 */
export function viewSlot(
  view: MarkdownView,
  position: SlotPosition,
): Slot | null {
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
