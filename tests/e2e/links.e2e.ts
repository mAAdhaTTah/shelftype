import { describe, it, expect } from "vitest";
import { evaluate, frontmatter, ob } from "./support/obsidian";
import {
  daily,
  formMeeting,
  formPerson,
  INTERACTIONS,
  reserve,
  seedDaily,
  seedPerson,
  seedRelatedInteraction,
} from "./support/fixtures";

/** Form Person, without the person tag. */
const seedUntypedPerson = () => seedPerson({ tags: ["inbox"] });

describe("Link checks", () => {
  it("adds a participant with Enter and leaves out an unfinished search", () => {
    reserve(formMeeting);
    evaluate(async ({ openForm, type, until }) => {
      const form = await openForm("shelftype:new-interaction");
      await until(() => document.activeElement === form.input("title"));
      type(form.input("title"), "Form meeting");
      type(form.input("date"), "2026-12-04");
      const input = form.input("participants");
      input.focus();
      type(input, "Grac");
      await until(
        () =>
          document.querySelector(".suggestion-item.is-selected")
            ?.textContent === "Grace Hopper",
      );
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
      await until(() =>
        form.field("participants").querySelector(".shelftype-link-pill"),
      );
      type(input, "Ad");
      await form.save();
    });
    expect(frontmatter(formMeeting).participants).toEqual(["[[Grace Hopper]]"]);
  });

  it("saves a picked participant once without requiring Add", () => {
    reserve(formMeeting);
    evaluate(async ({ openForm, type, until, find }) => {
      const form = await openForm("shelftype:new-interaction");
      await until(() => document.activeElement === form.input("title"));
      type(form.input("title"), "Form meeting");
      type(form.input("date"), "2026-12-04");
      const input = form.input("participants");
      type(input, "Ada Lovelace");
      find(form.field("participants"), ".shelftype-link-add").click();
      input.focus();
      type(input, "Grac");
      const option = await until(() =>
        [...document.querySelectorAll<HTMLElement>(".suggestion-item")].find(
          el => el.textContent === "Grace Hopper",
        ),
      );
      option.click();
      await form.save();
    });
    expect(frontmatter(formMeeting).participants).toEqual([
      "[[Ada Lovelace]]",
      "[[Grace Hopper]]",
    ]);
  });

  it("flags a participant who is not a person until they are given the type", () => {
    seedUntypedPerson();
    seedRelatedInteraction();
    const result = evaluate(
      async ({ app, until, find, note, openNote, panelOf }, path, person) => {
        const view = await openNote(path, "source");
        const el = await panelOf(view, path);
        const problems = () =>
          [
            ...find(
              el,
              '[data-field="participants"]',
            ).querySelectorAll<HTMLElement>(".shelftype-field-problem"),
          ].map(p => p.innerText);
        const flagged = await until(() => problems().length > 0 && problems());
        await app.fileManager.processFrontMatter(
          note(person),
          (fm: Record<string, unknown>) => {
            fm.tags = ["inbox", "person"];
          },
        );
        const cleared = await until(() => problems().length === 0);
        return { flagged, cleared };
      },
      formMeeting,
      formPerson,
    );
    expect(result).toEqual({
      flagged: [
        '"Form Person" is not a person: its tags do not include "person". Pick a person, or give "Form Person" the person type.',
      ],
      cleared: true,
    });
  });

  it("flags a participant whose note does not exist, and keeps the link", () => {
    seedRelatedInteraction();
    const flagged = evaluate(
      async ({ until, find, openNote, panelOf }, path) => {
        const view = await openNote(path, "source");
        const el = await panelOf(view, path);
        return until(() =>
          find(el, '[data-field="participants"]')
            .querySelector<HTMLElement>(".shelftype-field-problem")
            ?.innerText.trim(),
        );
      },
      formMeeting,
    );
    expect
      .soft(flagged, "the missing participant is flagged")
      .toBe(
        'No note named "Form Person" exists. Create a person named "Form Person", or pick another person.',
      );
    expect
      .soft(frontmatter(formMeeting).participants, "the link is kept")
      .toEqual(["[[Ada Lovelace]]", "[[Form Person]]"]);
  });

  it("warns in the creation form about a participant who is not a person, and still creates the note", () => {
    seedUntypedPerson();
    reserve(formMeeting);
    const warning = evaluate(async ({ closeModals, openForm, find, type }) => {
      const form = await openForm("shelftype:new-interaction");
      type(form.input("title"), "Form meeting");
      type(form.input("date"), "2026-12-04");
      for (const name of ["Ada Lovelace", "Form Person"]) {
        type(form.input("participants"), name);
        find<HTMLButtonElement>(
          form.field("participants"),
          ".shelftype-link-add",
        ).click();
      }
      const shown = [
        ...form
          .field("participants")
          .querySelectorAll<HTMLElement>(".shelftype-field-problem"),
      ].map(p => p.innerText);
      await form.save();
      await closeModals();
      return shown;
    });
    expect
      .soft(warning, "the form warns about Form Person only")
      .toEqual([
        '"Form Person" is not a person: its tags do not include "person". Pick a person, or give "Form Person" the person type.',
      ]);
    expect
      .soft(frontmatter(formMeeting).participants, "the note is created")
      .toEqual(["[[Ada Lovelace]]", "[[Form Person]]"]);
  });

  it("refuses a participant who is not a person on the CLI", () => {
    seedUntypedPerson();
    const path = `${INTERACTIONS}/2026-12-05 Cli refused.md`;
    reserve(path);
    const out = ob(
      "shelftype:new:interaction",
      "values.title=Cli refused",
      "values.date=2026-12-05",
      "values.participants=Ada Lovelace,Form Person",
    );
    expect(out).toBe(
      [
        'Error: participants: "Form Person" is not a person: its tags do not include "person". Pick a person, or give "Form Person" the person type.',
        "Nothing was changed.",
      ].join("\n"),
    );
    expect(
      evaluate(({ app }, path) => !!app.vault.getFileByPath(path), path),
    ).toBe(false);
  });

  it("warns about a participant who does not exist on the CLI, and creates the note", () => {
    const path = `${INTERACTIONS}/2026-12-05 Cli warned.md`;
    reserve(path);
    const out = ob(
      "shelftype:new:interaction",
      "values.title=Cli warned",
      "values.date=2026-12-05",
      "values.participants=Nobody Yet",
    );
    expect
      .soft(out, "the path, then a warning")
      .toBe(
        [
          path,
          'Warning: participants: No note named "Nobody Yet" exists. Create a person named "Nobody Yet", or pick another person.',
        ].join("\n"),
      );
    expect
      .soft(frontmatter(path).participants, "the link is saved")
      .toEqual(["[[Nobody Yet]]"]);
  });

  it("lists a note's link problems in get", () => {
    seedRelatedInteraction();
    const json = JSON.parse(
      ob("shelftype:get", `path=${formMeeting}`, "format=json"),
    ) as { problems: unknown };
    expect(json.problems).toEqual([
      {
        field: "participants",
        problem: 'No note named "Form Person" exists.',
        fix: 'Create a person named "Form Person", or pick another person.',
      },
    ]);
  });
});

