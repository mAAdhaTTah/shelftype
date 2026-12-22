/**
 * The few places Shelftype reaches past Obsidian's public API, typed and kept
 * in one file so they are easy to find when one of them moves.
 */
import type {
  App,
  Events,
  MarkdownPostProcessorContext,
  TAbstractFile,
  TFile,
} from "obsidian";

interface PeriodicNotesPeriod {
  enabled?: boolean;
  folder?: string;
  format?: string;
}

interface TemplaterPlugin {
  templater?: {
    overwrite_file_commands?: (file: TFile) => Promise<void>;
    /** Paths of the files Templater is part-way through a run on. */
    files_with_pending_templates?: Set<string>;
  };
}

interface InternalApp {
  plugins?: {
    plugins?: Record<string, unknown>;
  };
  commands?: {
    executeCommandById?: (id: string) => boolean;
    commands?: Record<string, unknown>;
  };
}

const plugin = (app: App, id: string): unknown =>
  (app as unknown as InternalApp).plugins?.plugins?.[id];

/** Periodic Notes' settings for one periodicity, if it is installed. */
export function periodicNotesSettings(
  app: App,
  periodicity: string,
): PeriodicNotesPeriod | undefined {
  const pn = plugin(app, "periodic-notes") as
    { settings?: Record<string, PeriodicNotesPeriod | undefined> } | undefined;
  const period = pn?.settings?.[periodicity];
  return period && period.enabled !== false ? period : undefined;
}

/** Templater's "process the tags in this file" entry point, if installed. */
export function templaterOverwrite(
  app: App,
): ((file: TFile) => Promise<void>) | undefined {
  const templater = (plugin(app, "templater-obsidian") as TemplaterPlugin)
    ?.templater;
  const fn = templater?.overwrite_file_commands;
  return typeof fn === "function"
    ? file => fn.call(templater, file)
    : undefined;
}

/**
 * When Templater is part-way through a run, a promise that settles once
 * every run has finished; otherwise undefined. Templater 2.x keeps the set
 * and fires the event; an older or newer one that does not reads as idle.
 */
export function templaterBusy(app: App): Promise<void> | undefined {
  const pending = (plugin(app, "templater-obsidian") as TemplaterPlugin)
    ?.templater?.files_with_pending_templates;
  if (!(pending instanceof Set) || pending.size === 0) return undefined;
  return new Promise(resolve => {
    const events: Events = app.workspace;
    const ref = events.on("templater:all-templates-executed", () => {
      events.offref(ref);
      resolve();
    });
  });
}

/**
 * The element a markdown post-processor's rendering goes into: for a whole
 * note, its `.markdown-preview-sizer`. The context carries it, but the
 * public API does not declare it.
 */
export function renderContainer(
  ctx: MarkdownPostProcessorContext,
): HTMLElement | undefined {
  const el = (ctx as { containerEl?: unknown }).containerEl;
  return el instanceof HTMLElement ? el : undefined;
}

/** Whether Obsidian has a command with this ID. */
export function hasCommand(app: App, id: string): boolean {
  const commands = (app as unknown as InternalApp).commands;
  return !!commands?.commands && id in commands.commands;
}

export function executeCommand(app: App, id: string): boolean {
  const commands = (app as unknown as InternalApp).commands;
  if (!commands?.commands || !(id in commands.commands)) return false;
  commands.executeCommandById?.(id);
  return true;
}

/**
 * Take a CLI command back. Obsidian only does this itself when the plugin
 * unloads; Shelftype needs it when a type's definition changes, because a
 * command's flags are fixed at registration. Returns false if the app has
 * no such method, in which case the command stays as it was.
 */
export function unregisterCliHandler(
  app: App,
  command: string,
  handler: unknown,
): boolean {
  const cli = (
    app as unknown as {
      cli?: { unregisterHandler?: (command: string, handler: unknown) => void };
    }
  ).cli;
  if (typeof cli?.unregisterHandler !== "function") return false;
  cli.unregisterHandler(command, handler);
  return true;
}

/**
 * Show a file or folder in the file explorer, as its "Reveal file in
 * navigation" does. Returns false if the file explorer is off or has moved.
 */
export function revealInFileExplorer(app: App, file: TAbstractFile): boolean {
  const explorer = (
    app as unknown as {
      internalPlugins?: {
        getEnabledPluginById?: (id: string) => {
          revealInFolder?: (file: TAbstractFile) => void;
        } | null;
      };
    }
  ).internalPlugins?.getEnabledPluginById?.("file-explorer");
  if (typeof explorer?.revealInFolder !== "function") return false;
  explorer.revealInFolder(file);
  return true;
}
