import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  evaluate,
  frontmatter,
  body,
  ob,
  waitFor,
  read,
  vault,
} from "./support/obsidian";
import { reserve, INTERACTIONS, PEOPLE } from "./support/fixtures";

type Outcome = { path?: string; types?: string[]; error?: string };

/** Creates a note as `type` with `added` types, through the service. */
function create(
  type: string,
  added: string[],
  values: Record<string, string>,
): Outcome {
  return evaluate(
    async ({ app, until }, type, added, values) => {
      const { registry, objects } = app.plugins.plugins.shelftype;
      try {
        const file = await objects.create(registry.get(type)!, values, {
          with: added.map(name => registry.get(name)!),
        });
        await until(() => objects.typesOf(file).length === added.length + 1);
        return {
          path: file.path,
          types: objects.typesOf(file).map(t => t.name),
        };
      } catch (error) {
        return { error: (error as Error).message };
      }
    },
    type,
    added,
    values,
  );
}

/** Writes a note and waits for Obsidian to read its frontmatter. */
function seedNote(path: string, content: string) {
  reserve(path);
  evaluate(
    async ({ app, until }, path, content) => {
      const file = await app.vault.create(path, content);
      await until(() => app.metadataCache.getFileCache(file)?.frontmatter);
    },
    path,
    content,
  );
}

function removeType(
  path: string,
  type: string,
  options: { fields?: "keep" | "remove" } = {},
): { path?: string; fields?: string[]; error?: string } {
  return evaluate(
    async ({ app }, path, type, options) => {
      try {
        return await app.plugins.plugins.shelftype.api.removeType(
          path,
          type,
          options,
        );
      } catch (error) {
        return { error: (error as Error).message };
      }
    },
    path,
    type,
    options,
  );
}

const exists = (path: string) => existsSync(join(vault, path));

describe("Creating a note as several types", () => {
  it("gives the note every type's tags and fields at the primary type's path", () => {
    const path = `${INTERACTIONS}/2026-12-21 Launch.md`;
    reserve(path);
    expect(
      create("interaction", ["web"], {
        title: "Launch",
        date: "2026-12-21",
        slug: "launch",
      }),
    ).toEqual({ path, types: ["interaction", "web"] });
    expect
      .soft(Object.entries(frontmatter(path)), "keys in type order")
      .toEqual([
        ["date", "2026-12-21"],
        ["title", "Launch"],
        ["tags", ["inbox", "interaction", "web"]],
        ["slug", "launch"],
      ]);
    expect.soft(body(path).trim(), "primary type's body").toBe("# Notes");
  });

  it("creates a note as two creatable types", () => {
    const path = `${PEOPLE}/Mary Somerville.md`;
    reserve(path);
    expect(
      create("person", ["interaction"], {
        first_name: "Mary",
        last_name: "Somerville",
        title: "First meeting",
      }),
    ).toEqual({ path, types: ["person", "interaction"] });
    expect(frontmatter(path).tags).toEqual(["inbox", "person", "interaction"]);
  });

  it("refuses a missing required field of an added type and creates nothing", () => {
    const path = `${PEOPLE}/Mary Somerville.md`;
    reserve(path);
    expect(
      create("person", ["interaction"], {
        first_name: "Mary",
        last_name: "Somerville",
      }).error,
    ).toMatch(/^title: this required field has no value/);
    expect(exists(path)).toBe(false);
  });

  it("refuses a periodic type as an added type and creates nothing", () => {
    const path = `${PEOPLE}/Mary Somerville.md`;
    reserve(path);
    expect(
      create("person", ["daily"], {
        first_name: "Mary",
        last_name: "Somerville",
      }).error,
    ).toMatch(/^with: "daily" is a daily type/);
    expect(exists(path)).toBe(false);
  });
});

