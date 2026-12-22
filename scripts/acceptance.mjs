// The acceptance test from docs/ideas/initial-implementation.md, run against
// the test vault in a live Obsidian through the Obsidian CLI.
//
// Before running: `npm run vault:setup`, `npm run build:vault`, and open
// vault/ as a vault in Obsidian with community plugins enabled.
//
// Everything goes through scripts/ob, which addresses the test vault by ID,
// and every piece of JavaScript sent to the app first checks which vault it
// landed in. Notes the test creates are deleted again at the end.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = realpathSync(join(dirname(fileURLToPath(import.meta.url)), ".."));
const vault = join(repo, "vault");
const verbose = process.argv.includes("--verbose");

// A CLI call that gets no answer is cut off rather than left to hang: once
// in development a call reached the app and its reply never came back.
const run = args =>
  execFileSync(join(repo, "scripts", "ob"), args, {
    encoding: "utf8",
    timeout: 60000,
  }).trim();
const ob = (...args) => run(args);
/** For calls that change nothing, so are safe to send a second time. */
const obReadOnly = (...args) => {
  try {
    return run(args);
  } catch {
    return run(args);
  }
};

/** Run JavaScript in the app. The code is an async function body. */
const ev = code => {
  const wrapped = `(async () => {
    if (app.vault.adapter.basePath !== ${JSON.stringify(vault)}) {
      throw new Error("wrong vault: " + app.vault.adapter.basePath);
    }
    const until = async (fn, ms = 8000) => {
      const end = Date.now() + ms;
      for (;;) {
        const value = await fn();
        if (value) return value;
        if (Date.now() > end) return value;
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
  const result = out.split("\n").findLast(line => line.startsWith("=> "));
  if (!result) throw new Error(`eval failed: ${out}`);
  return JSON.parse(result.slice(3));
};

const read = path => readFileSync(join(vault, path), "utf8");
const frontmatter = path => {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(read(path));
  if (!match) throw new Error(`${path} has no frontmatter`);
  return parse(match[1]);
};
const body = path => read(path).replace(/^---\n[\s\S]*?\n---\n?/, "");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const waitFor = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    try {
      const value = fn();
      if (value) return value;
    } catch {
      // not there yet
    }
    if (Date.now() > end) return false;
    await sleep(150);
  }
};

let failures = 0;
let section = "";
const group = name => {
  section = name;
  console.log(`\n${name}`);
};
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}`);
  if ((!ok || verbose) && detail !== undefined) {
    console.log(
      `        ${(typeof detail === "string" ? detail : JSON.stringify(detail, null, 2)).replace(/\n/g, "\n        ")}`,
    );
  }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const expectEqual = (name, actual, expected) =>
  check(name, same(actual, expected), { actual, expected });

// Notes the test creates. Dates are fixed so period links are predictable.
const PEOPLE = "objects/people";
const INTERACTIONS = "objects/interactions";
const DAILY = "objects/daily";
const created = [
  `${PEOPLE}/Cli Person.md`,
  `${PEOPLE}/Form Person.md`,
  `${PEOPLE}/Untitled.md`,
  `${INTERACTIONS}/2026-12-03 1-1 Cli Person.md`,
  `${INTERACTIONS}/2026-12-04 Form meeting.md`,
  `${DAILY}/2026-12-03.md`,
  `${DAILY}/2026-12-05.md`,
  `${DAILY}/2026-12-07.md`,
  `${DAILY}/2026-12-08.md`,
  `objects/weekly/2026-W51.md`,
];
const seeds = [
  `${DAILY}/2026-12-01.md`,
  `${PEOPLE}/Ada Lovelace.md`,
  "objects/weekly/2026-W49.md",
];
const seedContent = Object.fromEntries(seeds.map(p => [p, read(p)]));

const cleanup = () =>
  ev(`
    await closeModals();
    for (const path of ${JSON.stringify(created)}) {
      const file = app.vault.getAbstractFileByPath(path);
      if (file) await app.vault.delete(file);
    }
    for (const [path, content] of Object.entries(${JSON.stringify(seedContent)})) {
      const file = app.vault.getAbstractFileByPath(path);
      if (file && (await app.vault.read(file)) !== content) {
        await app.vault.modify(file, content);
      }
    }
    for (const path of ["objects/gadgets", "_meta/types/gadget", "_meta/types/gizmo", "objects/books", "_meta/types/book", "objects/recipes", "_meta/types/recipe", "_meta/types/loose.md"]) {
      const folder = app.vault.getAbstractFileByPath(path);
      if (folder) await app.vault.delete(folder, true);
    }
    await sleep(300);
  `);