describe("Period links", () => {
  it("shows period links to follow, not edit, and updates a stale one", () => {
    seedDaily(3);
    const result = evaluate(
      async ({ app, until, find, note, openNote, panelOf }, path) => {
        const view = await openNote(path, "source");
        const el = await panelOf(view, path);
        const row = () => find(el, '[data-field="previous"]');
        const problem = () =>
          row().querySelector<HTMLElement>(".shelftype-field-problem");
        const flagged = (await until(() => problem()))
          .querySelector<HTMLElement>(".shelftype-problem-text")
          ?.innerText.trim();
        const editable = {
          inputs: [...row().querySelectorAll<HTMLElement>("input")].filter(
            i => !i.closest(".shelftype-hidden"),
          ).length,
          removes: row().querySelectorAll(".shelftype-link-remove").length,
        };
        find<HTMLButtonElement>(
          problem()!,
          ".shelftype-field-problem-button",
        ).click();
        const saved = await until(
          () =>
            app.metadataCache.getFileCache(note(path))?.frontmatter
              ?.previous as string | undefined,
        );
        await until(() => !problem());
        const pills = [
          ...row().querySelectorAll<HTMLElement>(".shelftype-link-pill a"),
        ].map(a => a.innerText);
        const removes = row().querySelectorAll(".shelftype-link-remove").length;
        return { flagged, editable, saved, pills, removes };
      },
      daily(3),
    );
    expect(result).toEqual({
      flagged: 'This should link to "2026-12-01", the nearest earlier note.',
      editable: { inputs: 0, removes: 0 },
      saved: "[[2026-12-01]]",
      pills: ["2026-12-01"],
      removes: 0,
    });
  });
});

