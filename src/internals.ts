/**
 * The few places Shelftype reaches past Obsidian's public API, typed and kept
 * in one file so they are easy to find when one of them moves.
 */
import type { App, TFile } from "obsidian";

interface PeriodicNotesPeriod {
  enabled?: boolean;
  folder?: string;
  format?: string;
}

interface TemplaterPlugin {
  templater?: {
    overwrite_file_commands?: (file: TFile) => Promise<void>;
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
