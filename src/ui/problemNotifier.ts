/**
 * Tells the author, in a notice, when a change to the type definitions
 * leaves problems that were not there before. It waits until typing in a
 * definition pauses, so a half-typed line does not produce a notice, and
 * says nothing about problems that were already there when Obsidian started
 * or the types folder changed.
 */
import { App, Component, Notice, type TAbstractFile } from "obsidian";
import { newProblems, problemNoticeText } from "../core/problems";
import type { Problem } from "../core/schema";
import type { TypeRegistry } from "../registry";

/** How long typing in a definition has to pause before a notice. */
export const IDLE_MS = 1500;
/**
 * How long writes to the types folder have to pause before a notice. Types
 * reload on every write, so one that lands between an author's writes, such
 * as after a new type's folder and before its type.md, sees a half-written
 * folder. A notice can wait, even while timers are slowed in a background
 * window: nobody is looking at it there.
 */
export const WRITES_SETTLE_MS = 300;
/** How long the notice stays. */
const NOTICE_MS = 10000;

type Problems = Map<string, Problem[]>;

const copy = (problems: Problems): Problems =>
  new Map([...problems].map(([path, list]) => [path, [...list]]));

export class ProblemNotifier extends Component {
  /** The problems the author has been told about, or that were there. */
  private acknowledged: Problems | null = null;
  /** The types folder `acknowledged` was taken in. */
  private folder = "";
  /** The problems as of the last reload, not reported yet. */
  private pending: Problems | null = null;
  /** When the author last typed in a file in the types folder. */
  private lastTyped = 0;
  /** When a file in the types folder was last written, or one removed. */
  private lastWrite = 0;
  /** The last write `pending` was read after. */
  private pendingAsOf = 0;
  private timer: number | null = null;
  private notice: Notice | null = null;

  constructor(
    private app: App,
    private registry: TypeRegistry,
    /** Opens the list of every problem. */
    private showProblems: () => void,
  ) {
    super();
  }

  onload(): void {
    this.registerEvent(this.registry.on("change", () => this.onReload()));
    const written = (file: TAbstractFile, oldPath?: string) => {
      if (this.registry.owns(file) || this.registry.ownsPath(oldPath)) {
        this.lastWrite = Date.now();
      }
    };
    const { vault } = this.app;
    this.registerEvent(vault.on("create", file => written(file)));
    this.registerEvent(vault.on("modify", file => written(file)));
    this.registerEvent(vault.on("delete", file => written(file)));
    this.registerEvent(vault.on("rename", written));
    this.registerEvent(
      this.app.workspace.on("editor-change", (editor, info) => {
        const file = info.file;
        if (!file || !this.registry.owns(file)) return;
        // A write from outside reaches an open editor as a change too. Only
        // text the file does not have yet is typing.
        const text = editor.getValue();
        void this.app.vault.cachedRead(file).then(saved => {
          if (saved === text) return;
          this.lastTyped = Date.now();
          this.schedule();
        });
      }),
    );
    // Leaving a definition saves it, which reloads and settles. This is for
    // the edit that ends where it began, which saves nothing.
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        const file = this.app.workspace.getActiveFile();
        if (this.pending && !(file && this.registry.owns(file))) this.settle();
      }),
    );
    this.register(() => this.clearTimer());
  }

  /** No reload is waiting to be reported. */
  get idle(): boolean {
    return this.pending === null;
  }

  private onReload(): void {
    const current = copy(this.registry.problems);
    if (this.acknowledged === null || this.folder !== this.registry.folder) {
      // What was there before Shelftype looked is not news.
      this.acknowledged = current;
      this.folder = this.registry.folder;
      this.pending = null;
      return;
    }
    this.pending = current;
    this.pendingAsOf = this.lastWrite;
    this.schedule();
  }

  /**
   * Settle once typing has paused for `IDLE_MS` and writes for
   * `WRITES_SETTLE_MS`, or now if they have.
   */
  private schedule(): void {
    this.clearTimer();
    if (!this.pending) return;
    const wait = Math.max(
      0,
      this.lastTyped + IDLE_MS - Date.now(),
      this.lastWrite + WRITES_SETTLE_MS - Date.now(),
    );
    this.timer = window.setTimeout(() => {
      this.timer = null;
      // Typing after the write the problems were read from is not saved
      // yet, and a write since is not read yet. Either way another reload
      // is coming, and it schedules again.
      if (
        this.lastWrite === this.pendingAsOf &&
        this.pendingAsOf >= this.lastTyped
      ) {
        this.settle();
      }
    }, wait);
  }

  private clearTimer(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }

  private settle(): void {
    this.clearTimer();
    const current = this.pending;
    if (!current || !this.acknowledged) return;
    this.pending = null;
    const news = newProblems(this.acknowledged, current);
    this.acknowledged = current;
    if (news.length === 0) return;
    // One notice at a time: a newer one replaces it.
    this.notice?.hide();
    const notice = new Notice(problemNoticeText(news), NOTICE_MS);
    notice.messageEl.addClass("shelftype-problem-notice");
    notice.messageEl.addEventListener("click", () => this.showProblems());
    this.notice = notice;
  }
}
