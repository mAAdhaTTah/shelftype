import { describe, it, expect } from "vitest";
import { evaluate } from "./support/obsidian";
import { reserve } from "./support/fixtures";

const GIZMO = "_meta/types/gizmo";
const DEFINITION = `${GIZMO}/type.md`;
const WIDGET = "_meta/types/widget";
/** A definition that loads with no problems. Line 4 is the size field. */
const VALID = "---\nfolder: objects/gizmos\nfields:\n  - name: size\n---\n";
/** The same, with a field type that does not exist on line 5. */
const BROKEN = VALID.replace(
  "  - name: size\n",
  "  - name: size\n    type: numbr\n",
);
const NUMBR = '"numbr" is not a field type, so the field is left out.';
const SHOW = 'run "Show problems in type definitions".';
/** How long typing has to pause, plus room for the reload. */
const SETTLE_MS = 1500 + 300 + 700;

/** Writes a type's definition, and waits until Shelftype has read it. */
function define(folder: string, text: string) {
  evaluate(
    async ({ app, until }, folder, text) => {
      const { registry } = app.plugins.plugins.shelftype;
      await app.vault.createFolder(folder);
      await app.vault.create(`${folder}/type.md`, text);
      await until(
        () =>
          registry.get(folder.split("/").pop()!) ||
          registry.problems.has(`${folder}/type.md`),
      );
    },
    folder,
    text,
  );
}

