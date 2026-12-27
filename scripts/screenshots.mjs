#!/usr/bin/env node
// Takes the README's screenshots in docs/images from the test vault. Needs
// the test vault open in Obsidian with Shelftype built into it
// (npm run build:vault). The notes and the broken type it shows exist only
// while it runs, and the workspace is put back after.
//
//   node scripts/screenshots.mjs

/* global app -- The callbacks passed to run() execute in Obsidian, where app is a global. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const vault = join(repo, "vault");
const images = join(repo, "docs", "images");

// The window size screenshots are taken at. A note with its footer needs
// more height; the window can be taller than the screen.
const SIZE = { width: 1200, height: 760 };
const TALL = { ...SIZE, height: 1090 };

const INTERACTIONS = {
  "objects/interactions/2026-12-14 Coffee with Ada.md": {
    date: "2026-12-14",
    title: "Coffee with Ada",
    venue: "in-person",
    participants: ["[[Ada Lovelace]]", "[[Grace Hopper]]"],
    summary:
      "Talked through the Analytical Engine notes. Grace wants to compare them with the first compiler.",
  },
  "objects/interactions/2026-11-30 Planning call.md": {
    date: "2026-11-30",
    title: "Planning call",
    venue: "call",
    participants: ["[[Ada Lovelace]]", "[[Grace Hopper]]"],
    summary: "Planned the December visit.",
  },
};
const OPENED = "objects/interactions/2026-12-14 Coffee with Ada.md";

// A type with mistakes in it, so its type.md lists them.
const BROKEN = {
  name: "book",
  definition: `---
label: Book
folder: objects/books
filename: "{{title}}"
fields:
  - name: title
    required: true
  - name: pages
    type: numbr
  - name: format
    type: select
  - name: sequel
    type: link
    to: novel
---
`,
};

const ob = (...args) =>
  execFileSync(join(repo, "scripts", "ob"), args, {
    encoding: "utf8",
    timeout: 60000,
  }).trimEnd();

/**
 * Runs `fn` in Obsidian with `args`, and returns its result. `fn` sees only
 * its arguments, and its result crosses the CLI as JSON.
 */
function run(fn, ...args) {
  // As in the live tests, nothing runs unless the test vault is the one open.
  const code = `(async () => {
    if (app.vault.adapter.basePath !== ${JSON.stringify(vault)}) {
      throw new Error("wrong vault: " + app.vault.adapter.basePath);
    }
    const value = await (${fn})(...${JSON.stringify(args)});
    return JSON.stringify({ value });
  })()`;
  const out = ob("eval", `code=${code}`);
  // Console output during the eval comes first; the result is the last line.
  const result = out
    .split("\n")
    .reverse()
    .find(line => line.startsWith("=> "));
  if (!result) throw new Error(`obsidian eval gave:\n${out}`);
  return JSON.parse(result.slice(3)).value;
}

// Shared by the callbacks: they are sent as text, so each one defines what
// it needs from this.
const UNTIL = `async (test, what) => {
  for (const end = Date.now() + 15000; Date.now() < end; ) {
    const value = await test();
    if (value) return value;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error("Timed out waiting for " + what);
}`;
const withUntil = body =>
  `async (...args) => { const until = ${UNTIL}; return (${body})(until, ...args); }`;

function resize(size) {
  run(size => {
    const remote = window.electron?.remote ?? require("@electron/remote");
    remote.getCurrentWindow().setContentSize(size.width, size.height);
    // Hide the editor's caret.
    if (!document.querySelector(".modal")) document.activeElement?.blur();
  }, size);
}

function shoot(name, size = SIZE) {
  resize(size);
  // Keep the pointer from hovering anything.
  ob(
    "dev:cdp",
    "method=Input.dispatchMouseEvent",
    `params=${JSON.stringify({ type: "mouseMoved", x: 1, y: size.height - 1 })}`,
  );
  // Let layout, fonts and Dataview settle.
  execFileSync("sleep", ["1"]);
  const path = join(images, `${name}.png`);
  ob("dev:screenshot", `path=${path}`);
  console.log(`wrote ${path}`);
}