describe("Attachment suggestions", () => {
  it("picks distinct pictures during creation and adds another after reopening", () => {
    const path = "Album.md";
    const first = "objects/people/Portrait.PNG";
    const second = "objects/interactions/Portrait.PNG";
    reserve(
      "_meta/types/album",
      path,
      first,
      second,
      "Portrait.md",
      "Portrait.pdf",
    );
    const result = evaluate(
      async (
        { app, until, openForm, find, type, openNote, panelOf, note },
        path,
        first,
        second,
      ) => {
        await app.vault.createFolder("_meta/types/album");
        await app.vault.create(
          "_meta/types/album/type.md",
          `---
filename: "{{title}}"
folder: /
fields:
  - title
  - {name: related, type: link}
  - name: cover
    type: link
    extensions: [png]
  - name: pictures
    type: list
    of: {type: link, extensions: [png, webp]}
form: [title, related, cover, pictures]
---`,
        );
        for (const file of [first, second, "Portrait.md", "Portrait.pdf"])
          await app.vault.create(file, "");
        await until(() => app.commands.commands["shelftype:new-album"]);
        const pick = async (row: HTMLElement, target: string) => {
          const input = find<HTMLInputElement>(row, "input");
          input.focus();
          type(input, "portrait");
          const options = () => [
            ...document.querySelectorAll<HTMLElement>(".suggestion-item"),
          ];
          // Typing can replace the options opened by focus before an
          // awaited element is clicked. Pick from the current menu.
          const names = await until(
            () => {
              const items = options();
              const option = items.find(el => el.textContent === target);
              if (!option) return;
              const names = items.map(el => el.textContent);
              option.click();
              return names;
            },
            4000,
            "suggestion " + target,
          );
          const hasTarget = () =>
            [...row.querySelectorAll(".shelftype-link-pill a")].some(
              link => link.getAttribute("data-href") === target,
            );
          await until(hasTarget, 4000, "link pill for " + target);
          return names.sort();
        };
        const form = await openForm("shelftype:new-album");
        await until(() => document.activeElement === form.input("title"));
        type(form.input("title"), "Album");
        const notes = await pick(form.field("related"), "Portrait");
        const suggestions = await pick(form.field("cover"), first);
        await pick(form.field("pictures"), second);
        await form.save();
        await until(
          () => app.workspace.getActiveFile()?.path === path,
          5000,
          "created album",
        );
        await openNote("Portrait.md", "source");
        const panel = await panelOf(await openNote(path, "source"), path);
        const cover = find(panel, '[data-field="cover"]');
        const originalCover = find(
          cover,
          ".shelftype-link-pill a",
        ).getAttribute("data-href");
        find(cover, ".shelftype-link-remove").click();
        await until(() => document.activeElement === find(cover, "input"));
        await pick(cover, second);
        await until(
          () =>
            app.metadataCache.getFileCache(note(path))?.frontmatter?.cover ===
            `[[${second}]]`,
        );
        const row = find(panel, '[data-field="pictures"]');
        const existing = find(row, ".shelftype-link-pill a").getAttribute(
          "data-href",
        )!;
        const resolved = app.metadataCache.getFirstLinkpathDest(
          existing,
          path,
        )?.path;
        await pick(row, first);
        const pictures = () =>
          app.metadataCache.getFileCache(note(path))?.frontmatter?.pictures as
            string[] | undefined;
        await until(() => pictures()?.length === 2);
        type(find<HTMLInputElement>(row, "input"), "Portrait.pdf");
        find(row, ".shelftype-link-add").click();
        await until(() => pictures()?.length === 3);
        return { notes, suggestions, originalCover, resolved };
      },
      path,
      first,
      second,
    );
    expect(result).toEqual({
      notes: ["Portrait"],
      suggestions: [first, second].sort(),
      originalCover: first,
      resolved: second,
    });
    expect(frontmatter(path)).toMatchObject({
      related: "[[Portrait]]",
      cover: `[[${second}]]`,
      pictures: [`[[${second}]]`, `[[${first}]]`, "[[Portrait.pdf]]"],
    });
  });
});