describe("Definition problem notices", () => {
  it("tells the author about a new problem once they stop typing", () => {
    reserve(GIZMO);
    define(GIZMO, VALID);
    const result = evaluate(
      async (
        {
          openSource,
          typeAt,
          problemNotices,
          clearNotices,
          until,
          awaitProblemNotices,
        },
        path,
      ) => {
        clearNotices();
        const view = await openSource(path);
        // About three seconds of typing, longer than the autosave delay.
        const stopped = await typeAt(view, 3, "\n    type: numbr", 600);
        const whileTyping = problemNotices();
        const after = await awaitProblemNotices();
        return { whileTyping, after, waited: Date.now() - stopped };
      },
      DEFINITION,
    );
    expect.soft(result.whileTyping, "no notice while typing").toEqual([]);
    expect
      .soft(result.after, "the notice names the file, the line and the problem")
      .toEqual([
        [
          `Shelftype: a problem in ${DEFINITION}:5`,
          NUMBR,
          `Click to see the fix, or ${SHOW}`,
        ].join("\n"),
      ]);
    expect
      .soft(result.waited, "the notice waits for typing to pause")
      .toBeGreaterThanOrEqual(1500);
  });

  it("shows one notice at a time", () => {
    reserve(GIZMO);
    define(GIZMO, VALID);
    const notices = evaluate(
      async (
        { openSource, typeAt, problemNotices, clearNotices, until },
        path,
      ) => {
        clearNotices();
        const view = await openSource(path);
        await typeAt(view, 3, "\n    type: numbr");
        await until(() => problemNotices().length === 1);
        await typeAt(view, 4, "\n  - name: when\n    type: dat");
        // The first fades out as the second arrives.
        await until(
          () =>
            problemNotices().length === 1 &&
            problemNotices()[0]!.includes('"dat"'),
        );
        return problemNotices();
      },
      DEFINITION,
    );
    expect
      .soft(
        notices,
        "the second notice replaces the first, and is only about what is new",
      )
      .toEqual([
        [
          `Shelftype: a problem in ${DEFINITION}:7`,
          '"dat" is not a field type, so the field is left out.',
          `Click to see the fix, or ${SHOW}`,
        ].join("\n"),
      ]);
  });

  it("says nothing about problems that were already there", () => {
    reserve(GIZMO);
    define(GIZMO, BROKEN);
    const notices = evaluate(
      async (
        { app, openSource, typeAt, problemNotices, clearNotices, until, sleep },
        path,
        settle,
      ) => {
        // Writing the broken file from outside the editor is news.
        await until(() => problemNotices().length > 0);
        clearNotices();
        const view = await openSource(path);
        // A label above the problem moves it down a line.
        await typeAt(view, 1, "\nlabel: Gizmo thing");
        const { registry } = app.plugins.plugins.shelftype;
        await until(() => registry.get("gizmo")?.label === "Gizmo thing");
        await sleep(settle);
        return {
          notices: problemNotices(),
          line: registry.problems.get(path)?.[0]?.line,
        };
      },
      DEFINITION,
      SETTLE_MS,
    );
    expect
      .soft(notices, "the old problem, now a line lower, is not news")
      .toEqual({ notices: [], line: 6 });
  });

  it("says nothing while a new type's folder and definition are written", () => {
    reserve(GIZMO);
    evaluate(({ clearNotices }) => clearNotices());
    define(GIZMO, VALID);
    const notices = evaluate(async ({ problemNotices, sleep }, settle) => {
      await sleep(settle);
      return problemNotices();
    }, SETTLE_MS);
    expect(notices, "the folder is not missing its definition").toEqual([]);
  });

  it("tells at once about a problem written while the definition is closed", () => {
    reserve(GIZMO);
    define(GIZMO, VALID);
    const result = evaluate(
      async (
        { app, note, problemNotices, clearNotices, until, awaitProblemNotices },
        path,
        text,
      ) => {
        clearNotices();
        const written = Date.now();
        await app.vault.modify(note(path), text);
        const notices = await awaitProblemNotices();
        return { notices, waited: Date.now() - written };
      },
      DEFINITION,
      BROKEN,
    );
    expect
      .soft(result.notices[0]?.split("\n").slice(0, 2), "the notice")
      .toEqual([`Shelftype: a problem in ${DEFINITION}:5`, NUMBR]);
    expect.soft(result.waited, "with no typing to wait for").toBeLessThan(1500);
  });

  it("tells at once about a problem written while the definition is open", () => {
    reserve(GIZMO);
    define(GIZMO, VALID);
    const result = evaluate(
      async (
        {
          app,
          note,
          openSource,
          problemNotices,
          clearNotices,
          until,
          awaitProblemNotices,
        },
        path,
        text,
      ) => {
        const view = await openSource(path);
        clearNotices();
        await app.vault.modify(note(path), text);
        await until(() => view.editor.getValue() === text);
        return awaitProblemNotices();
      },
      DEFINITION,
      BROKEN,
    );
    expect
      .soft(result[0]?.split("\n")[0], "an agent's write is news too")
      .toBe(`Shelftype: a problem in ${DEFINITION}:5`);
  });

  it("names a problem a change causes in another definition", () => {
    reserve(GIZMO, WIDGET);
    define(WIDGET, "---\nfolder: objects/widgets\n---\n");
    define(
      GIZMO,
      "---\nfolder: objects/gizmos\nfields:\n  - name: part\n    type: link\n    to: widget\n---\n",
    );
    const notices = evaluate(
      async (
        { app, problemNotices, clearNotices, until, awaitProblemNotices },
        widget,
      ) => {
        clearNotices();
        await app.vault.delete(app.vault.getAbstractFileByPath(widget)!, true);
        return awaitProblemNotices();
      },
      WIDGET,
    );
    expect
      .soft(
        notices[0]?.split("\n").slice(0, 2),
        "deleting widget breaks the link in gizmo",
      )
      .toEqual([
        `Shelftype: a problem in ${DEFINITION}:6`,
        'The link points at the type "widget", which is not defined, so the note picker offers every note in the vault.',
      ]);
  });

  it("opens the problem list when the notice is clicked", () => {
    reserve(GIZMO);
    define(GIZMO, BROKEN);
    const listed = evaluate(async ({ until, closeModals }) => {
      const notice = await until(() =>
        document.querySelector<HTMLElement>(".shelftype-problem-notice"),
      );
      notice.click();
      const modal = await until(() =>
        document.querySelector<HTMLElement>(".shelftype-problem-list"),
      );
      const rows = [
        ...modal.querySelectorAll<HTMLElement>(".shelftype-problem-location"),
      ].map(el => el.innerText);
      await closeModals();
      return rows;
    });
    expect
      .soft(listed, "the list shows the problem")
      .toEqual([`${DEFINITION}:5  (fields › size › type)`]);
  });
});