const seeded = [...Object.keys(INTERACTIONS), `_meta/types/${BROKEN.name}`].map(
  path => join(vault, path),
);

const taken = seeded.filter(path => existsSync(path));
if (taken.length > 0) {
  throw new Error(
    `The screenshots would replace ${taken.join(", ")}. Move them aside first.`,
  );
}
mkdirSync(images, { recursive: true });

const saved = run(() => {
  const remote = window.electron?.remote ?? require("@electron/remote");
  const win = remote.getCurrentWindow();
  const before = {
    bounds: win.getBounds(),
    layout: app.workspace.getLayout(),
  };
  app.workspace.leftSplit.collapse();
  app.workspace.rightSplit.collapse();
  // Obsidian's own properties block repeats the panel's tags; leave it out
  // of the pictures without changing the vault's settings.
  const style = document.createElement("style");
  style.id = "shelftype-screenshots";
  style.textContent =
    ".markdown-source-view .metadata-container { display: none !important; }";
  document.head.append(style);
  return before;
});

try {
  for (const [path, values] of Object.entries(INTERACTIONS)) {
    run(
      withUntil(async (until, values, path) => {
        const { registry, api } = app.plugins.plugins.shelftype;
        await until(() => registry.get("interaction"), "the interaction type");
        await api.createObject("interaction", { values, open: false });
        await until(
          () => app.metadataCache.getCache(path)?.frontmatter?.title,
          path,
        );
      }),
      values,
      path,
    );
  }

  // The creation form, partly filled in.
  run(
    withUntil(async until => {
      const plugin = app.plugins.plugins.shelftype;
      const form = plugin.openCreateForm(plugin.registry.get("interaction"), {
        title: "Lunch with Grace",
        date: "2026-12-18",
        participants: ["[[Grace Hopper]]"],
        venue: "in-person",
      });
      form.open();
      window.shelftypeScreenshotForm = form;
      await until(
        () => document.querySelector(".modal.shelftype-form"),
        "the form",
      );
    }),
  );
  shoot("form");
  run(() => {
    window.shelftypeScreenshotForm.close();
    delete window.shelftypeScreenshotForm;
  });

  // A typed note: the fields panel above the text, the footer below it.
  run(
    withUntil(async (until, path) => {
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(app.vault.getFileByPath(path), {
        state: { mode: "source", source: false },
      });
      await until(
        () => leaf.view.contentEl.querySelector(".shelftype-footer table"),
        "the footer's table",
      );
    }),
    OPENED,
  );
  shoot("fields-panel", TALL);

  // The problems in a type definition, listed at the top of its type.md.
  const folder = join(vault, "_meta", "types", BROKEN.name);
  mkdirSync(folder);
  writeFileSync(join(folder, "type.md"), BROKEN.definition);
  run(
    withUntil(async (until, folder) => {
      const { registry } = app.plugins.plugins.shelftype;
      await until(
        () => [...registry.problems.keys()].some(k => k.startsWith(folder)),
        "the problems in " + folder,
      );
      const path = folder + "/type.md";
      const file = await until(() => app.vault.getFileByPath(path), path);
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(file, { state: { mode: "source", source: true } });
      await until(
        () => leaf.view.contentEl.querySelector(".shelftype-problem-banner"),
        "the problem banner",
      );
      // The notice about new problems comes once writes pause.
      await until(
        () => document.querySelector(".shelftype-problem-notice"),
        "the notice about new problems",
      );
      document.querySelectorAll(".notice").forEach(el => el.remove());
    }),
    `_meta/types/${BROKEN.name}`,
  );
  shoot("problems");
} finally {
  for (const path of seeded) rmSync(path, { recursive: true, force: true });
  run(async saved => {
    window.shelftypeScreenshotForm?.close();
    delete window.shelftypeScreenshotForm;
    document.getElementById("shelftype-screenshots")?.remove();
    document.querySelectorAll(".notice").forEach(el => el.remove());
    await app.workspace.changeLayout(saved.layout);
    const remote = window.electron?.remote ?? require("@electron/remote");
    remote.getCurrentWindow().setBounds(saved.bounds);
  }, saved);
}
