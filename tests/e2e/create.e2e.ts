import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  type Data,
  body,
  evaluate,
  frontmatter,
  read,
  settled,
  startApi,
  vault,
} from "./support/obsidian";
import { reserve, DAILY, PEOPLE } from "./support/fixtures";

const apiPerson = `${PEOPLE}/Api Person.md`;
const ada = `${PEOPLE}/Ada Lovelace.md`;
const exists = (path: string) => existsSync(join(vault, path));

/** Runs createObject to the end, with no form to drive. */
async function createObject(type: string, options: { [key: string]: Data }) {
  startApi("createObject", type, options);
  return settled();
}

describe("Creating a note through the API", () => {
  it("creates a person from values and resolves with its path", async () => {
    reserve(apiPerson);
    expect(
      await createObject("person", {
        values: { first_name: "Api", last_name: "Person", company: "Engines" },
      }),
    ).toEqual({ path: apiPerson, existed: false });
    expect(frontmatter(apiPerson)).toMatchObject({
      first_name: "Api",
      last_name: "Person",
      company: "Engines",
      tags: ["inbox", "person"],
    });
  });

  it("rejects a value that is not a field and creates nothing", async () => {
    const result = await createObject("person", {
      values: { first_name: "Api", last_name: "Person", nickname: "Apey" },
    });
    expect(result.error).toContain(
      'nickname: the type "person" has no such field',
    );
    expect(exists(apiPerson)).toBe(false);
  });

  it("rejects a name that is taken and leaves that note as it was", async () => {
    const before = read(ada);
    const result = await createObject("person", {
      values: { first_name: "Ada", last_name: "Lovelace" },
    });
    expect(result.error).toContain(`A note already exists at ${ada}`);
    expect(read(ada)).toBe(before);
  });

  it("creates a daily note for the given date, with content after the template", async () => {
    const path = `${DAILY}/2026-11-15.md`;
    reserve(path);
    expect(
      await createObject("daily", {
        date: "2026-11-15",
        content: "Written by a script.",
      }),
    ).toEqual({ path, existed: false });
    expect.soft(frontmatter(path)).toMatchObject({ date: "2026-11-15" });
    expect(body(path)).toContain("Written by a script.");
  });

  it("rejects a date that is not YYYY-MM-DD before writing anything", async () => {
    const result = await createObject("daily", { date: "2026-13-01" });
    expect(result.error).toContain(
      'date: expected a date as YYYY-MM-DD, got "2026-13-01"',
    );
  });

  it("creates a person that is also a web page", async () => {
    reserve(apiPerson);
    expect(
      await createObject("person", {
        values: { first_name: "Api", last_name: "Person", slug: "api-person" },
        with: ["web"],
      }),
    ).toEqual({ path: apiPerson, existed: false });
    expect(frontmatter(apiPerson)).toMatchObject({
      slug: "api-person",
      tags: ["inbox", "person", "web"],
    });
  });

  it("rejects a mixin as the type", async () => {
    const result = await createObject("web", {
      values: { slug: "loose" },
    });
    expect(result.error).toContain("it is a mixin");
  });

  it("opens the new note when asked", async () => {
    reserve(apiPerson);
    await createObject("person", {
      values: { first_name: "Api", last_name: "Person" },
      open: true,
    });
    expect(
      evaluate(({ app }) => app.workspace.getActiveFile()?.path ?? null),
    ).toBe(apiPerson);
  });
});

describe("Creating a note through the API form", () => {
  it("asks for the form fields, prefilled, and creates the note", async () => {
    reserve(apiPerson);
    startApi("createObject", "person", {
      values: { first_name: "Api", last_name: "Person" },
      form: ["first_name", "last_name", "company"],
    });
    const form = evaluate(async ({ until, find, type }) => {
      const modal = await until(() =>
        document.querySelector<HTMLElement>(".modal.shelftype-form"),
      );
      const input = (name: string) =>
        find<HTMLInputElement>(find(modal, `[data-field="${name}"]`), "input");
      const first = input("first_name").value;
      type(input("company"), "Engines");
      const heading = find(modal, ".modal-title").innerText;
      const button = find(modal, ".shelftype-form-submit").innerText;
      find(modal, ".shelftype-form-submit").click();
      return { first, heading, button };
    });
    expect
      .soft(form)
      .toEqual({ first: "Api", heading: "New person", button: "Create" });
    expect(await settled()).toEqual({ path: apiPerson, existed: false });
    expect(frontmatter(apiPerson)).toMatchObject({ company: "Engines" });
  });

  it("creates nothing when the form is cancelled", async () => {
    startApi("createObject", "person", {
      values: { first_name: "Api", last_name: "Person" },
      form: true,
    });
    evaluate(async ({ until, closeModals }) => {
      await until(() => document.querySelector(".modal.shelftype-form"));
      await closeModals();
    });
    expect(await settled()).toEqual({ cancelled: true });
    expect(exists(apiPerson)).toBe(false);
  });

  it("keeps the form open when the name is taken", async () => {
    reserve(apiPerson);
    startApi("createObject", "person", {
      values: { first_name: "Ada", last_name: "Lovelace" },
      form: true,
    });
    const error = evaluate(async ({ until, find, type }) => {
      const modal = await until(() =>
        document.querySelector<HTMLElement>(".modal.shelftype-form"),
      );
      find(modal, ".shelftype-form-submit").click();
      const error = await until(
        () => find(modal, ".shelftype-form-error").innerText,
      );
      const input = (name: string) =>
        find<HTMLInputElement>(find(modal, `[data-field="${name}"]`), "input");
      type(input("first_name"), "Api");
      type(input("last_name"), "Person");
      find(modal, ".shelftype-form-submit").click();
      return error;
    });
    expect.soft(error).toContain(`A note already exists at ${ada}`);
    expect(await settled()).toEqual({ path: apiPerson, existed: false });
  });
});
