import { it, expect } from "vitest";
import { ev, waitFor, frontmatter, body } from "./obsidian";
import {
  seedInteractions,
  seedPerson,
  PEOPLE,
  cliInteraction,
  formMeeting,
} from "./fixtures";

it("Embedded content and the fields panel", async () => {
  seedInteractions();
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
    expect
      .soft(
        embed,
        `person (${label}): the footer is shown once, with its query and no fields`,
      )
      .toEqual({
        mode,
        count: 1,
        sections: ["person"],
        headings: ["Interactions"],
        fields: 0,
        dataview: true,
        visible: true,
      });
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
    expect
      .soft(
        panel,
        `person (${label}): the panel shows the type's fields where the properties are`,
      )
      .toEqual({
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
      });
  }
  expect
    .soft(
      ev(`
      const view = await openNote("${PEOPLE}/Ada Lovelace.md", "preview");
      const el = await embedOf(view, "${PEOPLE}/Ada Lovelace.md");
      return await until(() => el.innerText.includes("2026-12-04 Form meeting"));
    `),
      "person: the embed's query finds the interaction created from the form",
    )
    .toBeTruthy();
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
  expect
    .soft(
      frontmatter(`${PEOPLE}/Ada Lovelace.md`),
      "person: text and list fields in the panel write to frontmatter",
    )
    .toEqual({
      tags: ["person"],
      first_name: "Augusta Ada",
      last_name: "Lovelace",
      emails: ["ada@example.com", "countess@example.com"],
      addresses: ["12 St James's Square"],
    });
  expect
    .soft(
      ev(`
      const el = await activePanel();
      const toggle = el.querySelector(".shelftype-empty-toggle");
      toggle.click();
      return {
        visible: el.querySelector('[data-field="addresses"]').offsetHeight > 0,
        toggle: toggle.innerText,
      };
    `),
      "person: hiding empty fields keeps the newly filled address visible",
    )
    .toEqual({ visible: true, toggle: "Show 13 empty fields" });
  expect
    .soft(
      ev(`
      const file = app.vault.getAbstractFileByPath("${PEOPLE}/Ada Lovelace.md");
      await app.fileManager.processFrontMatter(file, fm => { fm.last_name = "King"; });
      const input = (await activePanel()).querySelector('[data-field="last_name"] input');
      return await until(() => input.value === "King");
    `),
      "person: the panel follows a change made to frontmatter elsewhere",
    )
    .toBeTruthy();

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
  expect
    .soft(
      interactionEmbed,
      "interaction: the panel has the summary and the action, the footer the query",
    )
    .toEqual({
      headings: ["Recent Interactions"],
      summary: "Talked about types",
      button: "Remove from inbox",
      disabled: false,
      inFooter: 0,
      related: true,
    });
  ev(`
    const el = await activePanel();
    type(el.querySelector('[data-field="summary"] textarea'), "Talked about types\\nand widgets");
  `);
  await waitFor(() => frontmatter(cliInteraction).summary?.includes("widgets"));
  expect
    .soft(
      frontmatter(cliInteraction).summary,
      "interaction: the summary field writes to frontmatter",
    )
    .toEqual("Talked about types\nand widgets");
});

it('The "Remove from inbox" action', async () => {
  seedInteractions();
  ev(
    `await panelOf(await openNote("${cliInteraction}", "preview"), "${cliInteraction}");`,
  );
  ev(
    `document.querySelector(".workspace-leaf.mod-active .shelftype-panel button.shelftype-action").click();`,
  );
  await waitFor(() => !frontmatter(cliInteraction).tags.includes("inbox"));
  expect
    .soft(
      frontmatter(cliInteraction).tags,
      "clicking it removes the inbox tag and keeps the type tag",
    )
    .toEqual(["interaction"]);
  expect
    .soft(
      ev(
        `return await until(() => document.querySelector(".workspace-leaf.mod-active .shelftype-panel button.shelftype-action").disabled)`,
      ),
      "the button is disabled once the note is out of the inbox",
    )
    .toBeTruthy();
  expect
    .soft(
      frontmatter(cliInteraction).title === "1:1 Cli Person" &&
        body(cliInteraction).trim() === "# Notes",
      "the rest of the note is untouched",
    )
    .toBeTruthy();
});

it("A note with more than one type", async () => {
  seedPerson();
  const multi = `${PEOPLE}/Form Person.md`;
  ev(`
    const plugin = app.plugins.plugins.shelftype;
    await plugin.objects.addType(plugin.registry.get("web"), app.vault.getAbstractFileByPath("${multi}"));
  `);
  await waitFor(() => frontmatter(multi).tags.includes("web"));
  expect
    .soft(
      frontmatter(multi),
      "adding the web type adds its tag and keeps the path and fields",
    )
    .toEqual({
      tags: ["inbox", "person", "web"],
      first_name: "Form",
      last_name: "Person",
    });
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
  expect
    .soft(
      both,
      "its types resolve primary first, and fields and embeds combine",
    )
    .toEqual({
      types: ["person", "web"],
      fields: ["first_name", "slug", "share"],
      sections: ["person", "web"],
    });
  await waitFor(() => frontmatter(multi).share === true);
  expect
    .soft(
      frontmatter(multi).share,
      "a field from the second type writes to the same note",
    )
    .toEqual(true);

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
    expect
      .soft(
        header,
        `header (${label}): shown below the properties and above the content`,
      )
      .toEqual({
        sections: ["web"],
        text: "This note is published on the web.",
        visible: true,
        belowProperties: true,
        aboveFooter: true,
        aboveText: true,
      });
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
  expect
    .soft(
      edit,
      "the panel folds per note and stays folded on reopening; the edit command unfolds it and puts the cursor in it, with no dialog",
    )
    .toEqual({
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
    });
  await waitFor(() => frontmatter(multi).company);
  expect
    .soft(
      frontmatter(multi),
      "editing in the panel writes the changed fields and keeps the rest",
    )
    .toEqual({
      tags: ["inbox", "person", "web"],
      first_name: "Form",
      last_name: "Person",
      share: true,
      slug: "writing/form-person",
      company: "Acme",
    });
});

it("removes, adds and opens participant link pills", () => {
  seedInteractions();
  const linkPanel = ev(`
    const path = "${formMeeting}";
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
  expect(linkPanel).toEqual({
    removed: ["[[Ada Lovelace]]"],
    enabled: true,
    added: ["[[Ada Lovelace]]", "[[Form Person]]"],
    shown: ["Ada Lovelace", "Form Person"],
    cleared: "",
    opened: true,
  });
});
