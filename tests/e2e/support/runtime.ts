// Bundled for the Obsidian renderer only. Keep plugin references live across reloads.
import type { App, MarkdownView, WorkspaceLeaf } from "obsidian";
import type Shelftype from "../../../src/main";
import type { EditorHost } from "../../../src/ui/fieldEditor";

type TestPlugin = Pick<
  Shelftype,
  | "settings"
  | "registry"
  | "objects"
  | "openCreateForm"
  | "api"
  | "saveSettings"
  | "loadData"
> & { host: EditorHost };
type TestApp = App & {
  plugins: { plugins: Record<string, unknown> & { shelftype: TestPlugin } };
  commands: {
    commands: Record<string, unknown>;
    executeCommandById(id: string): boolean;
  };
  setting: {
    open(): void;
    close(): void;
    openTabById(id: string): void;
    activeTab: { containerEl: HTMLElement } | null;
    searchComponent: { inputEl: HTMLInputElement };
    searchResultsEl: HTMLElement;
  };
};
export const app = (window as unknown as { app: TestApp }).app;

export const sleep = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms));
export async function until<T>(
  fn: () => T | Promise<T>,
  ms = 8000,
  label = String(fn),
): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > end)
      throw new Error(
        `Timed out waiting for ${label}. Last value: ${String(value)}`,
      );
    await sleep(100);
  }
}

/** Closes dialogs and pickers: a picker is a `.prompt`, not a `.modal`. */
export async function closeModals() {
  for (let i = 0; i < 10 && document.querySelector(".modal-container"); i++) {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        code: "Escape",
        bubbles: true,
      }),
    );
    await sleep(100);
  }
}

export function find<T extends HTMLElement = HTMLElement>(
  root: ParentNode,
  selector: string,
) {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error("Missing element: " + selector);
  return element;
}

