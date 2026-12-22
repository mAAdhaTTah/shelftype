import { describe, it, expect } from "vitest";
import {
  ob,
  evaluate,
  waitFor,
  sleep,
  frontmatter,
  body,
  read,
} from "./support/obsidian";
import {
  reserve,
  seedPrimaryInteraction,
  cliInteraction,
  INTERACTIONS,
  DAILY,
} from "./support/fixtures";

const eventNote = `${INTERACTIONS}/2026-12-21 Planning sync.md`;
const eventValues = {
  "event-id": "evt_apply",
  date: "2026-12-21",
  title: "Planning sync",
  summary: "From the calendar",
};
const eventFrontmatter = [
  ["event-id", "evt_apply"],
  ["date", "2026-12-21"],
  ["title", "Planning sync"],
  ["summary", "From the calendar"],
  ["tags", ["inbox", "interaction"]],
];

/** Starts applyType in Obsidian; `applied()` reads how it settled. */
function startApply(path: string, type: string, options: unknown) {
  evaluate(
    ({ app }, path, type, options) => {
      const w = window as unknown as Record<string, unknown>;
      w.__applied = undefined;
      app.plugins.plugins.shelftype.api
        .applyType(path, type, options as object)
        .then(
          result => (w.__applied = result),
          (error: Error) => (w.__applied = { error: error.message }),
        );
    },
    path,
    type,
    options as never,
  );
}
/**
 * Creates an empty note and starts applyType on it in one step, inside
 * apply-on-create's wait, as a calendar plugin's template does.
 */
function createAndApply(path: string, type: string, options: unknown) {
  evaluate(
    async ({ app }, path, type, options) => {
      const w = window as unknown as Record<string, unknown>;
      w.__applied = undefined;
      await app.vault.create(path, "");
      app.plugins.plugins.shelftype.api
        .applyType(path, type, options as object)
        .then(
          result => (w.__applied = result),
          (error: Error) => (w.__applied = { error: error.message }),
        );
    },
    path,
    type,
    options as never,
  );
}
const applied = () =>
  waitFor("applyType to settle", () =>
    evaluate(
      () =>
        (window as unknown as Record<string, unknown>).__applied as
          { path?: string; cancelled?: true; error?: string } | undefined,
    ),
  );