describe("Removing a type", () => {
  const note = "Launch post.md";
  const seeded = [
    "---",
    "tags:",
    "  - inbox",
    "  - interaction",
    "  - web",
    "title: Launch",
    "slug: launch",
    "---",
    "Body stays",
    "",
  ].join("\n");

  it("removes the type's tag and keeps its values by default", () => {
    seedNote(note, seeded);
    expect(removeType(note, "web")).toEqual({ path: note, fields: ["slug"] });
    expect.soft(frontmatter(note)).toEqual({
      tags: ["inbox", "interaction"],
      title: "Launch",
      slug: "launch",
    });
    expect.soft(body(note)).toBe("Body stays\n");
  });

  it("deletes the values only the removed type defines when asked", () => {
    seedNote(note, seeded);
    expect(removeType(note, "web", { fields: "remove" })).toEqual({
      path: note,
      fields: ["slug"],
    });
    // Interaction defines title too, so it stays.
    expect(frontmatter(note)).toEqual({
      tags: ["inbox", "interaction"],
      title: "Launch",
    });
  });

  it("refuses a type the note does not have and leaves it as it was", () => {
    seedNote(note, seeded);
    expect(removeType(note, "person").error).toMatch(
      /is not a person note: its tags do not include "person"/,
    );
    expect(read(note)).toBe(seeded);
  });
});

describe("Creating a note as several types from the CLI", () => {
  it("takes the added types in with= and their fields as values flags", () => {
    const path = `${INTERACTIONS}/2026-12-21 Launch.md`;
    reserve(path);
    expect(
      ob(
        "shelftype:new:interaction",
        "with=web",
        "values.title=Launch",
        "values.date=2026-12-21",
        "values.slug=launch",
        "values.share",
      ),
    ).toBe(path);
    expect(frontmatter(path)).toEqual({
      date: "2026-12-21",
      title: "Launch",
      tags: ["inbox", "interaction", "web"],
      slug: "launch",
      share: true,
    });
  });

  it("refuses a field of a type that was not added", () => {
    const path = `${INTERACTIONS}/2026-12-21 Launch.md`;
    reserve(path);
    expect(
      ob(
        "shelftype:new:interaction",
        "values.title=Launch",
        "values.slug=launch",
      ),
    ).toMatch(/^Error: values\.slug: not a flag of this command\./);
    expect(exists(path)).toBe(false);
  });

  it("reports an unknown type in with= by name", () => {
    expect(
      ob("shelftype:new:interaction", "with=nope", "values.title=Launch"),
    ).toMatch(/^Error: with: there is no type named "nope"\. The types are: /);
  });
});

describe("Removing a type from the CLI", () => {
  const note = "Launch post.md";
  const seeded =
    "---\ntags: [inbox, interaction, web]\ntitle: Launch\nslug: launch\n---\n";

  it("keeps the type's own values and says how to delete them", () => {
    seedNote(note, seeded);
    expect(ob("shelftype:remove-type", `path=${note}`, "type=web")).toBe(
      `${note}\nKept slug, which only web defined. Run again with fields=remove to delete it.`,
    );
    expect(frontmatter(note)).toEqual({
      tags: ["inbox", "interaction"],
      title: "Launch",
      slug: "launch",
    });
  });

  it("deletes the type's own values with fields=remove", () => {
    seedNote(note, seeded);
    expect(
      ob("shelftype:remove-type", `path=${note}`, "type=web", "fields=remove"),
    ).toBe(`${note}\nDeleted slug: only web defined it.`);
    expect(frontmatter(note)).toEqual({
      tags: ["inbox", "interaction"],
      title: "Launch",
    });
  });

  it("refuses a type the note does not have", () => {
    seedNote(note, seeded);
    expect(ob("shelftype:remove-type", `path=${note}`, "type=person")).toMatch(
      /^Error: type: Launch post\.md is not a person note/,
    );
    expect(read(note)).toBe(seeded);
  });
});