export function type(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
) {
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

export function note(path: string) {
  const file = app.vault.getFileByPath(path);
  if (!file) throw new Error("Missing note: " + path);
  return file;
}

function markdownView(leaf: WorkspaceLeaf | null) {
  if (leaf?.view.getViewType() !== "markdown")
    throw new Error("Expected a markdown view");
  return leaf.view as MarkdownView;
}

export async function openNote(path: string, mode: "source" | "preview") {
  const leaf = app.workspace.getLeaf(false);
  await leaf.openFile(note(path), { state: { mode, source: false } });
  return markdownView(leaf);
}
export function embedOf(view: MarkdownView, path: string, position = "footer") {
  return until(() => {
    const parent =
      view.getMode() === "preview"
        ? ".markdown-preview-sizer > .mod-" + position
        : ".cm-sizer";
    return view.contentEl.querySelector<HTMLElement>(
      parent +
        " > .shelftype-" +
        position +
        '[data-path="' +
        CSS.escape(path) +
        '"]',
    );
  });
}
export function panelOf(view: MarkdownView, path: string) {
  return until(() =>
    view.contentEl.querySelector<HTMLElement>(
      '.shelftype-panel[data-path="' + CSS.escape(path) + '"]',
    ),
  );
}
export function activePanel() {
  const view = markdownView(app.workspace.getMostRecentLeaf());
  if (!view.file) throw new Error("Expected an open note");
  return panelOf(view, view.file.path);
}

interface Remote {
  getCurrentWindow(): {
    webContents: {
      getBackgroundThrottling(): boolean;
      setBackgroundThrottling(value: boolean): void;
    };
  };
}
export function throttle(enabled: boolean) {
  const remote =
    (window as Window & { electron?: { remote?: Remote } }).electron?.remote ??
    (require("@electron/remote") as Remote);
  const contents = remote.getCurrentWindow().webContents;
  const previous = contents.getBackgroundThrottling();
  contents.setBackgroundThrottling(enabled);
  return previous;
}

export async function openForm(command: string) {
  app.commands.executeCommandById(command);
  const modal = await until(() =>
    document.querySelector<HTMLElement>(".modal.shelftype-form"),
  );
  const labels = [
    ...modal.querySelectorAll<HTMLElement>(
      "[data-field] .shelftype-field-label",
    ),
  ].map(el => el.innerText);
  const field = (name: string) => find(modal, `[data-field="${name}"]`);
  const input = (name: string) => find<HTMLInputElement>(field(name), "input");
  const submit = () => find(modal, ".shelftype-form-submit").click();
  return {
    modal,
    labels,
    field,
    input,
    async save() {
      submit();
      await until(() => !modal.isConnected);
    },
    async submitInvalid() {
      submit();
      return until(() => find(modal, ".shelftype-form-error").innerText);
    },
  };
}

/** Opens Shelftype's settings tab, and reads what it and settings search show. */
export async function openSettings() {
  const { setting } = app;
  setting.open();
  setting.openTabById("shelftype");
  const tab = await until(() => setting.activeTab);
  const el = tab.containerEl;
  const search = async (query: string, expected: RegExp) => {
    type(setting.searchComponent.inputEl, query);
    try {
      return await until(
        () => {
          const result = setting.searchResultsEl.innerText;
          return expected.test(result) && result;
        },
        8000,
        `settings search result for ${query}`,
      );
    } finally {
      type(setting.searchComponent.inputEl, "");
      await until(
        () =>
          el.offsetParent !== null &&
          (setting.searchResultsEl.offsetParent === null ||
            !setting.searchResultsEl.innerText.trim()),
        8000,
        "settings search to clear and the tab to reappear",
      );
    }
  };
  const shown = () => {
    const visible = (selector: string) =>
      [...el.querySelectorAll<HTMLElement>(selector)].filter(
        row => row.offsetParent !== null,
      );
    const types = visible(
      ".setting-item:not(.setting-item-heading, .shelftype-problem)",
    )
      .filter(row => !row.querySelector("input, .checkbox-container"))
      .map(row => find(row, ".setting-item-name"))
      .filter(
        name => name.innerText.trim() !== "No types found in the types folder.",
      );
    return {
      headings: visible(".setting-item-heading").map(row =>
        row.innerText.trim(),
      ),
      types: types.map(name => name.innerText.trim()),
      icons: types
        .filter(name => name.querySelector(".shelftype-type-icon svg"))
        .map(name => name.innerText.trim()),
      problems: visible(".shelftype-problem").map(
        row => find(row, ".setting-item-name").innerText,
      ),
      empty: el.innerText.includes("No types found in the types folder."),
    };
  };
  return { el: tab.containerEl, shown, search, close: () => setting.close() };
}

/** The text of each notice Shelftype shows about new definition problems. */
export function problemNotices() {
  return [
    ...document.querySelectorAll<HTMLElement>(".shelftype-problem-notice"),
  ].map(el => el.innerText.trim());
}
export function clearNotices() {
  document.querySelectorAll(".notice").forEach(el => el.remove());
}

/** Opens a note in source mode, where a definition's YAML is edited. */
export async function openSource(path: string) {
  const leaf = app.workspace.getLeaf(false);
  await leaf.openFile(note(path), { state: { mode: "source", source: true } });
  return markdownView(leaf);
}

/** Types text at the end of a line, a few characters at a time. */
export async function typeAt(
  view: MarkdownView,
  line: number,
  text: string,
  pause = 150,
) {
  const { editor } = view;
  const start = editor.posToOffset({ line, ch: editor.getLine(line).length });
  let last = Date.now();
  for (let i = 0; i < text.length; i += 3) {
    editor.replaceRange(text.slice(i, i + 3), editor.offsetToPos(start + i));
    last = Date.now();
    await sleep(pause);
  }
  return last;
}

/** The banner of problems on a view, if there is one. */
export function problemBanner(view: MarkdownView) {
  const slot =
    view.getMode() === "preview" ? ".markdown-preview-sizer" : ".cm-sizer";
  const el = view.contentEl.querySelector<HTMLElement>(
    `${slot} .shelftype-problem-banner`,
  );
  if (!el) return null;
  return {
    el,
    inEditor: el.parentElement?.classList.contains("cm-sizer") ?? false,
    beforeText:
      el.nextElementSibling?.classList.contains("cm-contentContainer") ?? false,
    inHeader: el.parentElement?.classList.contains("mod-header") ?? false,
    title: el.querySelector<HTMLElement>(".shelftype-problem-banner-title")!
      .innerText,
    rows: [
      ...el.querySelectorAll<HTMLElement>(".shelftype-problem-banner-row"),
    ].map(row => row.innerText.trim()),
    lines: [
      ...el.querySelectorAll<HTMLElement>(
        ".shelftype-problem-banner-row[data-line]",
      ),
    ].map(row => Number(row.dataset.line)),
  };
}
/** Waits for a notice about new definition problems, and reads them all. */
export function awaitProblemNotices() {
  return until(
    () => {
      const notices = problemNotices();
      return notices.length > 0 ? notices : null;
    },
    8000,
    "a notice about new definition problems",
  );
}
