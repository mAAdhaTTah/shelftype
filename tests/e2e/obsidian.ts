import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = realpathSync(
  join(dirname(fileURLToPath(import.meta.url)), "../.."),
);
export const vault = join(repo, "vault");
// A CLI call that gets no answer is cut off rather than left to hang: once
// in development a call reached the app and its reply never came back.
const run = (args: string[]) =>
  execFileSync(join(repo, "scripts", "ob"), args, {
    encoding: "utf8",
    timeout: 60000,
  }).trim();
export const ob = (...args: string[]) => run(args);
/** For calls that change nothing, so are safe to send a second time. */
export const obReadOnly = (...args: string[]) => {
  try {
    return run(args);
  } catch {
    return run(args);
  }
};

/** Run JavaScript in the app. The code is an async function body. */
export const ev = <T = unknown>(code: string): T => {
  const wrapped = `(async () => {
    if (app.vault.adapter.basePath !== ${JSON.stringify(vault)}) {
      throw new Error("wrong vault: " + app.vault.adapter.basePath);
    }
    const until = async (fn, ms = 8000) => {
      const end = Date.now() + ms;
      for (;;) {
        const value = await fn();
        if (value) return value;
        if (Date.now() > end) throw new Error("Timed out waiting for " + String(fn));
        await sleep(100);
      }
    };
    const closeModals = async () => {
      for (let i = 0; i < 10 && document.querySelector(".modal"); i++) {
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }),
        );
        await sleep(100);
      }
    };
    const type = (el, value) => {
      el.value = value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const openNote = async (path, mode) => {
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(app.vault.getAbstractFileByPath(path), {
        state: { mode, source: false },
      });
      return leaf.view;
    };
    const embedOf = (view, path, position = "footer") =>
      until(() => {
        const parent = view.getMode() === "preview" ? ".markdown-preview-sizer > .mod-" + position : ".cm-sizer";
        return view.contentEl.querySelector(parent + " > .shelftype-" + position + '[data-path="' + CSS.escape(path) + '"]');
      });
    const panelOf = (view, path) =>
      until(() => view.contentEl.querySelector('.shelftype-panel[data-path="' + CSS.escape(path) + '"]'));
    const activePanel = () => {
      const view = app.workspace.activeLeaf.view;
      return panelOf(view, view.file.path);
    };
    const activeEmbed = () => {
      const view = app.workspace.activeLeaf.view;
      return embedOf(view, view.file.path);
    };
    const result = await (async () => { ${code} })();
    return JSON.stringify(result === undefined ? null : result);
  })()`;
  const out = ob("eval", `code=${wrapped}`);
  // Console output during the eval comes first; the result is the last line.
  const result = out
    .split("\n")
    .reverse()
    .find(line => line.startsWith("=> "));
  if (!result) throw new Error(`eval failed: ${out}`);
  return JSON.parse(result.slice(3)) as T;
};

export const read = (path: string) => readFileSync(join(vault, path), "utf8");
export const frontmatter = (path: string) => {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(read(path));
  if (!match) throw new Error(`${path} has no frontmatter`);
  return parse(match[1]!) as Record<string, unknown> & {
    tags: string[];
    summary?: string;
    addresses?: string[];
  };
};
export const body = (path: string) =>
  read(path).replace(/^---\n[\s\S]*?\n---\n?/, "");
export const sleep = (ms: number) =>
  new Promise(resolve => setTimeout(resolve, ms));
export const waitFor = async (fn: () => unknown, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    try {
      const value = fn();
      if (value) return value;
    } catch {
      // not there yet
    }
    if (Date.now() > end)
      throw new Error("Timed out waiting for " + String(fn));
    await sleep(150);
  }
};