const main = async () => {
  group("Setup");
  expectEqual(
    "the CLI reaches the test vault",
    ev(`return app.vault.adapter.basePath`),
    vault,
  );
  check(
    "Shelftype and Templater are enabled",
    ev(
      `return ["shelftype", "templater-obsidian", "periodic-notes"].every(id => app.plugins.enabledPlugins.has(id))`,
    ),
  );
  // The vault's window is usually behind others while this runs, and a
  // background window's timers are slowed to as little as one a minute.
  ev(`
    const remote = window.electron?.remote ?? require("@electron/remote");
    remote.getCurrentWindow().webContents.setBackgroundThrottling(false);
  `);
  cleanup();
  ob("plugin:reload", "id=shelftype");
  check(
    "the plugin loads its types",
    ev(
      `return await until(() => app.plugins.plugins.shelftype?.registry.all().length >= 3)`,
    ),
  );
  ob("dev:errors", "clear");

  // ---------------------------------------------------------------------
  group("Bases link suggestions");
  const savedBase = `filters: '!file.inFolder("_meta")'
views:
  - type: table
    name: Circles
    filters: file.hasTag("circle")
    sort: [{property: file.basename, direction: DESC}]
  - type: table
    name: First
    filters: file.hasTag("circle")
    limit: 1
`;
  const suggestions = ev(`
    const plugin = app.plugins.plugins.shelftype;
    const leaf = app.workspace.getMostRecentLeaf();
    const toolbars = () => leaf.containerEl.querySelectorAll(".bases-toolbar").length;
    const before = toolbars();
    const paths = async (field, file) => (await plugin.host.linkCandidates(field, file)).map(f => f.path);
    const item = name => plugin.registry.get("person").fields.find(f => f.name === name).of;
    const files = [];
    try {
      for (const [path, tag] of [["Zebra.md", "circle"], ["Alpha.md", "circle"], ["_meta/Hidden.md", "circle"], ["Campaign.md", "outreach"]]) {
        files.push(await app.vault.create(path, "---\\ntags: [" + tag + "]\\n---\\n"));
      }
      const base = await app.vault.create("Pick.base", ${JSON.stringify(savedBase)});
      files.push(base);
      await until(() => files.slice(0, 4).every(f => app.metadataCache.getFileCache(f)?.frontmatter));
      const named = {type:"link", query:{base:base.path, view:"Circles"}};
      const person = plugin.registry.get("person");
      const modal = plugin.openCreateForm({
        ...person, form: ["circle"],
        fields: [{ ...named, name: "circle", label: "Circle" }],
      });
      let dropdown;
      try {
        const input = modal.contentEl.querySelector("input");
        input.focus();
        type(input, "a");
        await until(() => document.querySelectorAll(".suggestion-item").length === 2);
        dropdown = [...document.querySelectorAll(".suggestion-item")].map(el => el.textContent);
      } finally {
        modal.close();
      }
      const broken = await app.vault.create("Broken.base",
        "formulas: {r2: 'bad('}\\n" + ${JSON.stringify(savedBase)});
      files.push(broken);
      const rejects = async (query, message) => {
        try { await paths({type: "link", query}); }
        catch (error) { return error.message.includes(message); }
        return false;
      };
      const formulas = {r2: "bad("};
      const sort = [{property: "formula.r2", direction: "ASC"}];
      return {
        unregistered: !plugin.registry.get("circle") && !plugin.registry.get("outreach"),
        circles: await paths(item("circles")),
        outreaches: await paths(item("outreaches")),
        named: await paths(named),
        dropdown,
        unknown: await paths({...named, to:"circle"}),
        intersection: await paths({...named, to:"person"}),
        first: await paths({query:{base:base.path, view:"First"}}),
        current: await paths({query:{filters:"file.path == this.file.path"}}, files[0]),
        invalid: await rejects({filters:"bad("}, "parse"),
        formula: await rejects({formulas, filters:"formula.r2 > 2"}, "r2"),
        negated: await rejects({formulas, filters:{not:["formula.r2 > 2"]}}, "r2"),
        sorted: await rejects({formulas, sort}, "r2"),
        missing: await rejects({sort}, "formula.r2"),
        saved: await rejects({base:broken.path, view:"Circles"}, "r2"),
        addedToolbars: toolbars() - before,
      };
    } finally {
      for (const file of files) await app.vault.delete(file);
    }
  `);
  expectEqual(
    "link lists and single links use native filters and ordering",
    suggestions,
    {
      unregistered: true,
      circles: ["Alpha.md", "Zebra.md"],
      outreaches: ["Campaign.md"],
      named: ["Zebra.md", "Alpha.md"],
      dropdown: ["Zebra", "Alpha"],
      unknown: [],
      intersection: [],
      first: ["Alpha.md"],
      current: ["Zebra.md"],
      invalid: true,
      formula: true,
      negated: true,
      sorted: true,
      missing: true,
      saved: true,
      addedToolbars: 0,
    },
  );

  group("CLI: help and discovery");
  const help = obReadOnly("help");
  for (const command of [
    "shelftype",
    "shelftype:types",
    "shelftype:describe",
    "shelftype:new-type",
    "shelftype:check",
    "shelftype:docs",
    "shelftype:new:person",
    "shelftype:new:interaction",
    "shelftype:new:daily",
  ]) {
    const line = help
      .split("\n")
      .find(
        l =>
          l.trim().startsWith(`${command} `) ||
          l.trim().startsWith(`${command}[`),
      );
    check(
      `obsidian help lists ${command} with a description`,
      !!line && /\[Shelftype\]: \S+/.test(line),
      line,
    );
  }
  const personHelp = obReadOnly("help", "shelftype:new:person");
  check(
    "help for shelftype:new:person shows its fields as flags",
    [
      "first_name=<text>",
      "(required)",
      "birthday=<YYYY-MM-DD>",
      "emails=",
      "phone_numbers=",
    ].every(s => personHelp.includes(s)),
    personHelp,
  );
  const types = JSON.parse(obReadOnly("shelftype:types", "format=json"));
  check(
    "shelftype:types format=json lists person, interaction and daily",
    ["person", "interaction", "daily"].every(n =>
      types.some(t => t.name === n),
    ),
    types.map(t => t.name),
  );
  const interaction = JSON.parse(
    obReadOnly("shelftype:describe", "type=interaction", "format=json"),
  );
  expectEqual(
    "shelftype:describe gives an agent the interaction fields",
    interaction.fields.map(f => `${f.name}:${f.type}`),
    [
      "event-id:text",
      "date:date",
      "title:text",
      "venue:select",
      "summary:textarea",
      "participants:list",
    ],
  );
  check(
    "describe gives option values, link targets and the create command",
    same(interaction.fields[3].options, [
      "google-meet",
      "zoom",
      "in-person",
      "call",
    ]) &&
      interaction.fields[5].of.to === "person" &&
      interaction.create.command === "shelftype:new:interaction",
    interaction,
  );
  const describeText = obReadOnly("shelftype:describe", "type=person");
  check(
    "shelftype:describe in text names the folder, tags and an example",
    [
      "Folder: objects/people",
      "New notes get tags: inbox, person",
      "obsidian shelftype:new:person",
    ].every(s => describeText.includes(s)),
    describeText,
  );

  // ---------------------------------------------------------------------
  group("CLI: create with every field prefilled, no modal");
  let out = ob(
    "shelftype:new:person",
    "first_name=Cli",
    "last_name=Person",
    "birthday=1990-01-02",
    'phone_numbers=[{"type":"mobile","number":"555-0100"}]',
    'addresses=["1 Main St, Springfield"]',
    "company=Acme",
    "emails=cli@example.com,cli2@example.com",
    "facebook=fb",
    "github=gh",
    "image=cli.png",
    "job_title=Tester",
    "linkedin=li",
    "location=Earth",
    "twitter=tw",
    "circles=Friends,Family",
    "outreaches=Autumn drive",
    "websites=https://example.com",
  );
  expectEqual("person: prints the new path", out, `${PEOPLE}/Cli Person.md`);
  expectEqual(
    "person: frontmatter and tags",
    frontmatter(`${PEOPLE}/Cli Person.md`),
    {
      tags: ["inbox", "person"],
      first_name: "Cli",
      last_name: "Person",
      birthday: "1990-01-02",
      phone_numbers: [{ type: "mobile", number: "555-0100" }],
      addresses: ["1 Main St, Springfield"],
      company: "Acme",
      emails: ["cli@example.com", "cli2@example.com"],
      facebook: "fb",
      github: "gh",
      image: "cli.png",
      job_title: "Tester",
      linkedin: "li",
      location: "Earth",
      twitter: "tw",
      circles: ["[[Friends]]", "[[Family]]"],
      outreaches: ["[[Autumn drive]]"],
      websites: ["https://example.com"],
    },
  );

  out = ob(
    "shelftype:new:interaction",
    "event-id=evt_123",
    "date=2026-12-03",
    "title=1:1 Cli Person",
    "venue=google-meet",
    "summary=Talked about types",
    "participants=Cli Person,Ada Lovelace",
  );
  const cliInteraction = `${INTERACTIONS}/2026-12-03 1-1 Cli Person.md`;
  expectEqual("interaction: prints the new path", out, cliInteraction);
  expectEqual(
    "interaction: frontmatter and tags, in the vault's key order",
    Object.entries(frontmatter(cliInteraction)),
    [
      ["event-id", "evt_123"],
      ["date", "2026-12-03"],
      ["title", "1:1 Cli Person"],
      ["venue", "google-meet"],
      ["summary", "Talked about types"],
      ["tags", ["inbox", "interaction"]],
      ["participants", ["[[Cli Person]]", "[[Ada Lovelace]]"]],
    ],
  );
  expectEqual(
    "interaction: body template",
    body(cliInteraction).trim(),
    "# Notes",
  );

  out = ob("shelftype:new:daily", "date=2026-12-03");
  expectEqual("daily: prints the new path", out, `${DAILY}/2026-12-03.md`);
  await waitFor(() => !read(`${DAILY}/2026-12-03.md`).includes("<%"));
  const week = ev(`return window.moment("2026-12-03").format("gggg-[W]ww")`);
  expectEqual(
    "daily: frontmatter, tags and period links",
    Object.entries(frontmatter(`${DAILY}/2026-12-03.md`)),
    [
      ["date", "2026-12-03"],
      ["tags", ["daily"]],
      ["previous", "[[2026-12-01]]"],
      ["week", `[[${week}]]`],
    ],
  );
  check(
    "no modal was opened by the CLI",
    ev(`return document.querySelectorAll(".modal").length`) === 0,
  );
  check(
    "bad input is refused with a message naming the field",
    obReadOnly(
      "shelftype:new:interaction",
      "title=x",
      "venue=skype",
    ).startsWith(
      "Error: venue: expected one of google-meet, zoom, in-person, call",
    ),
  );

  // ---------------------------------------------------------------------
  group("App: create from a command, through a form");
  let form = ev(`
    app.commands.executeCommandById("shelftype:new-person");
    const modal = await until(() => document.querySelector(".modal.shelftype-form"));
    const labels = [...modal.querySelectorAll("[data-field] .shelftype-field-label")].map(e => e.innerText);
    type(modal.querySelector('[data-field="first_name"] input'), "Form");
    type(modal.querySelector('[data-field="last_name"] input'), "Person");
    modal.querySelector(".shelftype-form-submit").click();
    await until(() => !document.querySelector(".modal.shelftype-form"));
    await until(() => app.workspace.getActiveFile()?.path === "${PEOPLE}/Form Person.md");
    return { title: modal.querySelector(".modal-title").innerText, labels, active: app.workspace.getActiveFile()?.path };
  `);
  expectEqual(
    "person: the form asks for first and last name",
    [form.title, ...form.labels],
    ["New person", "First name *", "Last name *"],
  );
  expectEqual(
    "person: the new note is opened",
    form.active,
    `${PEOPLE}/Form Person.md`,
  );
  expectEqual(
    "person: path, frontmatter and tags",
    frontmatter(`${PEOPLE}/Form Person.md`),
    {
      tags: ["inbox", "person"],
      first_name: "Form",
      last_name: "Person",
    },
  );
  check(
    "person: the form refuses to submit without a required field",
    ev(`
      app.commands.executeCommandById("shelftype:new-person");
      const modal = await until(() => document.querySelector(".modal.shelftype-form"));
      type(modal.querySelector('[data-field="first_name"] input'), "Only");
      modal.querySelector(".shelftype-form-submit").click();
      const error = await until(() => modal.querySelector(".shelftype-form-error").innerText);
      await closeModals();
      return error;
    `) === "Last name is required",
  );

  form = ev(`
    app.commands.executeCommandById("shelftype:new-interaction");
    const modal = await until(() => document.querySelector(".modal.shelftype-form"));
    const labels = [...modal.querySelectorAll("[data-field] .shelftype-field-label")].map(e => e.innerText);
    const field = name => modal.querySelector('[data-field="' + name + '"]');
    type(field("title").querySelector("input"), "Form meeting");
    type(field("date").querySelector("input"), "2026-12-04");
    for (const name of ["Ada Lovelace", "Form Person"]) {
      type(field("participants").querySelector("input"), name);
      field("participants").querySelector(".shelftype-link-add").click();
    }
    const pills = [...field("participants").querySelectorAll(".shelftype-link-pill a")].map(a => a.innerText + (a.classList.contains("is-unresolved") ? " (unresolved)" : ""));
    const venues = [...field("venue").querySelectorAll("option")].map(o => o.value + "=" + o.innerText);
    type(field("venue").querySelector("select"), "zoom");
    type(field("summary").querySelector("textarea"), "From the form");
    modal.querySelector(".shelftype-form-submit").click();
    await until(() => !document.querySelector(".modal.shelftype-form"));
    await closeModals();
    return { labels, venues, pills, active: app.workspace.getActiveFile()?.path };
  `);
  expectEqual(
    "interaction: added participants show as link pills",
    form.pills,
    ["Ada Lovelace", "Form Person"],
  );
  const formInteraction = `${INTERACTIONS}/2026-12-04 Form meeting.md`;
  expectEqual("interaction: the form's fields", form.labels, [
    "Title *",
    "Date *",
    "Participants",
    "Venue",
    "Summary",
  ]);
  expectEqual("interaction: the venue choices", form.venues, [
    "=",
    "google-meet=Google Meet",
    "zoom=Zoom",
    "in-person=In Person",
    "call=Call",
  ]);
  expectEqual(
    "interaction: the new note is opened",
    form.active,
    formInteraction,
  );
  expectEqual(
    "interaction: path, frontmatter and tags",
    frontmatter(formInteraction),
    {
      date: "2026-12-04",
      title: "Form meeting",
      venue: "zoom",
      summary: "From the form",
      tags: ["inbox", "interaction"],
      participants: ["[[Ada Lovelace]]", "[[Form Person]]"],
    },
  );

  form = ev(`
    app.commands.executeCommandById("shelftype:new-daily");
    const modal = await until(() => document.querySelector(".modal.shelftype-form"));
    const labels = [...modal.querySelectorAll("[data-field] .shelftype-field-label")].map(e => e.innerText);
    const today = modal.querySelector('[data-field="date"] input').value;
    type(modal.querySelector('[data-field="date"] input'), "2026-12-08");
    modal.querySelector(".shelftype-form-submit").click();
    await until(() => !document.querySelector(".modal.shelftype-form"));
    await closeModals();
    return { labels, today, expectedToday: window.moment().format("YYYY-MM-DD"), active: app.workspace.getActiveFile()?.path };
  `);
  expectEqual(
    "daily: the form asks for a date, defaulting to today",
    [form.labels, form.today],
    [["Date *"], form.expectedToday],
  );
  expectEqual(
    "daily: the new note is opened",
    form.active,
    `${DAILY}/2026-12-08.md`,
  );
  await waitFor(() => !read(`${DAILY}/2026-12-08.md`).includes("<%"));
  expectEqual(
    "daily: path, frontmatter, tags and period links",
    frontmatter(`${DAILY}/2026-12-08.md`),
    {
      date: "2026-12-08",
      tags: ["daily"],
      previous: "[[2026-12-03]]",
      week: `[[${ev(`return window.moment("2026-12-08").format("gggg-[W]ww")`)}]]`,
    },
  );

  // ---------------------------------------------------------------------
  group("Embedded content and the fields panel");
  for (const mode of ["source", "preview"]) {
    const label = mode === "source" ? "editor" : "reading view";
    const embed = ev(`
      const view = await openNote("${PEOPLE}/Ada Lovelace.md", "${mode}");
      const el = await embedOf(view, "${PEOPLE}/Ada Lovelace.md");
      await until(() => el.querySelector(".dataview"));
      return el && {
        mode: view.getMode(),
        count: view.contentEl.querySelectorAll(".shelftype-embed").length,
        sections: [...el.querySelectorAll(".shelftype-embed-section")].map(s => s.dataset.type),
        headings: [...el.querySelectorAll("h1,h2")].map(h => h.innerText),
        fields: el.querySelectorAll("[data-field], input").length,
        dataview: !!el.querySelector(".dataview"),
        // Still there, and taking up room, after the view has settled.
        visible: await (async () => {
          await sleep(2000);
          const now = await embedOf(view, "${PEOPLE}/Ada Lovelace.md");
          return !!now && now.isConnected && now.offsetHeight > 100 && now.offsetWidth > 100;
        })(),
      };
    `);
    expectEqual(
      `person (${label}): the footer is shown once, with its query and no fields`,
      embed,
      {
        mode,
        count: 1,
        sections: ["person"],
        headings: ["Interactions"],
        fields: 0,
        dataview: true,
        visible: true,
      },
    );
    const panel = ev(`
      const view = await openNote("${PEOPLE}/Ada Lovelace.md", "${mode}");
      const el = await panelOf(view, "${PEOPLE}/Ada Lovelace.md");
      if (!el) return null;
      if (el.classList.contains("is-collapsed")) el.querySelector(".shelftype-panel-heading").click();
      const properties = view.contentEl.querySelector(".metadata-container");
      if (properties.classList.contains("is-collapsed")) properties.querySelector(".metadata-properties-heading").click();
      await sleep(1500);
      const now = await panelOf(view, "${PEOPLE}/Ada Lovelace.md");
      const shown = e => e.offsetHeight > 0;
      const rows = [...now.querySelectorAll("[data-field]")];
      return {
        count: view.contentEl.querySelectorAll(".shelftype-panel").length,
        heading: now.querySelector(".shelftype-panel-heading").innerText.trim(),
        all: rows.length,
        shown: rows.filter(shown).map(r => r.dataset.field),
        labels: rows.filter(shown).map(r => r.querySelector(".shelftype-field-label").innerText),
        values: rows.filter(shown).flatMap(r => [...r.querySelectorAll("input")].map(i => i.value)),
        toggle: now.querySelector(".shelftype-empty-toggle").innerText,
        whereThePropertiesAre: now.nextElementSibling === properties,
        native: [...properties.querySelectorAll(".metadata-property")].filter(shown).map(r => r.dataset.propertyKey),
        hidden: [...properties.querySelectorAll(".metadata-property")].filter(r => !shown(r)).map(r => r.dataset.propertyKey),
      };
    `);
    expectEqual(
      `person (${label}): the panel shows the type's fields where the properties are`,
      panel,
      {
        count: 1,
        heading: "Person",
        all: 17,
        shown: ["first_name", "last_name", "emails"],
        labels: ["First name *", "Last name *", "Emails"],
        values: ["Ada", "Lovelace", "ada@example.com"],
        toggle: "Show 14 empty fields",
        whereThePropertiesAre: true,
        native: ["tags"],
        hidden: ["first_name", "last_name", "emails"],
      },
    );
  }
  check(
    "person: the embed's query finds the interaction created from the form",
    ev(`
      const view = await openNote("${PEOPLE}/Ada Lovelace.md", "preview");
      const el = await embedOf(view, "${PEOPLE}/Ada Lovelace.md");
      return await until(() => el.innerText.includes("2026-12-04 Form meeting"));
    `),
  );
  ev(`
    const view = await openNote("${PEOPLE}/Ada Lovelace.md", "source");
    const el = await panelOf(view, "${PEOPLE}/Ada Lovelace.md");
    el.querySelector(".shelftype-empty-toggle").click();
    type(el.querySelector('[data-field="first_name"] input'), "Augusta Ada");
    el.querySelector('[data-field="emails"] .shelftype-list-add').click();
    const emails = el.querySelectorAll('[data-field="emails"] input');
    type(emails[emails.length - 1], "countess@example.com");
    el.querySelector('[data-field="addresses"] .shelftype-list-add').click();
    type(el.querySelector('[data-field="addresses"] input'), "12 St James's Square");
  `);
  await waitFor(
    () => frontmatter(`${PEOPLE}/Ada Lovelace.md`).addresses?.length === 1,
  );
  expectEqual(
    "person: text and list fields in the panel write to frontmatter",
    frontmatter(`${PEOPLE}/Ada Lovelace.md`),
    {
      tags: ["person"],
      first_name: "Augusta Ada",
      last_name: "Lovelace",
      emails: ["ada@example.com", "countess@example.com"],
      addresses: ["12 St James's Square"],
    },
  );
  expectEqual(
    "person: hiding empty fields keeps the newly filled address visible",
    ev(`
      const el = await activePanel();
      const toggle = el.querySelector(".shelftype-empty-toggle");
      toggle.click();
      return {
        visible: el.querySelector('[data-field="addresses"]').offsetHeight > 0,
        toggle: toggle.innerText,
      };
    `),
    { visible: true, toggle: "Show 13 empty fields" },
  );
  check(
    "person: the panel follows a change made to frontmatter elsewhere",
    ev(`
      const file = app.vault.getAbstractFileByPath("${PEOPLE}/Ada Lovelace.md");
      await app.fileManager.processFrontMatter(file, fm => { fm.last_name = "King"; });
      const input = (await activePanel()).querySelector('[data-field="last_name"] input');
      return await until(() => input.value === "King");
    `),
  );

  const linkPanel = ev(`
    const path = "${formInteraction}";
    const view = await openNote(path, "source");
    const el = await panelOf(view, path);
    const field = () => el.querySelector('[data-field="participants"]');
    const pills = () => [...field().querySelectorAll(".shelftype-link-pill a")].map(a => a.innerText);
    const fm = () => app.metadataCache.getFileCache(app.vault.getAbstractFileByPath(path))?.frontmatter?.participants ?? [];
    field().querySelector('[aria-label="Remove Form Person"]').click();
    const removed = await until(() => fm().length === 1 && fm());
    const input = field().querySelector("input");
    type(input, "Form Person");
    const enabled = !field().querySelector(".shelftype-link-add").disabled;
    field().querySelector(".shelftype-link-add").click();
    const added = await until(() => fm().length === 2 && fm());
    const shown = pills();
    field().querySelector(".shelftype-link-pill a").click();
    const opened = await until(() => app.workspace.getActiveFile()?.path === "${PEOPLE}/Ada Lovelace.md");
    return { removed, enabled, added, shown, cleared: input.value, opened };
  `);
  expectEqual(
    "interaction: the panel's link pills remove, add and open notes",
    linkPanel,
    {
      removed: ["[[Ada Lovelace]]"],
      enabled: true,
      added: ["[[Ada Lovelace]]", "[[Form Person]]"],
      shown: ["Ada Lovelace", "Form Person"],
      cleared: "",
      opened: true,
    },
  );

  const interactionEmbed = ev(`
    const view = await openNote("${cliInteraction}", "preview");
    const el = await embedOf(view, "${cliInteraction}");
    const panel = await panelOf(view, "${cliInteraction}");
    await until(() => el.innerText.includes("2026-12-04 Form meeting"));
    return {
      headings: [...el.querySelectorAll("h2")].map(h => h.innerText),
      summary: panel.querySelector('[data-field="summary"] textarea')?.value,
      button: panel.querySelector("button.shelftype-action")?.innerText,
      disabled: panel.querySelector("button.shelftype-action")?.disabled,
      inFooter: el.querySelectorAll("button.shelftype-action, textarea").length,
      related: el.innerText.includes("2026-12-04 Form meeting"),
    };
  `);
  expectEqual(
    "interaction: the panel has the summary and the action, the footer the query",
    interactionEmbed,
    {
      headings: ["Recent Interactions"],
      summary: "Talked about types",
      button: "Remove from inbox",
      disabled: false,
      inFooter: 0,
      related: true,
    },
  );
  ev(`
    const el = await activePanel();
    type(el.querySelector('[data-field="summary"] textarea'), "Talked about types\\nand widgets");
  `);
  await waitFor(() => frontmatter(cliInteraction).summary.includes("widgets"));
  expectEqual(
    "interaction: the summary field writes to frontmatter",
    frontmatter(cliInteraction).summary,
    "Talked about types\nand widgets",
  );

  group('The "Remove from inbox" action');
  ev(
    `document.querySelector(".workspace-leaf.mod-active .shelftype-panel button.shelftype-action").click();`,
  );
  await waitFor(() => !frontmatter(cliInteraction).tags.includes("inbox"));
  expectEqual(
    "clicking it removes the inbox tag and keeps the type tag",
    frontmatter(cliInteraction).tags,
    ["interaction"],
  );
  check(
    "the button is disabled once the note is out of the inbox",
    ev(
      `return await until(() => document.querySelector(".workspace-leaf.mod-active .shelftype-panel button.shelftype-action").disabled)`,
    ),
  );
  check(
    "the rest of the note is untouched",
    frontmatter(cliInteraction).title === "1:1 Cli Person" &&
      body(cliInteraction).trim() === "# Notes",
  );

  // ---------------------------------------------------------------------
  group("Apply on create: an empty note in a type's folder");
  // 2026-12-05 sits between 12-03 and 12-08, so it gets both neighbours.
  ev(`await app.vault.create("${DAILY}/2026-12-05.md", "");`);
  const applied = `${DAILY}/2026-12-05.md`;
  await waitFor(
    () =>
      read(applied).includes("Written on a") && !read(applied).includes("<%"),
  );
  expectEqual(
    "daily: frontmatter with previous, next and week set",
    Object.entries(frontmatter(applied)),
    [
      ["date", "2026-12-05"],
      ["tags", ["daily"]],
      ["previous", "[[2026-12-03]]"],
      ["next", "[[2026-12-08]]"],
      ["week", `[[${week}]]`],
    ],
  );
  check(
    "daily: the body is the daily template with its placeholders filled",
    [
      "# Daily Planning: 2026-12-05",
      "## Mood",
      "### Breakfast",
      "## Goals",
      "## Review",
      "```gEvent\ndate: 2026-12-05\ntype: day",
    ].every(s => body(applied).includes(s)),
    body(applied),
  );
  await waitFor(
    () => frontmatter(`${DAILY}/2026-12-03.md`).next === "[[2026-12-05]]",
  );
  expectEqual(
    "daily: next is set on the previous day's note",
    frontmatter(`${DAILY}/2026-12-03.md`).next,
    "[[2026-12-05]]",
  );
  expectEqual(
    "daily: previous is set on the following day's note",
    frontmatter(`${DAILY}/2026-12-08.md`).previous,
    "[[2026-12-05]]",
  );

  // A file written straight to disk, as an agent or a sync client would.
  writeFileSync(join(vault, DAILY, "2026-12-07.md"), "");
  const onDisk = `${DAILY}/2026-12-07.md`;
  await waitFor(
    () => read(onDisk).includes("Written on a") && !read(onDisk).includes("<%"),
    15000,
  );
  expectEqual(
    "daily: an empty file written to disk is filled in too",
    [frontmatter(onDisk).previous, frontmatter(onDisk).next],
    ["[[2026-12-05]]", "[[2026-12-08]]"],
  );

  ev(`await app.vault.create("${PEOPLE}/Untitled.md", "");`);
  await waitFor(() => read(`${PEOPLE}/Untitled.md`).includes("person"));
  expectEqual(
    "person: an empty note in objects/people gets the person tags",
    frontmatter(`${PEOPLE}/Untitled.md`),
    { tags: ["inbox", "person"] },
  );

  ev(
    `await app.vault.create("${INTERACTIONS}/keep.md", "already has content");`,
  );
  await sleep(1500);
  expectEqual(
    "a new note that already has content is left alone",
    read(`${INTERACTIONS}/keep.md`),
    "already has content",
  );
  ev(
    `await app.vault.delete(app.vault.getAbstractFileByPath("${INTERACTIONS}/keep.md"));`,
  );

  // ---------------------------------------------------------------------
  group("Templater");
  const weekday = ev(`return window.moment().format("dddd")`);
  check(
    "daily: the Templater tags in the body were rendered by Templater",
    body(applied).includes(`Written on a ${weekday}.`) &&
      !body(applied).includes("<%") &&
      !body(applied).includes("%>"),
    body(applied).split("\n").slice(-4).join("\n"),
  );
  check(
    "daily: Shelftype's values were fixed before Templater ran",
    frontmatter(applied).date === "2026-12-05" &&
      body(applied).includes("# Daily Planning: 2026-12-05"),
  );
  out = ob("shelftype:new:weekly", "date=2026-12-16");
  const weekly = out;
  await waitFor(
    () => existsSync(join(vault, weekly)) && !read(weekly).includes("<%"),
  );
  check(
    "weekly: a Templater tag inside a code block is rendered as well",
    new RegExp("```gEvent\\ntype: week\\ndate: \\d{4}-\\d{2}-\\d{2}\\n").test(
      body(weekly),
    ),
    body(weekly),
  );
  if (!created.includes(weekly)) created.push(weekly);

  // ---------------------------------------------------------------------
  group("Periodic Notes creates the note, Shelftype fills it");
  const today = ev(`return window.moment().format("YYYY-MM-DD")`);
  const todayPath = `${DAILY}/${today}.md`;
  if (existsSync(join(vault, todayPath))) {
    console.log(`  SKIP  ${todayPath} already exists`);
  } else {
    created.push(todayPath);
    ev(`app.commands.executeCommandById("periodic-notes:open-daily-note");`);
    await waitFor(
      () =>
        read(todayPath).includes("Written on a") &&
        !read(todayPath).includes("<%"),
      15000,
    );
    check(
      "the daily note Periodic Notes makes for today gets the daily type",
      same(frontmatter(todayPath).tags, ["daily"]) &&
        frontmatter(todayPath).date === today &&
        body(todayPath).includes(`# Daily Planning: ${today}`),
      read(todayPath),
    );
  }

  // ---------------------------------------------------------------------
  group("A note with more than one type");
  const multi = `${PEOPLE}/Form Person.md`;
  ev(`
    const plugin = app.plugins.plugins.shelftype;
    await plugin.objects.addType(plugin.registry.get("web"), app.vault.getAbstractFileByPath("${multi}"));
  `);
  await waitFor(() => frontmatter(multi).tags.includes("web"));
  expectEqual(
    "adding the web type adds its tag and keeps the path and fields",
    frontmatter(multi),
    {
      tags: ["inbox", "person", "web"],
      first_name: "Form",
      last_name: "Person",
    },
  );
  const both = ev(`
    const plugin = app.plugins.plugins.shelftype;
    const file = app.vault.getAbstractFileByPath("${multi}");
    await until(() => plugin.objects.typesOf(file).length === 2);
    const view = await openNote("${multi}", "preview");
    const el = await embedOf(view, "${multi}");
    const panel = await until(async () => {
      const p = await panelOf(view, "${multi}");
      return p?.querySelector('[data-field="share"] input') && p;
    });
    await until(() => el.querySelectorAll(".shelftype-embed-section").length === 2);
    panel.querySelector('[data-field="share"] input').click();
    return {
      types: plugin.objects.typesOf(file).map(t => t.name),
      fields: plugin.objects.fieldsOf(file).map(f => f.name).filter(n => ["first_name", "slug", "share"].includes(n)),
      sections: [...el.querySelectorAll(".shelftype-embed-section")].map(s => s.dataset.type),
    };
  `);
  expectEqual(
    "its types resolve primary first, and fields and embeds combine",
    both,
    {
      types: ["person", "web"],
      fields: ["first_name", "slug", "share"],
      sections: ["person", "web"],
    },
  );
  await waitFor(() => frontmatter(multi).share === true);
  expectEqual(
    "a field from the second type writes to the same note",
    frontmatter(multi).share,
    true,
  );

  for (const mode of ["source", "preview"]) {
    const label = mode === "source" ? "editor" : "reading view";
    const header = ev(`
      const view = await openNote("${multi}", "${mode}");
      const el = await embedOf(view, "${multi}", "header");
      const footer = await embedOf(view, "${multi}");
      if (!el || !footer) return { found: [!!el, !!footer] };
      await sleep(1500);
      const now = await embedOf(view, "${multi}", "header");
      const root = view.contentEl.querySelector("${mode}" === "preview" ? ".markdown-preview-view" : ".cm-scroller");
      const top = e => Math.round(e.getBoundingClientRect().top);
      const bottom = e => Math.round(e.getBoundingClientRect().bottom);
      const properties = root.querySelector(".metadata-container");
      return {
        sections: [...now.querySelectorAll(".shelftype-embed-section")].map(s => s.dataset.type),
        text: now.innerText.trim(),
        visible: now.isConnected && now.offsetHeight > 10 && now.offsetWidth > 100,
        belowProperties: top(now) >= bottom(properties) - 1,
        aboveFooter: bottom(now) <= top(footer) + 1,
        aboveText: "${mode}" === "preview" || bottom(now) <= top(root.querySelector(".cm-contentContainer")) + 1,
      };
    `);
    expectEqual(
      `header (${label}): shown below the properties and above the content`,
      header,
      {
        sections: ["web"],
        text: "This note is published on the web.",
        visible: true,
        belowProperties: true,
        aboveFooter: true,
        aboveText: true,
      },
    );
  }
  const edit = ev(`
    const view = await openNote("${multi}", "preview");
    let panel = await panelOf(view, "${multi}");
    const before = document.querySelectorAll(".modal").length;
    const bodyShown = () => panel.querySelector(".shelftype-panel-body").offsetHeight > 0;
    panel.querySelector(".shelftype-panel-heading").click();
    await sleep(300);
    const folded = {
      heading: panel.querySelector(".shelftype-panel-heading").innerText.trim(),
      body: bodyShown(),
      height: panel.offsetHeight < 60,
      remembered: app.loadLocalStorage("shelftype-panel-fold-${multi}"),
    };
    // Another note is not folded, and this one still is when reopened.
    const other = await openNote("${PEOPLE}/Ada Lovelace.md", "preview");
    folded.other = (await panelOf(other, "${PEOPLE}/Ada Lovelace.md")).querySelector(".shelftype-panel-body").offsetHeight > 0;
    await openNote("${multi}", "preview");
    await sleep(500);
    panel = await panelOf(app.workspace.activeLeaf.view, "${multi}");
    folded.reopened = panel.isConnected && !bodyShown();
    app.commands.executeCommandById("shelftype:edit-object");
    await sleep(300);
    const names = [...panel.querySelectorAll("[data-field]")].map(e => e.dataset.field);
    const result = {
      folded,
      unfolded: bodyShown() && app.loadLocalStorage("shelftype-panel-fold-${multi}") === null,
      modals: document.querySelectorAll(".modal").length - before,
      focused: document.activeElement?.closest("[data-field]")?.dataset.field,
      has: ["first_name", "emails", "slug", "share"].every(n => names.includes(n)),
      values: {
        first_name: panel.querySelector('[data-field="first_name"] input').value,
        share: panel.querySelector('[data-field="share"] input').checked,
      },
    };
    type(panel.querySelector('[data-field="slug"] input'), "writing/form-person");
    await until(() => app.metadataCache.getFileCache(view.file)?.frontmatter?.slug);
    type(panel.querySelector('[data-field="company"] input'), "Acme");
    return result;
  `);
  expectEqual(
    "the panel folds per note and stays folded on reopening; the edit command unfolds it and puts the cursor in it, with no dialog",
    edit,
    {
      folded: {
        heading: "Person · Web",
        body: false,
        height: true,
        remembered: "1",
        other: true,
        reopened: true,
      },
      unfolded: true,
      modals: 0,
      focused: "first_name",
      has: true,
      values: { first_name: "Form", share: true },
    },
  );
  await waitFor(() => frontmatter(multi).company);
  expectEqual(
    "editing in the panel writes the changed fields and keeps the rest",
    frontmatter(multi),
    {
      tags: ["inbox", "person", "web"],
      first_name: "Form",
      last_name: "Person",
      share: true,
      slug: "writing/form-person",
      company: "Acme",
    },
  );

  // ---------------------------------------------------------------------
  group("Changing a type definition");
  const gadget = "_meta/types/gadget/type.md";
  created.push("objects/gadgets/Widget.md", "objects/gadgets/Gizmo.md");
  ev(`
    await app.vault.createFolder("_meta/types/gadget");
    await app.vault.create("${gadget}", "---\\nfolder: objects/gadgets\\nfilename: \\"{{name}}\\"\\nfields:\\n  - name: name\\n    required: true\\n---\\n");
  `);
  await waitFor(() =>
    obReadOnly("help", "shelftype:new:gadget").includes("name=<text>"),
  );
  check(
    "a new type folder gets a CLI command and an app command without a reload",
    obReadOnly("help", "shelftype:new:gadget").includes("name=<text>") &&
      ev(`return !!app.commands.commands["shelftype:new-gadget"]`),
    obReadOnly("help", "shelftype:new:gadget"),
  );
  ev(`
    const file = app.vault.getAbstractFileByPath("${gadget}");
    await app.vault.modify(file, (await app.vault.read(file)).replace("    required: true", "    required: true\\n  - name: weight\\n    type: number"));
  `);
  await waitFor(() =>
    obReadOnly("help", "shelftype:new:gadget").includes("weight=<number>"),
  );
  check(
    "editing type.md changes the command's flags",
    obReadOnly("help", "shelftype:new:gadget").includes("weight=<number>"),
    obReadOnly("help", "shelftype:new:gadget"),
  );
  expectEqual(
    "the changed type creates objects with the new field",
    [
      ob("shelftype:new:gadget", "name=Widget", "weight=2.5"),
      frontmatter("objects/gadgets/Widget.md"),
    ],
    [
      "objects/gadgets/Widget.md",
      { tags: ["gadget"], name: "Widget", weight: 2.5 },
    ],
  );
  ev(
    `await app.vault.create("_meta/types/gadget/template.md", "# {{name}}\\n");`,
  );
  await waitFor(() =>
    ev(
      `return app.plugins.plugins.shelftype.registry.get("gadget")?.template === "# {{name}}"`,
    ),
  );
  ob("shelftype:new:gadget", "name=Gizmo");
  expectEqual(
    "adding template.md gives new objects that body",
    body("objects/gadgets/Gizmo.md").trim(),
    "# Gizmo",
  );
  ev(
    `await app.vault.delete(app.vault.getAbstractFileByPath("_meta/types/gadget"), true);`,
  );
  check(
    "deleting the type folder removes its commands",
    (await waitFor(
      () => !obReadOnly("help").includes("shelftype:new:gadget"),
    )) && ev(`return !app.commands.commands["shelftype:new-gadget"]`),
  );

  // ---------------------------------------------------------------------
  group("Writing a type: new-type, check and docs");
  expectEqual(
    "shelftype:check finds nothing wrong with the vault's types",
    obReadOnly("shelftype:check"),
    "No problems found in _meta/types/. 5 types are loaded: daily, interaction, person, web, weekly.",
  );
  check(
    "shelftype:docs prints the format reference",
    ["# Type definitions", "## Fields", "## Actions", "shelftype:check"].every(
      s => obReadOnly("shelftype:docs").includes(s),
    ),
  );
  created.push("objects/books/Ada - Notes.md");
  out = ob(
    "shelftype:new-type",
    "name=book",
    "folder=objects/books",
    "filename={{author}} - {{title}}",
  );
  expectEqual(
    "shelftype:new-type prints the path of the new definition",
    out.split("\n")[0],
    "_meta/types/book/type.md",
  );
  expectEqual(
    "the new type loads as written, with a field per placeholder",
    [
      obReadOnly("shelftype:check"),
      JSON.parse(
        obReadOnly("shelftype:describe", "type=book", "format=json"),
      ).fields.map(f => [f.name, f.required]),
    ],
    [
      "No problems found in _meta/types/. 6 types are loaded: book, daily, interaction, person, web, weekly.",
      [
        ["author", true],
        ["title", true],
      ],
    ],
  );
  await waitFor(() =>
    obReadOnly("help", "shelftype:new:book").includes("author=<text>"),
  );
  expectEqual(
    "and it creates objects straight away",
    ob("shelftype:new:book", "author=Ada", "title=Notes"),
    "objects/books/Ada - Notes.md",
  );
  check(
    "a second type with the same name is refused, with what to do",
    /^Error: name: a type named "book" already exists at _meta\/types\/book\/type\.md\. Edit that file/.test(
      obReadOnly("shelftype:new-type", "name=book"),
    ),
  );
  check(
    "a name that cannot be a type's name is refused, with an example",
    /^Error: name: "my book" cannot be a type's name\..*such as "book-note"/.test(
      obReadOnly("shelftype:new-type", "name=my book"),
    ),
  );
  ev(`
    const file = app.vault.getAbstractFileByPath("_meta/types/book/type.md");
    await app.vault.modify(file, [
      "---",
      "folder: objects/books",
      'filename: "{{author}} - {{titel}}"',
      "fields:",
      "  - name: author",
      "    required: true",
      "  - title",
      "  - name: format",
      "    type: choice",
      "  - name: owner",
      "    type: link",
      "    to: persn",
      "---",
      "",
    ].join("\\n"));
    await app.vault.create("_meta/types/loose.md", "stray");
  `);
  await waitFor(() => obReadOnly("shelftype:check").startsWith("4 problems"));
  expectEqual(
    "shelftype:check gives each problem's file and line, what is wrong, and the fix",
    obReadOnly("shelftype:check").split("\n\n").slice(1, 5),
    [
      [
        "_meta/types/loose.md",
        "  This file sits directly in the types folder. A type is a folder, so the file is not loaded.",
        "  Fix: If it defines a type, move it to _meta/types/loose/type.md. If it is something else, move it out of the types folder.",
      ].join("\n"),
      [
        "_meta/types/book/type.md:3  (filename)",
        "  The filename uses {{titel}}, which is not one of the type's fields, so it would appear in a note's name as written.",
        "  Fix: Did you mean {{title}}? A filename can use the type's fields (author, title, owner) and {{date}}, {{time}} and {{type}}.",
      ].join("\n"),
      [
        "_meta/types/book/type.md:9  (fields › format › type)",
        '  "choice" is not a field type, so the field is left out.',
        "  Fix: Use one of: text, textarea, number, boolean, date, datetime, select, link, list, object, tags.",
      ].join("\n"),
      [
        "_meta/types/book/type.md:12  (fields › owner › to)",
        '  The link points at the type "persn", which is not defined, so the note picker offers every note in the vault.',
        '  Fix: Set "to:" to a defined type (book, daily, interaction, person, web, weekly), define "persn" (shelftype:new-type name=persn), or remove "to" to allow a link to any note.',
      ].join("\n"),
    ],
  );
  ev(`
    const file = app.vault.getAbstractFileByPath("_meta/types/book/type.md");
    await app.vault.modify(file, "---\\nfields:\\n  - name: x\\n   type: text\\n---\\n");
  `);
  await waitFor(() => obReadOnly("shelftype:check").includes("not valid YAML"));
  const yaml = obReadOnly("shelftype:check");
  check(
    "broken YAML is reported with its line, and the type is said to be unloaded",
    /_meta\/types\/book\/type\.md:[45]\n {2}The frontmatter is not valid YAML: .+\. The type is not loaded\.\n {2}Fix: Check the indentation/.test(
      yaml,
    ) && !/loaded: book/.test(yaml),
    yaml,
  );
  ev(`
    await app.vault.delete(app.vault.getAbstractFileByPath("_meta/types/book"), true);
    await app.vault.delete(app.vault.getAbstractFileByPath("_meta/types/loose.md"));
  `);
  const newType = ev(`
    app.commands.executeCommandById("shelftype:new-type");
    const modal = await until(() => document.querySelector(".modal.shelftype-form"));
    const labels = [...modal.querySelectorAll("[data-field] .shelftype-field-label")].map(e => e.innerText);
    const filename = modal.querySelector('[data-field="filename"] input').value;
    type(modal.querySelector('[data-field="name"] input'), "bad name");
    modal.querySelector(".shelftype-form-submit").click();
    const error = await until(() => modal.querySelector(".shelftype-form-error").innerText);
    type(modal.querySelector('[data-field="name"] input'), "recipe");
    type(modal.querySelector('[data-field="folder"] input'), "objects/recipes");
    modal.querySelector(".shelftype-form-submit").click();
    await until(() => !document.querySelector(".modal.shelftype-form"));
    await until(() => app.workspace.getActiveFile()?.path === "_meta/types/recipe/type.md");
    const plugin = app.plugins.plugins.shelftype;
    const made = plugin.registry.get("recipe");
    const result = {
      labels, filename,
      error: error.includes("cannot be a type") && error.includes("book-note"),
      active: app.workspace.getActiveFile()?.path,
      type: made && [made.folder, made.filename, made.fields.map(f => f.name)],
      command: !!app.commands.commands["shelftype:new-recipe"],
      problems: [...plugin.registry.problems.keys()],
    };
    await app.vault.delete(app.vault.getAbstractFileByPath("_meta/types/recipe"), true);
    return result;
  `);
  expectEqual(
    "the New type command asks for a name, folder and filename, and opens a definition that loads",
    newType,
    {
      labels: ["Name *", "Folder", "Filename"],
      filename: "{{title}}",
      error: true,
      active: "_meta/types/recipe/type.md",
      type: ["objects/recipes", "{{title}}", ["title"]],
      command: true,
      problems: [],
    },
  );
  await waitFor(() => obReadOnly("shelftype:check").startsWith("No problems"));

  // ---------------------------------------------------------------------
  group("The settings tab");
  // The tab, its type rows and problems, and what settings search finds.
  const settingsTab = `
    const setting = app.setting;
    const tab = () => setting.activeTab;
    const shown = () => {
      const el = tab().containerEl;
      const rows = [...el.querySelectorAll(".setting-item")].filter(
        row => row.offsetParent !== null,
      );
      return {
        headings: rows
          .filter(row => row.classList.contains("setting-item-heading"))
          .map(row => row.innerText.trim()),
        types: [...el.querySelectorAll(".shelftype-type-icon")].map(
          icon => icon.parentElement.innerText.trim(),
        ),
        problems: [...el.querySelectorAll(".shelftype-problem")]
          .filter(row => row.offsetParent !== null)
          .map(row => row.querySelector(".setting-item-name").innerText),
        empty: el.innerText.includes("No types found in the types folder."),
      };
    };
    const search = async query => {
      setting.searchComponent.setValue(query);
      setting.searchComponent.inputEl.dispatchEvent(new Event("input"));
      await sleep(300);
      const found = setting.searchResultsEl.innerText;
      setting.searchComponent.setValue("");
      setting.searchComponent.inputEl.dispatchEvent(new Event("input"));
      return found;
    };
    setting.open();
    setting.openTabById("shelftype");
    await sleep(300);
  `;
  const tabShown = ev(`
    ${settingsTab}
    try {
      return { ...shown(), search: await search("interaction") };
    } finally {
      setting.close();
    }
  `);
  expectEqual(
    "the tab lists each type with its icon, and no problems",
    { ...tabShown, search: undefined },
    {
      headings: ["Defined types"],
      types: ["Daily", "Interaction", "Person", "Web", "Weekly"],
      problems: [],
      empty: false,
    },
  );
  check(
    "settings search finds a type by name",
    /Shelftype\s+Interaction/.test(tabShown.search),
    tabShown.search,
  );

  const gizmo = "_meta/types/gizmo";
  const liveTab = ev(`
    ${settingsTab}
    try {
      await app.vault.createFolder("${gizmo}");
      await app.vault.create("${gizmo}/type.md", "---\\nicon: wrench\\nfolder: objects/gizmos\\nfields:\\n  - name: name\\n    type: nope\\n---\\n");
      const added = await until(() => shown().types.includes("Gizmo") && shown());
      const found = await search("gizmo");
      await app.vault.delete(app.vault.getAbstractFileByPath("${gizmo}"), true);
      const removed = await until(() => !shown().types.includes("Gizmo") && shown());
      return { added, found, removed };
    } finally {
      setting.close();
    }
  `);
  expectEqual(
    "a new type shows in the open tab, and its problem under Problems",
    {
      types: liveTab.added.types,
      headings: liveTab.added.headings,
      problems: liveTab.added.problems,
    },
    {
      types: ["Daily", "Gizmo", "Interaction", "Person", "Web", "Weekly"],
      headings: ["Defined types", "Problems"],
      problems: ["_meta/types/gizmo/type.md:6"],
    },
  );
  check(
    "settings search finds the new type",
    /Shelftype\s+Gizmo/.test(liveTab.found),
    liveTab.found,
  );
  expectEqual(
    "deleting the type takes it and its problem out of the tab",
    {
      headings: liveTab.removed.headings,
      problems: liveTab.removed.problems,
    },
    { headings: ["Defined types"], problems: [] },
  );

  const folderChange = ev(`
    ${settingsTab}
    const plugin = app.plugins.plugins.shelftype;
    const input = tab().containerEl.querySelector("input");
    const enter = value => {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    try {
      enter("_meta/no-such");
      await sleep(300);
      const whileTyping = {
        saved: (await plugin.loadData()).typesFolder,
        types: plugin.registry.all().length,
      };
      input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      await until(() => plugin.registry.all().length === 0);
      const afterLeaving = { types: plugin.registry.all().length, empty: shown().empty };
      enter("  ");
      await sleep(300);
      setting.close();
      await until(() => plugin.registry.all().length > 0);
      return {
        whileTyping,
        afterLeaving,
        cleared: {
          saved: (await plugin.loadData()).typesFolder,
          types: plugin.registry.all().length,
        },
      };
    } finally {
      setting.close();
      if (plugin.settings.typesFolder !== "_meta/types") {
        plugin.settings.typesFolder = "_meta/types";
        await plugin.saveSettings();
        await plugin.registry.load();
      }
    }
  `);
  expectEqual(
    "the types folder saves as typed and reloads types on leaving the field",
    folderChange,
    {
      whileTyping: { saved: "_meta/no-such", types: 5 },
      afterLeaving: { types: 0, empty: true },
      cleared: { saved: "_meta/types", types: 5 },
    },
  );

  // ---------------------------------------------------------------------
  group("A vault with no types");
  const noTypes = ev(`
    const plugin = app.plugins.plugins.shelftype;
    const folder = plugin.settings.typesFolder;
    plugin.settings.typesFolder = "_meta/no-such-folder";
    try {
      await plugin.registry.load();
      document.querySelectorAll(".notice").forEach(n => n.remove());
      app.commands.executeCommandById("shelftype:new-object");
      await sleep(300);
      return {
        types: plugin.registry.all().length,
        pickers: document.querySelectorAll(".modal-container .prompt").length,
        notice: [...document.querySelectorAll(".notice")].map(n => n.innerText).join("|"),
      };
    } finally {
      plugin.settings.typesFolder = folder;
      await plugin.registry.load();
      await closeModals();
    }
  `);
  expectEqual(
    "New object says where types go, and opens no empty picker",
    noTypes,
    {
      types: 0,
      pickers: 0,
      notice: `Shelftype found no types. A type is a folder holding a type.md, inside "_meta/no-such-folder". Run "New type" to start one.`,
    },
  );
  check(
    "the types are back afterwards",
    ev(`return app.plugins.plugins.shelftype.registry.all().length`) === 5,
  );

  // ---------------------------------------------------------------------
  group("Afterwards");
  const errors = obReadOnly("dev:errors");
  check(
    "the app captured no errors during the run",
    /^No errors/.test(errors),
    errors,
  );
};

try {
  await main();
} catch (error) {
  failures++;
  console.log(`  FAIL  ${section}: the run stopped: ${error.message}`);
} finally {
  try {
    cleanup();
  } catch (error) {
    failures++;
    console.log(`  FAIL  cleanup: ${error.message}`);
  }
}

console.log(
  failures === 0
    ? "\nAcceptance test passed."
    : `\n${failures} check(s) failed.`,
);
process.exit(failures === 0 ? 0 : 1);
