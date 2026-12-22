import type { App, TFile } from "obsidian";
import type { ActionDef } from "./core/schema";
import { executeCommand, hasCommand } from "./internals";

const readTags = (frontmatter: Record<string, unknown>): string[] => {
  const raw = frontmatter.tags;
  return (Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : []).map(
    t => String(t as string),
  );
};

const sameTag = (a: string, b: string) =>
  a.replace(/^#/, "") === b.replace(/^#/, "");

/** Whether running the action would change anything on this note. */
export function actionApplies(action: ActionDef, tags: string[]): boolean {
  const tag = action.tag ?? "";
  if (action.do === "remove-tag") return tags.some(t => sameTag(t, tag));
  if (action.do === "add-tag") return !tags.some(t => sameTag(t, tag));
  return true;
}

/**
 * Run a declarative action against a note. A `command` action runs an
 * Obsidian command, which acts on the active note, so the note is opened
 * and made active first. Rejects when the command does not exist.
 */
export async function runAction(
  app: App,
  file: TFile,
  action: ActionDef,
): Promise<void> {
  if (action.do === "command") {
    const id = action.command ?? "";
    if (!hasCommand(app, id)) {
      throw new Error(
        `The "${action.label}" action runs the command "${id}", but Obsidian has no command with that ID. Check "command:" under the action "${action.id}" in the type's type.md. A command's ID looks like "plugin-id:command-name".`,
      );
    }
    if (app.workspace.getActiveFile()?.path !== file.path) {
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(file);
      app.workspace.setActiveLeaf(leaf, { focus: true });
    }
    executeCommand(app, id);
    return;
  }
  await app.fileManager.processFrontMatter(
    file,
    (frontmatter: Record<string, unknown>) => {
      const tag = action.tag ?? "";
      switch (action.do) {
        case "remove-tag":
          frontmatter.tags = readTags(frontmatter).filter(
            t => !sameTag(t, tag),
          );
          break;
        case "add-tag": {
          const tags = readTags(frontmatter);
          if (!tags.some(t => sameTag(t, tag))) tags.push(tag);
          frontmatter.tags = tags;
          break;
        }
        case "set":
          if (action.field) frontmatter[action.field] = action.value;
          break;
      }
    },
  );
}