describe("Applying a type", () => {
  it("fills a note from values and moves it to the type's folder and name", async () => {
    reserve("Loose note.md", eventNote);
    evaluate(async ({ app }) => {
      await app.vault.create("Loose note.md", "");
    });
    startApply("Loose note.md", "interaction", { values: eventValues });
    expect(await applied()).toEqual({ path: eventNote });
    expect
      .soft(Object.entries(frontmatter(eventNote)), "keys in field order")
      .toEqual(eventFrontmatter);
    expect.soft(body(eventNote).trim(), "body template").toBe("# Notes");
  });

  it("keeps the given values when apply-on-create fills the note first", async () => {
    reserve(`${INTERACTIONS}/Untitled.md`, eventNote);
    evaluate(async ({ app }, path) => {
      await app.vault.create(path, "");
    }, `${INTERACTIONS}/Untitled.md`);
    await waitFor("apply-on-create to fill the empty note", () =>
      read(`${INTERACTIONS}/Untitled.md`).includes("interaction"),
    );
    startApply(`${INTERACTIONS}/Untitled.md`, "interaction", {
      values: eventValues,
    });
    expect(await applied()).toEqual({ path: eventNote });
    expect
      .soft(Object.entries(frontmatter(eventNote)), "one frontmatter block")
      .toEqual(eventFrontmatter);
    expect.soft(body(eventNote).trim(), "body template once").toBe("# Notes");
  });

  it("fills an event note from inside a calendar-style Templater run", async () => {
    // As the Google Calendar plugin does: create the note empty in the
    // type's folder, open it, and append a template to it with Templater.
    const created = `${INTERACTIONS}/2026-12-21 Calendar title.md`;
    reserve("Calendar event template.md", created, eventNote);
    const template = `<%*
await app.plugins.plugins.shelftype.api.applyType(tp.config.target_file, "interaction", {
  values: ${JSON.stringify(eventValues)},
});
-%>`;
    evaluate(
      async ({ app }, created, template) => {
        const source = await app.vault.create(
          "Calendar event template.md",
          template,
        );
        const note = await app.vault.create(created, "");
        const leaf = app.workspace.getLeaf(true);
        await leaf.openFile(note, { state: { mode: "source" }, active: true });
        app.workspace.setActiveLeaf(leaf, { focus: true });
        const templater = (
          app.plugins.plugins["templater-obsidian"] as {
            templater: {
              append_template_to_active_file(file: unknown): Promise<void>;
            };
          }
        ).templater;
        await templater.append_template_to_active_file(source);
      },
      created,
      template,
    );
    await waitFor("the note to be renamed", () =>
      evaluate(({ app }, path) => !!app.vault.getFileByPath(path), eventNote),
    );
    // Give Templater's append and a late apply-on-create time to land.
    await sleep(1500);
    expect
      .soft(Object.entries(frontmatter(eventNote)), "frontmatter survives")
      .toEqual(eventFrontmatter);
    expect
      .soft(body(eventNote).trim(), "nothing appended after the body")
      .toBe("# Notes");
    expect
      .soft(
        evaluate(({ app }) => app.workspace.getActiveFile()?.path),
        "the renamed note stays open",
      )
      .toBe(eventNote);
  });

  it("runs the body's Templater tags after an outer Templater run ends", async () => {
    const day = `${DAILY}/2026-12-09.md`;
    reserve(
      "Loose day.md",
      "Daily caller template.md",
      "Loose day caller.md",
      day,
    );
    const template = `<%*
await app.plugins.plugins.shelftype.api.applyType("Loose day.md", "daily", {
  values: { date: "2026-12-09" },
});
-%>`;
    evaluate(async ({ app }, template) => {
      const source = await app.vault.create(
        "Daily caller template.md",
        template,
      );
      await app.vault.create("Loose day.md", "");
      const holder = await app.vault.create("Loose day caller.md", "");
      const leaf = app.workspace.getLeaf(true);
      await leaf.openFile(holder, { state: { mode: "source" }, active: true });
      const templater = (
        app.plugins.plugins["templater-obsidian"] as {
          templater: {
            append_template_to_active_file(file: unknown): Promise<void>;
          };
        }
      ).templater;
      await templater.append_template_to_active_file(source);
    }, template);
    await waitFor("the note to move to its period", () =>
      evaluate(({ app }, day) => !!app.vault.getFileByPath(day), day),
    );
    await waitFor(
      "Templater to run the daily body's tags",
      () => !read(day).includes("<%"),
      15000,
    );
    expect.soft(read(day), "the tag's output").toMatch(/Written on a \w+day\./);
    expect.soft(frontmatter(day).date, "the period's date").toBe("2026-12-09");
  });

  it("refuses a name that is taken and leaves the note as it was", () => {
    seedPrimaryInteraction();
    reserve("Clash.md");
    evaluate(async ({ app }) => {
      await app.vault.create("Clash.md", "keep me");
    });
    startApply("Clash.md", "interaction", {
      values: { date: "2026-12-03", title: "1:1 Cli Person" },
    });
    return applied().then(result => {
      expect
        .soft(result.error, "names the note in the way")
        .toMatch(`A note already exists at ${cliInteraction}`);
      expect.soft(read("Clash.md"), "untouched").toBe("keep me");
    });
  });

  it("leaves a new empty note in the type's folder empty when the name is taken", async () => {
    seedPrimaryInteraction();
    const path = `${INTERACTIONS}/Taken name.md`;
    reserve(path);
    createAndApply(path, "interaction", {
      values: { date: "2026-12-03", title: "1:1 Cli Person" },
    });
    expect((await applied()).error).toMatch(
      `A note already exists at ${cliInteraction}`,
    );
    // Longer than apply-on-create waits before filling an empty note.
    await sleep(1000);
    expect(read(path)).toBe("");
  });

  it("leaves a new empty note in the type's folder empty when a value is refused", async () => {
    const path = `${INTERACTIONS}/Refused value.md`;
    reserve(path);
    createAndApply(path, "interaction", { values: { colour: "red" } });
    expect((await applied()).error).toMatch(
      /^colour: the type "interaction" has no such field/,
    );
    // Longer than apply-on-create waits before filling an empty note.
    await sleep(1000);
    expect(read(path)).toBe("");
  });

  it("refuses a value for a field the type does not define", async () => {
    reserve("Unknown field.md");
    evaluate(async ({ app }) => {
      await app.vault.create("Unknown field.md", "");
    });
    startApply("Unknown field.md", "interaction", {
      values: { colour: "red" },
    });
    expect((await applied()).error).toMatch(
      /^colour: the type "interaction" has no such field/,
    );
    expect(read("Unknown field.md")).toBe("");
  });

  it("only fills empty keys and keeps the note in place for a mixin", () => {
    reserve("Mixed.md");
    evaluate(async ({ app }) => {
      await app.vault.create(
        "Mixed.md",
        "---\nslug: own\nauthor: Me\n---\nBody stays\n",
      );
    });
    startApply("Mixed.md", "web", {
      values: { slug: "given", title: "Web title" },
      frontmatter: "fill-empty",
    });
    return applied().then(result => {
      expect.soft(result).toEqual({ path: "Mixed.md" });
      expect
        .soft(Object.entries(frontmatter("Mixed.md")), "own keys keep order")
        .toEqual([
          ["slug", "own"],
          ["author", "Me"],
          ["title", "Web title"],
          ["tags", ["web"]],
        ]);
      expect.soft(body("Mixed.md")).toBe("Body stays\n");
    });
  });
});

