import { describe, it, expect } from "vitest";
import {
  evaluate,
  waitFor,
  frontmatter,
  body,
  withSlowTimers,
} from "./support/obsidian";
import {
  reserve,
  seedInteractions,
  seedPerson,
  PEOPLE,
  cliInteraction,
  formPerson,
  formMeeting,
  seedRelatedInteraction,
  seedPrimaryInteraction,
} from "./support/fixtures";

const viewModes = [
  { mode: "source", label: "editor" },
  { mode: "preview", label: "reading view" },
] as const;

function seedMulti(share?: boolean) {
  seedPerson({
    tags: ["inbox", "person", "web"],
    ...(share === undefined ? {} : { share }),
  });
}
describe("Embed rendering", () => {
  it.each(viewModes)(
    "renders one visible footer without field controls in $label",
    async ({ mode, label }) => {
      seedRelatedInteraction();
      const embed = evaluate(
        async ({ until, sleep, openNote, embedOf }, PEOPLE, mode) => {
          const view = await openNote(`${PEOPLE}/Ada Lovelace.md`, mode);
          const el = await embedOf(view, `${PEOPLE}/Ada Lovelace.md`);
          await until(
            () =>
              el
                .querySelector(".dataview")
                ?.textContent?.includes("2026-12-04 Form meeting"),
            8000,
            "the seeded related note to appear in Dataview",
          );
          return (
            el && {
              mode: view.getMode(),
              count:
                view.contentEl.querySelectorAll<HTMLElement>(".shelftype-embed")
                  .length,
              sections: [
                ...el.querySelectorAll<HTMLElement>(".shelftype-embed-section"),
              ].map(s => s.dataset.type),
              headings: [...el.querySelectorAll<HTMLElement>("h1,h2")].map(
                h => h.innerText,
              ),
              fields: el.querySelectorAll<HTMLElement>("[data-field], input")
                .length,
              dataview: !!el.querySelector(".dataview"),
              // Still there, and taking up room, after the view has settled.
              visible: await (async () => {
                await sleep(2000);
                const now = await embedOf(view, `${PEOPLE}/Ada Lovelace.md`);
                return (
                  !!now &&
                  now.isConnected &&
                  now.offsetHeight > 100 &&
                  now.offsetWidth > 100
                );
              })(),
            }
          );
        },
        PEOPLE,
        mode,
      );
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
    },
  );
  it("renders related results and leaves summary and actions in the panel", () => {
    seedInteractions(false);
    const interactionEmbed = evaluate(
      async ({ until, find, openNote, embedOf, panelOf }, cliInteraction) => {
        const view = await openNote(cliInteraction, "preview");
        const el = await embedOf(view, cliInteraction);
        const panel = await panelOf(view, cliInteraction);
        await until(() => el.innerText.includes("2026-12-04 Form meeting"));
        return {
          headings: [...el.querySelectorAll<HTMLElement>("h2")].map(
            h => h.innerText,
          ),
          summary: find<HTMLTextAreaElement>(
            panel,
            '[data-field="summary"] textarea',
          )?.value,
          button: find<HTMLButtonElement>(panel, "button.shelftype-action")
            ?.innerText,
          disabled: find<HTMLButtonElement>(panel, "button.shelftype-action")
            ?.disabled,
          inFooter: el.querySelectorAll<HTMLElement>(
            "button.shelftype-action, textarea",
          ).length,
          related: el.innerText.includes("2026-12-04 Form meeting"),
        };
      },
      cliInteraction,
    );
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
  });
  it("shows a type's footer when an open note gains the type while Obsidian is in the background", async () => {
    const path = "Gains a type.md";
    reserve(path);
    evaluate(async ({ app, openNote }, path) => {
      await app.vault.create(path, "Some text\n");
      await openNote(path, "source");
    }, path);
    await withSlowTimers(async () => {
      evaluate(async ({ app, note }, path) => {
        await app.fileManager.processFrontMatter(
          note(path),
          (frontmatter: Record<string, unknown>) => {
            frontmatter.tags = ["person"];
          },
        );
      }, path);
      await waitFor("the person footer with slow timers", () =>
        evaluate(
          (_, path) =>
            !!document.querySelector(
              `.shelftype-footer[data-path="${CSS.escape(path)}"]`,
            ),
          path,
        ),
      );
    });
  });
});
describe("Fields panel", () => {
  it.each(viewModes)(
    "replaces typed native properties with visible field controls in $label",
    async ({ mode, label }) => {
      const panel = evaluate(
        async ({ sleep, find, openNote, panelOf }, PEOPLE, mode) => {
          const view = await openNote(`${PEOPLE}/Ada Lovelace.md`, mode);
          const el = await panelOf(view, `${PEOPLE}/Ada Lovelace.md`);
          if (!el) return null;
          if (el.classList.contains("is-collapsed"))
            find(el, ".shelftype-panel-heading").click();
          const properties = find(view.contentEl, ".metadata-container");
          if (properties.classList.contains("is-collapsed"))
            find(properties, ".metadata-properties-heading").click();
          await sleep(1500);
          const now = await panelOf(view, `${PEOPLE}/Ada Lovelace.md`);
          const shown = (e: HTMLElement) => e.offsetHeight > 0;
          const rows = [...now.querySelectorAll<HTMLElement>("[data-field]")];
          return {
            count:
              view.contentEl.querySelectorAll<HTMLElement>(".shelftype-panel")
                .length,
            heading: find(now, ".shelftype-panel-heading").innerText.trim(),
            all: rows.length,
            shown: rows.filter(shown).map(r => r.dataset.field),
            labels: rows
              .filter(shown)
              .map(r => find(r, ".shelftype-field-label").innerText),
            values: rows
              .filter(shown)
              .flatMap(r =>
                [...r.querySelectorAll<HTMLInputElement>("input")].map(
                  i => i.value,
                ),
              ),
            toggle: find(now, ".shelftype-empty-toggle").innerText,
            whereThePropertiesAre: now.nextElementSibling === properties,
            native: [
              ...properties.querySelectorAll<HTMLElement>(".metadata-property"),
            ]
              .filter(shown)
              .map(r => r.dataset.propertyKey),
            hidden: [
              ...properties.querySelectorAll<HTMLElement>(".metadata-property"),
            ]
              .filter(r => !shown(r))
              .map(r => r.dataset.propertyKey),
          };
        },
        PEOPLE,
        mode,
      );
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
    },
  );
  it("keeps untouched list properties and removes only the one cleared", async () => {
    seedPerson({
      phone_numbers: [
        { type: "", number: "101" },
        { type: "home", number: "" },
        { type: "mobile", number: "303" },
        { number: "404" },
      ],
    });
    evaluate(async ({ openNote, panelOf, type }, path) => {
      const panel = await panelOf(await openNote(path, "source"), path);
      const numbers = panel.querySelectorAll<HTMLInputElement>(
        '[data-field="phone_numbers"] input',
      );
      type(numbers[0]!, "102");
      type(numbers[2]!, "");
    }, formPerson);
    await waitFor(
      "the third number to be cleared",
      () => frontmatter(formPerson).phone_numbers?.[2]?.number === undefined,
    );
    expect(frontmatter(formPerson).phone_numbers).toEqual([
      { type: "", number: "102" },
      { type: "home", number: "" },
      { type: "mobile" },
      { number: "404" },
    ]);
  });
  it("writes text and list fields and keeps newly filled rows visible", async () => {
    evaluate(async ({ find, type, openNote, panelOf }, PEOPLE) => {
      const view = await openNote(`${PEOPLE}/Ada Lovelace.md`, "source");
      const el = await panelOf(view, `${PEOPLE}/Ada Lovelace.md`);
      if (el.classList.contains("is-collapsed"))
        find(el, ".shelftype-panel-heading").click();
      const toggle = find(el, ".shelftype-empty-toggle");
      if (toggle.innerText.startsWith("Show")) toggle.click();
      type(
        find<HTMLInputElement>(el, '[data-field="first_name"] input'),
        "Augusta Ada",
      );
      find(el, '[data-field="emails"] .shelftype-list-add').click();
      const emails = el.querySelectorAll<HTMLInputElement>(
        '[data-field="emails"] input',
      );
      type(emails[emails.length - 1]!, "countess@example.com");
      find(el, '[data-field="addresses"] .shelftype-list-add').click();
      type(
        find<HTMLInputElement>(el, '[data-field="addresses"] input'),
        "12 St James's Square",
      );
    }, PEOPLE);
    await waitFor(
      "the newly filled address to reach frontmatter",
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
        evaluate(async ({ find, activePanel }) => {
          const el = await activePanel();
          const toggle = find(el, ".shelftype-empty-toggle");
          toggle.click();
          return {
            visible: find(el, '[data-field="addresses"]').offsetHeight > 0,
            toggle: toggle.innerText,
          };
        }),
        "person: hiding empty fields keeps the newly filled address visible",
      )
      .toEqual({ visible: true, toggle: "Show 13 empty fields" });
  });
  it("reflects external frontmatter edits", () => {
    expect
      .soft(
        evaluate(async ({ app, until, note, openNote }, PEOPLE) => {
          const file = note(`${PEOPLE}/Ada Lovelace.md`);
          const view = await openNote(file.path, "source");
          await app.fileManager.processFrontMatter(
            file,
            (fm: Record<string, unknown>) => {
              fm.last_name = "King";
            },
          );
          return await until(
            () =>
              view.contentEl.querySelector<HTMLInputElement>(
                '.shelftype-panel [data-field="last_name"] input',
              )?.value === "King",
            8000,
            "the last name field to reflect external frontmatter",
          );
        }, PEOPLE),
        "person: the panel follows a change made to frontmatter elsewhere",
      )
      .toBeTruthy();
  });
  it("writes multiline summary edits", async () => {
    seedPrimaryInteraction();
    evaluate(async ({ find, type, openNote, panelOf }, path) => {
      const el = await panelOf(await openNote(path, "preview"), path);
      type(
        find<HTMLTextAreaElement>(el, '[data-field="summary"] textarea'),
        "Talked about types\nand widgets",
      );
    }, cliInteraction);
    await waitFor("the multiline summary to reach frontmatter", () =>
      frontmatter(cliInteraction).summary?.includes("widgets"),
    );
    expect
      .soft(
        frontmatter(cliInteraction).summary,
        "interaction: the summary field writes to frontmatter",
      )
      .toEqual("Talked about types\nand widgets");
  });
});
describe("Panel actions", () => {
  it("removes the inbox tag and disables the action", async () => {
    seedPrimaryInteraction();
    evaluate(async ({ openNote, panelOf, find }, cliInteraction) => {
      const panel = await panelOf(
        await openNote(cliInteraction, "preview"),
        cliInteraction,
      );
      find<HTMLButtonElement>(panel, "button.shelftype-action").click();
    }, cliInteraction);
    await waitFor(
      "the inbox tag to be removed",
      () => !frontmatter(cliInteraction).tags.includes("inbox"),
    );
    expect
      .soft(
        frontmatter(cliInteraction).tags,
        "clicking it removes the inbox tag and keeps the type tag",
      )
      .toEqual(["interaction"]);
    expect
      .soft(
        evaluate(async ({ until, find }) => {
          return await until(
            () =>
              find<HTMLButtonElement>(
                document,
                ".workspace-leaf.mod-active .shelftype-panel button.shelftype-action",
              ).disabled,
          );
        }),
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
});
describe("Type composition", () => {
  it("adds a type and combines fields and embeds in type order", async () => {
    seedPerson();
    const multi = `${PEOPLE}/Form Person.md`;
    evaluate(async ({ app, note }, multi) => {
      const plugin = app.plugins.plugins.shelftype;
      await plugin.objects.addType(plugin.registry.get("web")!, note(multi));
    }, multi);
    await waitFor("the second type tag to be written", () =>
      frontmatter(multi).tags.includes("web"),
    );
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
    const both = evaluate(
      async ({ app, until, find, note, openNote, embedOf, panelOf }, multi) => {
        const plugin = app.plugins.plugins.shelftype;
        const file = note(multi);
        await until(() => plugin.objects.typesOf(file).length === 2);
        const view = await openNote(multi, "preview");
        const el = await embedOf(view, multi);
        const panel = await until(async () => {
          const p = await panelOf(view, multi);
          return p?.querySelector('[data-field="share"] input') && p;
        });
        await until(
          () =>
            el.querySelectorAll<HTMLElement>(".shelftype-embed-section")
              .length === 2,
        );
        find<HTMLInputElement>(panel, '[data-field="share"] input').click();
        return {
          types: plugin.objects.typesOf(file).map(t => t.name),
          fields: plugin.objects
            .fieldsOf(file)
            .map(f => f.name)
            .filter(n => ["first_name", "slug", "share"].includes(n)),
          sections: [
            ...el.querySelectorAll<HTMLElement>(".shelftype-embed-section"),
          ].map(s => s.dataset.type),
        };
      },
      multi,
    );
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
    await waitFor(
      "the checkbox value to reach frontmatter",
      () => frontmatter(multi).share === true,
    );
    expect
      .soft(
        frontmatter(multi).share,
        "a field from the second type writes to the same note",
      )
      .toEqual(true);
  });
  it.each(viewModes)(
    "positions the header below properties and above content in $label",
    async ({ mode, label }) => {
      const multi = formPerson;
      seedMulti();
      const header = evaluate(
        async ({ sleep, find, openNote, embedOf }, multi, mode) => {
          const view = await openNote(multi, mode);
          const el = await embedOf(view, multi, "header");
          const footer = await embedOf(view, multi);
          if (!el || !footer) return { found: [!!el, !!footer] };
          await sleep(1500);
          const now = await embedOf(view, multi, "header");
          const root = find(
            view.contentEl,
            mode === "preview" ? ".markdown-preview-view" : ".cm-scroller",
          );
          const top = (e: Element) => Math.round(e.getBoundingClientRect().top);
          const bottom = (e: Element) =>
            Math.round(e.getBoundingClientRect().bottom);
          const properties = find(root, ".metadata-container");
          return {
            sections: [
              ...now.querySelectorAll<HTMLElement>(".shelftype-embed-section"),
            ].map(s => s.dataset.type),
            text: now.innerText.trim(),
            visible:
              now.isConnected && now.offsetHeight > 10 && now.offsetWidth > 100,
            belowProperties: top(now) >= bottom(properties) - 1,
            aboveFooter: bottom(now) <= top(footer) + 1,
            aboveText:
              mode === "preview" ||
              bottom(now) <= top(find(root, ".cm-contentContainer")) + 1,
          };
        },
        multi,
        mode,
      );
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
    },
  );
});
describe("Panel folding and editing", () => {
  it("remembers folding per note across reopening", () => {
    const multi = formPerson;
    seedMulti();
    const folded = evaluate(
      async ({ app, openNote, panelOf, find, until }, multi, other) => {
        const key = `shelftype-panel-fold-${multi}`;
        try {
          app.saveLocalStorage(key, null);
          const panel = await panelOf(await openNote(multi, "preview"), multi);
          const heading = find(panel, ".shelftype-panel-heading");
          if (!panel.classList.contains("is-collapsed")) heading.click();
          await until(
            () =>
              panel.classList.contains("is-collapsed") &&
              panel.offsetHeight > 0 &&
              find(panel, ".shelftype-panel-body").offsetHeight === 0,
            8000,
            "the panel to fold",
          );
          const caption = heading.innerText.trim();
          const height = panel.offsetHeight;
          const remembered = app.loadLocalStorage(key) as unknown;
          const otherPanel = await panelOf(
            await openNote(other, "preview"),
            other,
          );
          const otherOpen =
            find(otherPanel, ".shelftype-panel-body").offsetHeight > 0;
          const view = await openNote(multi, "preview");
          const reopened = await until(
            async () => {
              const current = await panelOf(view, multi);
              return (
                current.isConnected &&
                current.offsetHeight > 0 &&
                current.classList.contains("is-collapsed")
              );
            },
            8000,
            "the reopened panel to render folded",
          );
          return {
            heading: caption,
            height: height < 60,
            remembered,
            otherOpen,
            reopened,
          };
        } finally {
          app.saveLocalStorage(key, null);
        }
      },
      multi,
      `${PEOPLE}/Ada Lovelace.md`,
    );
    expect(folded).toEqual({
      heading: "Person · Web",
      height: true,
      remembered: "1",
      otherOpen: true,
      reopened: true,
    });
  });
  it("unfolds and focuses the panel for inline edits without a modal", async () => {
    const multi = formPerson;
    seedMulti(true);
    const edit = evaluate(
      async ({ app, until, find, type, openNote, panelOf }, multi) => {
        const view = await openNote(multi, "preview");
        const panel = await panelOf(view, multi);
        const before = document.querySelectorAll<HTMLElement>(".modal").length;
        const bodyShown = () =>
          find(panel, ".shelftype-panel-body").offsetHeight > 0;
        if (!panel.classList.contains("is-collapsed"))
          find(panel, ".shelftype-panel-heading").click();
        await until(() => !bodyShown());
        app.commands.executeCommandById("shelftype:edit-object");
        await until(
          () => bodyShown() && document.activeElement?.closest("[data-field]"),
        );
        const names = [
          ...panel.querySelectorAll<HTMLElement>("[data-field]"),
        ].map(e => e.dataset.field);
        const result = {
          unfolded:
            bodyShown() &&
            app.loadLocalStorage(`shelftype-panel-fold-${multi}`) === null,
          modals:
            document.querySelectorAll<HTMLElement>(".modal").length - before,
          focused:
            document.activeElement?.closest<HTMLElement>("[data-field]")
              ?.dataset.field,
          has: ["first_name", "emails", "slug", "share"].every(n =>
            names.includes(n),
          ),
          values: {
            first_name: find<HTMLInputElement>(
              panel,
              '[data-field="first_name"] input',
            ).value,
            share: find<HTMLInputElement>(panel, '[data-field="share"] input')
              .checked,
          },
        };
        type(
          find<HTMLInputElement>(panel, '[data-field="slug"] input'),
          "writing/form-person",
        );
        await until(
          () => !!app.metadataCache.getFileCache(view.file!)?.frontmatter?.slug,
        );
        type(
          find<HTMLInputElement>(panel, '[data-field="company"] input'),
          "Acme",
        );
        return result;
      },
      multi,
    );
    expect
      .soft(
        edit,
        "the edit command unfolds and focuses the panel without opening a dialog",
      )
      .toEqual({
        unfolded: true,
        modals: 0,
        focused: "first_name",
        has: true,
        values: { first_name: "Form", share: true },
      });
    await waitFor(
      "inline edits to reach frontmatter",
      () => frontmatter(multi).company,
    );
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
});
describe("Link pills", () => {
  it("removes, adds and opens participant link pills", () => {
    seedInteractions();
    const linkPanel = evaluate(
      async (
        { app, until, find, type, note, openNote, panelOf },
        formMeeting,
        PEOPLE,
      ) => {
        const path = formMeeting;
        const view = await openNote(path, "source");
        const el = await panelOf(view, path);
        const field = () => find(el, '[data-field="participants"]');
        const pills = () =>
          [
            ...field().querySelectorAll<HTMLElement>(".shelftype-link-pill a"),
          ].map(a => a.innerText);
        const fm = () =>
          (app.metadataCache.getFileCache(note(path))?.frontmatter
            ?.participants as string[] | undefined) ?? [];
        find(field(), '[aria-label="Remove Form Person"]').click();
        const removed = await until(() => fm().length === 1 && fm());
        const input = find<HTMLInputElement>(field(), "input");
        type(input, "Form Person");
        const enabled = !find<HTMLButtonElement>(field(), ".shelftype-link-add")
          .disabled;
        find<HTMLButtonElement>(field(), ".shelftype-link-add").click();
        const added = await until(() => fm().length === 2 && fm());
        const shown = pills();
        find(field(), ".shelftype-link-pill a").click();
        const opened = await until(
          () =>
            app.workspace.getActiveFile()?.path === `${PEOPLE}/Ada Lovelace.md`,
        );
        return { removed, enabled, added, shown, cleared: input.value, opened };
      },
      formMeeting,
      PEOPLE,
    );
    expect(linkPanel).toEqual({
      removed: ["[[Ada Lovelace]]"],
      enabled: true,
      added: ["[[Ada Lovelace]]", "[[Form Person]]"],
      shown: ["Ada Lovelace", "Form Person"],
      cleared: "",
      opened: true,
    });
  });
});
