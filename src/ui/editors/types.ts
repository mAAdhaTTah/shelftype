/**
 * The editors of the one form Shelftype has, used by the creation dialog
 * and the fields panel, so a field looks and behaves the same wherever it
 * is edited. Each field type has its editor in `EDITORS` (see
 * `index.ts`), typed by `FieldType`, as each has its behaviour in
 * `core/fieldTypes`.
 */
import type { App, TFile } from "obsidian";
import type { LinkProblem } from "../../core/links";
import type { FieldDef } from "../../core/schema";

export interface EditorHost {
  app: App;
  /** The panel normalizes individual inputs before merging them with untouched values. */
  normalizeInput?: (field: FieldDef, value: unknown) => unknown;
  /** Notes a link field may point at. */
  linkCandidates(field: FieldDef, currentFile?: TFile): Promise<TFile[]>;
  /** The note being edited, which links resolve from. None in a creation dialog. */
  sourcePath?: string;
  /** Open a clicked link in a new tab, so a dialog in front is not lost. */
  openInNewTab?: boolean;
  /** The problems with the links in a field's value. */
  checkLinks?(field: FieldDef, value: unknown): LinkProblem[];
}

/** The id the editor's links use for Page preview's hover setting. */
export const HOVER_SOURCE = "shelftype";

export interface FieldEditor {
  el: HTMLElement;
  /** Inputs that check their own shape, at the same paths as valueProblems. */
  validations?(at: string): { at: string; invalidEdit: boolean }[];
  getValue(): unknown;
  setValue(value: unknown): void;
  /** True while the user is in the middle of editing. */
  isBusy(): boolean;
  focus(): void;
}

/** `changed(final)`: final is false while the user is still typing. */
export type OnChange = (final: boolean) => void;

/** Make the editor of a field, for editors that hold other fields. */
export type CreateEditor = (
  host: EditorHost,
  field: FieldDef,
  onChange: OnChange,
) => FieldEditor;

/**
 * Make one field type's editor inside `wrap`, which the editor returns as its
 * element. `create` makes the editors of the fields it holds.
 */
export type EditorFactory = (
  wrap: HTMLElement,
  host: EditorHost,
  field: FieldDef,
  onChange: OnChange,
  create: CreateEditor,
) => FieldEditor;