describe("Applying a type through its form", () => {
  it("asks for the form fields, prefilled, and saves them to the note", async () => {
    reserve("Form target.md", eventNote);
    evaluate(async ({ app }) => {
      await app.vault.create("Form target.md", "");
    });
    startApply("Form target.md", "interaction", {
      values: eventValues,
      form: true,
    });
    const form = evaluate(async ({ until, find, type }) => {
      const modal = await until(() =>
        document.querySelector<HTMLElement>(".modal.shelftype-form"),
      );
      const field = (name: string) => find(modal, `[data-field="${name}"]`);
      const title = find<HTMLInputElement>(field("title"), "input").value;
      type(find<HTMLSelectElement>(field("venue"), "select"), "zoom");
      const labels = [
        ...modal.querySelectorAll<HTMLElement>(
          "[data-field] .shelftype-field-label",
        ),
      ].map(el => el.innerText);
      const heading = find(modal, ".modal-title").innerText;
      const button = find(modal, ".shelftype-form-submit").innerText;
      find(modal, ".shelftype-form-submit").click();
      return { title, labels, heading, button };
    });
    expect.soft(form).toEqual({
      title: "Planning sync",
      labels: ["Title *", "Date *", "Participants", "Venue", "Summary"],
      heading: "Interaction",
      button: "Save",
    });
    expect(await applied()).toEqual({ path: eventNote });
    expect(frontmatter(eventNote)).toMatchObject({
      "event-id": "evt_apply",
      venue: "zoom",
    });
  });

  it("leaves the note untouched when the form is cancelled", async () => {
    const path = `${INTERACTIONS}/Waiting.md`;
    reserve(path);
    evaluate(async ({ app }, path) => {
      await app.vault.create(path, "");
    }, path);
    startApply(path, "interaction", { values: eventValues, form: true });
    evaluate(async ({ until }) => {
      await until(() => document.querySelector(".modal.shelftype-form"));
    });
    // Longer than apply-on-create waits before filling an empty note.
    await sleep(1000);
    expect.soft(read(path), "apply-on-create stays off while open").toBe("");
    evaluate(async ({ closeModals }) => {
      await closeModals();
    });
    expect(await applied()).toEqual({ path, cancelled: true });
    expect(read(path)).toBe("");
  });
});

describe("Applying a type from the CLI", () => {
  it("applies field flags and options and prints the path", () => {
    reserve("Cli target.md", eventNote);
    evaluate(async ({ app }) => {
      await app.vault.create("Cli target.md", "");
    });
    expect(
      ob(
        "shelftype:apply:interaction",
        "path=Cli target.md",
        "values.event-id=evt_apply",
        "values.date=2026-12-21",
        "values.title=Planning sync",
        "values.summary=From the calendar",
      ),
    ).toBe(eventNote);
    expect(Object.entries(frontmatter(eventNote))).toEqual(eventFrontmatter);
  });

  it("reports a bad option value by name", () => {
    reserve("Cli bad.md");
    evaluate(async ({ app }) => {
      await app.vault.create("Cli bad.md", "");
    });
    expect(
      ob(
        "shelftype:apply:interaction",
        "path=Cli bad.md",
        "values.title=x",
        "location=elsewhere",
      ),
    ).toMatch(/^Error: location: expected one of move, rename, keep/);
    expect(read("Cli bad.md")).toBe("");
  });
});
