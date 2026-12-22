import { describe, it, expect } from "vitest";
import { evaluate } from "./support/obsidian";
import { formPerson, reserve, seedPerson } from "./support/fixtures";

const host = "Embeds host.md";
const board = "Embeds board.canvas";
const body = "Body text.\n\n## Notes\n\nNotes text.\n";

/** Form Person with both a header (from web) and a footer. */
function seedWebPerson() {
  seedPerson({ tags: ["inbox", "person", "web"] }, body);
}

const header = {
  count: 1,
  parent: "mod-header",
  sections: ["web"],
  text: "This note is published on the web.",
};
const footer = { count: 1, last: true, sections: ["person", "web"] };

describe("Embeds where a note is shown inside another", () => {
  it("shows the header and footer in a hover preview", async () => {
    seedWebPerson();
    const shown = evaluate(
      async ({ until, find, openNote, hoverPreview, embedded }) => {
        await openNote("Home.md", "source");
        const { embed } = await hoverPreview("Form Person");
        const el = embed.containerEl;
        const { reading } = await until(
          () => {
            const parts = embedded(el);
            return parts.reading?.header && parts.reading.footer?.last
              ? parts
              : null;
          },
          8000,
          "the preview's header and footer",
        );
        const sizer = find(el, ".markdown-preview-sizer");
        const top = (e: Element) => e.getBoundingClientRect().top;
        const text = [...sizer.querySelectorAll("p")].find(
          p => p.innerText === "Body text.",
        );
        return {
          ...reading,
          order:
            !!text &&
            top(find(sizer, ".shelftype-header")) < top(text) &&
            top(text) < top(find(sizer, ".shelftype-footer")),
        };
      },
    );
    expect
      .soft(
        shown,
        "the header sits above the note's text and the footer last below it",
      )
      .toMatchObject({
        header,
        footer: { ...footer, parent: "markdown-preview-sizer" },
        order: true,
      });
  });

  it("keeps the header and footer when a hover preview switches to editing", async () => {
    seedWebPerson();
    const shown = evaluate(
      async ({ until, find, openNote, hoverPreview, embedded }) => {
        await openNote("Home.md", "source");
        const { embed } = await hoverPreview("Form Person");
        const el = embed.containerEl;
        await until(() => embedded(el).reading?.footer);
        embed.showEditor();
        const { editing } = await until(
          () => {
            const parts = embedded(el);
            return parts.editing?.header && parts.editing.footer?.last
              ? parts
              : null;
          },
          8000,
          "the editor's header and footer",
        );
        const before = find(
          el,
          ".cm-sizer > .shelftype-header",
        ).nextElementSibling?.classList.contains("cm-contentContainer");
        embed.showPreview();
        // Reading view renders again on its return, and drops the footer
        // until the embed puts it back.
        const reading = await until(
          () => {
            const parts = embedded(el).reading;
            return find(el, ".markdown-preview-view").offsetParent &&
              parts?.footer?.last
              ? parts
              : null;
          },
          8000,
          "reading view's header and footer to return",
        );
        return { editing, before, reading };
      },
    );
    expect
      .soft(
        shown,
        "editing shows them around the note's text, once, and reading keeps its own",
      )
      .toMatchObject({
        editing: {
          header: { ...header, parent: "cm-sizer" },
          footer: { ...footer, parent: "cm-sizer" },
        },
        before: true,
        reading: { header, footer },
      });
  });

  it("updates an open hover preview when the note's types or their content change", async () => {
    seedPerson({}, body);
    const shown = evaluate(
      async ({ app, until, note, openNote, hoverPreview, embedded }, path) => {
        await openNote("Home.md", "source");
        const { embed } = await hoverPreview("Form Person");
        const el = embed.containerEl;
        const parts = () => embedded(el).reading;
        const before = await until(() => parts()?.footer && parts());
        await app.fileManager.processFrontMatter(note(path), fm => {
          (fm as { tags: string[] }).tags.push("web");
        });
        const typed = await until(
          () => parts()?.header && parts()?.footer?.sections.length === 2,
          8000,
          "the web type to show in the preview",
        );
        const file = note("_meta/types/web/footer.md");
        const original = await app.vault.read(file);
        try {
          await app.vault.modify(file, original + "\nUpdated footer.\n");
          await until(
            () => parts()?.footer?.text.includes("Updated footer."),
            8000,
            "the changed footer to show in the preview",
          );
          return { before, typed, after: parts() };
        } finally {
          await app.vault.modify(file, original);
          await until(() => !parts()?.footer?.text.includes("Updated footer."));
        }
      },
      formPerson,
    );
    expect
      .soft(shown?.before, "a person shows only its footer")
      .toMatchObject({ header: null, footer: { sections: ["person"] } });
    expect
      .soft(shown?.typed, "adding a type adds its header and footer")
      .toBe(true);
    expect
      .soft(shown?.after, "a changed footer replaces the old one")
      .toMatchObject({ header, footer });
  });

  it("shows nothing in a preview of part of a note, or of a note without a type", async () => {
    seedWebPerson();
    const shown = evaluate(
      async ({ sleep, until, openNote, hoverPreview, embedded }) => {
        await openNote("Home.md", "source");
        const part = await hoverPreview("Form Person#Notes");
        await until(() =>
          part.embed.containerEl.innerText.includes("Notes text."),
        );
        const untyped = await hoverPreview("Home");
        await sleep(1000);
        return {
          part: embedded(part.embed.containerEl).reading,
          untyped: embedded(untyped.embed.containerEl).reading,
        };
      },
    );
    expect
      .soft(shown, "a heading or an untyped note gets no header or footer")
      .toEqual({
        part: { header: null, footer: null },
        untyped: { header: null, footer: null },
      });
  });

  it.each([
    { mode: "source", label: "editor" },
    { mode: "preview", label: "reading view" },
  ] as const)(
    "shows the header and footer of an embedded note in $label",
    async ({ mode }) => {
      seedWebPerson();
      reserve(host);
      const shown = evaluate(
        async ({ app, sleep, until, openNote, embedded }, host, mode) => {
          await app.vault.create(
            host,
            "Before.\n\n![[Form Person]]\n\n![[Form Person#Notes]]\n",
          );
          const view = await openNote(host, mode);
          const container = view.contentEl.querySelector<HTMLElement>(
            mode === "preview"
              ? ".markdown-reading-view"
              : ".markdown-source-view",
          )!;
          const embedOf = (src: string) =>
            container.querySelector<HTMLElement>(
              `.internal-embed[src="${src}"]`,
            );
          const whole = await until(
            () => {
              const el = embedOf("Form Person");
              const parts = el && embedded(el).reading;
              return parts?.header && parts.footer?.last && parts;
            },
            8000,
            "the embed's header and footer",
          );
          await sleep(1000);
          const part = embedOf("Form Person#Notes");
          return {
            whole,
            part: part && embedded(part).reading,
            // The host has no type, so all it shows is the embed's.
            outside: [
              ...view.contentEl.querySelectorAll(".shelftype-embed"),
            ].filter(el => !el.closest(".markdown-embed")).length,
          };
        },
        host,
        mode,
      );
      expect
        .soft(
          shown,
          "the whole note gets its header and footer, and a section gets none",
        )
        .toMatchObject({
          whole: {
            header,
            footer: { ...footer, parent: "markdown-preview-sizer" },
          },
          part: { header: null, footer: null },
          outside: 0,
        });
    },
  );

  it("shows the header and footer on a canvas card", async () => {
    seedWebPerson();
    reserve(board);
    const shown = evaluate(
      async ({ app, until, note, embedded }, board, path) => {
        await app.vault.create(
          board,
          JSON.stringify({
            nodes: [
              {
                id: "a",
                type: "file",
                file: path,
                x: 0,
                y: 0,
                width: 500,
                height: 500,
              },
            ],
            edges: [],
          }),
        );
        const leaf = app.workspace.getLeaf(false);
        await leaf.openFile(note(board));
        return until(
          () => {
            const card = leaf.view.containerEl.querySelector<HTMLElement>(
              ".canvas-node .markdown-embed",
            );
            const parts = card && embedded(card).reading;
            return parts?.header && parts.footer?.last && parts;
          },
          8000,
          "the card's header and footer",
        );
      },
      board,
      formPerson,
    );
    expect
      .soft(shown, "a card showing a typed note gets its header and footer")
      .toMatchObject({
        header,
        footer: { ...footer, parent: "markdown-preview-sizer" },
      });
  });

  it("keeps a note's own header in its tab when it embeds another typed note", async () => {
    seedPerson({ tags: ["inbox", "person", "web"] }, "![[Ada Lovelace]]\n");
    const shown = evaluate(
      async ({ until, sleep, openNote, embedded }, path) => {
        // The editor renders the embed first, and keeps it in reading view.
        await openNote(path, "source");
        await until(() =>
          document.querySelector(
            '.markdown-source-view .internal-embed[src="Ada Lovelace"] .markdown-preview-sizer',
          ),
        );
        const view = await openNote(path, "preview");
        const own = () => [
          ...view.contentEl.querySelectorAll<HTMLElement>(
            `.shelftype-header[data-path="${path}"]`,
          ),
        ];
        await until(() => own().length);
        await sleep(1000);
        const embed = view.contentEl.querySelector<HTMLElement>(
          '.markdown-reading-view .internal-embed[src="Ada Lovelace"]',
        );
        return {
          headers: own().map(el => ({
            visible: !!el.offsetParent,
            inEmbed: !!el.closest(".markdown-embed"),
          })),
          ada: embed && embedded(embed).reading,
        };
      },
      formPerson,
    );
    expect
      .soft(
        shown,
        "the tab shows its own header once, and the embedded person its footer",
      )
      .toMatchObject({
        headers: [{ visible: true, inEmbed: false }],
        ada: { header: null, footer: { sections: ["person"] } },
      });
  });
});