describe("Problem list", () => {
  it("opens a problem's file at its line", () => {
    reserve(GIZMO);
    define(GIZMO, BROKEN);
    const opened = evaluate(
      async ({ app, until, sleep, clearNotices, problemBanner }, path) => {
        clearNotices();
        await app.workspace
          .getLeaf(false)
          .openFile(app.vault.getFileByPath("objects/people/Ada Lovelace.md")!);
        app.commands.executeCommandById("shelftype:show-problems");
        const modal = await until(() =>
          document.querySelector<HTMLElement>(".shelftype-problem-list"),
        );
        const row = [
          ...modal.querySelectorAll<HTMLElement>(".suggestion-item"),
        ].find(el => el.innerText.includes(path));
        row!.click();
        const view = await until(() => {
          const leaf = app.workspace.getMostRecentLeaf();
          const view = leaf?.view as
            import("obsidian").MarkdownView | undefined;
          return view?.file?.path === path ? view : null;
        });
        // Give the banner time to follow the switch to source mode.
        await sleep(500);
        return {
          cursor: view.editor.getCursor().line + 1,
          source: view.getState().source === true,
          banner: problemBanner(view)?.inEditor ?? false,
        };
      },
      DEFINITION,
    );
    expect
      .soft(
        opened,
        "the line is shown as written, with the cursor on it, under the banner",
      )
      .toEqual({ cursor: 5, source: true, banner: true });
  });

  it("says there are no problems when there are none", () => {
    const shown = evaluate(async ({ app, clearNotices, sleep }) => {
      clearNotices();
      app.commands.executeCommandById("shelftype:show-problems");
      await sleep(300);
      return {
        modal: document.querySelector(".shelftype-problem-list") !== null,
        notices: [...document.querySelectorAll<HTMLElement>(".notice")].map(
          n => n.innerText,
        ),
      };
    });
    expect.soft(shown).toEqual({
      modal: false,
      notices: ["Shelftype found no problems in the type definitions."],
    });
  });
});

describe("Definition banner", () => {
  it("lists a definition's problems at the top of type.md", () => {
    reserve(GIZMO);
    define(
      GIZMO,
      BROKEN.replace(
        "folder: objects/gizmos\n",
        "folder: objects/gizmos\nicn: box\n",
      ),
    );
    const shown = evaluate(
      async ({ openSource, openNote, problemBanner, until }, path) => {
        const source = await openSource(path);
        const inSource = await until(() => problemBanner(source));
        const preview = await openNote(path, "preview");
        const inPreview = await until(() => problemBanner(preview));
        const strip = ({
          el: _el,
          ...rest
        }: NonNullable<ReturnType<typeof problemBanner>>) => rest;
        return { source: strip(inSource), preview: strip(inPreview) };
      },
      DEFINITION,
    );
    expect.soft(shown.source, "above the text in source mode").toMatchObject({
      inEditor: true,
      beforeText: true,
      title: "Shelftype found 2 problems in this file",
      lines: [3, 6],
    });
    expect
      .soft(
        shown.source.rows[1],
        "each row gives the line, the place, the problem and the fix",
      )
      .toBe(
        [
          "Line 6 · fields › size › type",
          NUMBR,
          'Fix: Did you mean "number"? The choices are: text, textarea, number, boolean, date, datetime, select, link, list, object, tags.',
        ].join("\n"),
      );
    expect.soft(shown.preview, "in the header in reading view").toMatchObject({
      inHeader: true,
      lines: [3, 6],
    });
  });

  it("jumps to a problem's line when a row is clicked", () => {
    reserve(GIZMO);
    define(GIZMO, BROKEN);
    const results = evaluate(
      async ({ openSource, openNote, problemBanner, until, sleep }, path) => {
        const click = async (view: Awaited<ReturnType<typeof openSource>>) => {
          const banner = await until(() => problemBanner(view));
          banner.el
            .querySelector<HTMLElement>(
              '.shelftype-problem-banner-row[data-line="5"]',
            )!
            .click();
          await until(
            () =>
              view.getMode() === "source" && view.editor.getCursor().line === 4,
          );
          // Give the banner time to follow a switch to source mode.
          await sleep(500);
          return {
            cursor: view.editor.getCursor().line + 1,
            source: view.getState().source === true,
            banner: problemBanner(view)?.inEditor ?? false,
          };
        };
        const source = await openSource(path);
        source.editor.setCursor({ line: 0, ch: 0 });
        const fromSource = await click(source);
        const fromReading = await click(await openNote(path, "preview"));
        return { fromSource, fromReading };
      },
      DEFINITION,
    );
    const expected = { cursor: 5, source: true, banner: true };
    expect.soft(results.fromSource, "in source mode").toEqual(expected);
    expect
      .soft(
        results.fromReading,
        "from reading view, the line is shown as written, under the banner",
      )
      .toEqual(expected);
  });

  it("goes away when the problems are fixed", () => {
    reserve(GIZMO);
    define(GIZMO, BROKEN);
    const gone = evaluate(
      async ({ app, note, openSource, problemBanner, until }, path, text) => {
        const view = await openSource(path);
        await until(() => problemBanner(view));
        await app.vault.modify(note(path), text);
        return until(() => problemBanner(view) === null);
      },
      DEFINITION,
      VALID,
    );
    expect.soft(gone).toBe(true);
  });
});