describe("Creating a note as several types from the form", () => {
  it("offers every other type but periodic ones, mixins first", () => {
    expect(
      evaluate(async ({ closeModals, openForm }) => {
        const form = await openForm("shelftype:new-interaction");
        const offered = [
          ...form.modal.querySelectorAll<HTMLInputElement>("[data-type]"),
        ].map(box => box.dataset.type);
        await closeModals();
        return offered;
      }),
    ).toEqual(["web", "person"]);
  });

  it("asks for a chosen type's form fields and saves the note as both types", () => {
    const path = `${INTERACTIONS}/2026-12-21 Launch.md`;
    reserve(path);
    const labels = evaluate(async ({ app, until, openForm, find, type }) => {
      const form = await openForm("shelftype:new-interaction");
      find(form.modal, '[data-type="web"]').click();
      const labels = [
        ...form.modal.querySelectorAll<HTMLElement>(
          "[data-field] .shelftype-field-label",
        ),
      ].map(el => el.innerText);
      type(form.input("title"), "Launch");
      type(form.input("date"), "2026-12-21");
      type(form.input("slug"), "launch");
      await form.save();
      await until(
        () => app.workspace.getActiveFile()?.basename === "2026-12-21 Launch",
      );
      return labels;
    });
    expect
      .soft(labels, "interaction's form fields, then web's")
      .toEqual([
        "Title *",
        "Date *",
        "Participants",
        "Venue",
        "Summary",
        "Slug",
        "Description",
        "Published at",
        "Updated at",
        "Share",
      ]);
    expect.soft(frontmatter(path)).toEqual({
      date: "2026-12-21",
      title: "Launch",
      tags: ["inbox", "interaction", "web"],
      slug: "launch",
      // A form's checkbox always has a value.
      share: false,
    });
  });

  it("keeps what was typed while a type is ticked off and on again", () => {
    expect(
      evaluate(async ({ closeModals, openForm, find, type }) => {
        const form = await openForm("shelftype:new-interaction");
        const web = find(form.modal, '[data-type="web"]');
        type(form.input("title"), "Launch");
        web.click();
        type(form.input("slug"), "launch");
        web.click();
        const hidden = form.modal.querySelector('[data-field="slug"]') === null;
        web.click();
        const values = {
          hidden,
          title: form.input("title").value,
          slug: form.input("slug").value,
        };
        await closeModals();
        return values;
      }),
    ).toEqual({ hidden: true, title: "Launch", slug: "launch" });
  });
});

describe("Removing a type with the command", () => {
  const note = "Launch post.md";

  /** Opens the note and picks the type in the command's type picker. */
  function runCommand(label: string) {
    evaluate(
      async ({ app, until, openNote }, note, label) => {
        await openNote(note, "source");
        app.commands.executeCommandById("shelftype:remove-type");
        const item = await until(() =>
          [...document.querySelectorAll<HTMLElement>(".suggestion-item")].find(
            el => el.innerText.trim() === label,
          ),
        );
        item.click();
      },
      note,
      label,
    );
  }

  /** Clicks a button in the confirmation that removing a type asks for. */
  function answer(button: string) {
    return evaluate(async ({ until }, button) => {
      const modal = await until(() =>
        document.querySelector<HTMLElement>(".modal.shelftype-remove-type"),
      );
      const text = modal.querySelector("p")?.innerText;
      [...modal.querySelectorAll<HTMLButtonElement>("button")]
        .find(b => b.innerText === button)!
        .click();
      await until(() => !modal.isConnected);
      return text;
    }, button);
  }

  const withSlug =
    "---\ntags: [inbox, interaction, web]\ntitle: Launch\nslug: launch\n---\n";

  it("keeps the type's own values when asked to", async () => {
    seedNote(note, withSlug);
    runCommand("Web");
    expect(answer("Keep value")).toBe(
      "Only web defines slug. Keep its value in the note, or delete it?",
    );
    await waitFor("the web tag to go", () =>
      frontmatter(note).tags.includes("web") ? undefined : true,
    );
    expect(frontmatter(note)).toEqual({
      tags: ["inbox", "interaction"],
      title: "Launch",
      slug: "launch",
    });
  });

  it("deletes the type's own values when asked to", async () => {
    seedNote(note, withSlug);
    runCommand("Web");
    answer("Delete value");
    await waitFor("the web tag to go", () =>
      frontmatter(note).tags.includes("web") ? undefined : true,
    );
    expect(frontmatter(note)).toEqual({
      tags: ["inbox", "interaction"],
      title: "Launch",
    });
  });

  it("removes a type with no values of its own without asking", async () => {
    seedNote(note, "---\ntags: [interaction, web]\ntitle: Launch\n---\n");
    runCommand("Web");
    await waitFor("the web tag to go", () =>
      frontmatter(note).tags.includes("web") ? undefined : true,
    );
    expect
      .soft(
        evaluate(() => document.querySelector(".shelftype-remove-type")),
        "no confirmation",
      )
      .toBeNull();
    expect(frontmatter(note)).toEqual({
      tags: ["interaction"],
      title: "Launch",
    });
  });
});
