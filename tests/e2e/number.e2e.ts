import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { evaluate, frontmatter, ob, read, waitFor } from "./support/obsidian";
import { formPerson, reserve, seedPerson } from "./support/fixtures";

describe("Number fields", () => {
  beforeEach(() => {
    const path = "_meta/types/person/type.md";
    const original = read(path);
    const load = (content: string, ranked: boolean) =>
      evaluate(
        async ({ app, note, until }, path, content, ranked) => {
          await app.vault.modify(note(path), content);
          await until(
            () =>
              app.plugins.plugins.shelftype.registry
                .get("person")
                ?.form.includes("rank") === ranked,
          );
        },
        path,
        content,
        ranked,
      );
    onTestFinished(() => load(original, false));
    load(
      original
        .replace(
          "fields:\n",
          "fields:\n  - { name: rank, type: number, min: 1, max: 5, step: 1 }\n",
        )
        .replace("form:\n", "form:\n  - rank\n"),
      true,
    );
  });

  it("keeps the creation form open for a fractional rank and saves a corrected rank", () => {
    reserve(formPerson);
    const result = evaluate(async ({ openForm, type, find }) => {
      const form = await openForm("shelftype:new-person");
      type(form.input("first_name"), "Form");
      type(form.input("last_name"), "Person");
      const input = form.input("rank");
      type(input, "2.5");
      // Browser validation runs before the form's submit event.
      let error = "";
      input.addEventListener("invalid", () => {
        error = input.validationMessage;
      });
      find(form.modal, ".shelftype-form-submit").click();
      type(input, "5");
      await form.save();
      return { error, limits: [input.min, input.max, input.step] };
    });
    expect(result.limits).toEqual(["1", "5", "1"]);
    expect(result.error).toContain("steps of 1 from 1");
    expect(frontmatter(formPerson).rank).toBe(5);
  });

  it("reports an old rank and keeps it through a rejected panel edit until corrected", async () => {
    seedPerson({ rank: 7 });
    const before = read(formPerson);
    expect(ob("shelftype:check-notes", "type=person")).toContain(
      "7 is not a number at most 5",
    );
    expect(read(formPerson)).toBe(before);
    const warning = evaluate(
      async ({ openNote, panelOf, find, type }, path) => {
        const panel = await panelOf(await openNote(path, "source"), path);
        const input = find<HTMLInputElement>(
          panel,
          '[data-field="rank"] input',
        );
        type(input, "0");
        const warning = input.validationMessage;
        type(
          find<HTMLInputElement>(panel, '[data-field="first_name"] input'),
          "Edited",
        );
        return warning;
      },
      formPerson,
    );
    expect(warning).toContain("at least 1");
    await waitFor(
      "the other edit",
      () => frontmatter(formPerson).first_name === "Edited",
    );
    expect(frontmatter(formPerson).rank).toBe(7);
    evaluate(async ({ openNote, panelOf, find, type }, path) => {
      const panel = await panelOf(await openNote(path, "source"), path);
      type(find<HTMLInputElement>(panel, '[data-field="rank"] input'), "1");
    }, formPerson);
    await waitFor(
      "the corrected rank",
      () => frontmatter(formPerson).rank === 1,
    );
  });

  it("rejects CLI and API writes without changing the note", () => {
    seedPerson({ rank: 3 });
    const before = read(formPerson);
    expect(
      ob("shelftype:set:person", `path=${formPerson}`, "values.rank=6"),
    ).toContain("rank: expected a number at most 5");
    expect(
      evaluate(async ({ app }, path) => {
        try {
          await app.plugins.plugins.shelftype.api.setFields(path, "person", {
            rank: 1.5,
          });
        } catch (error) {
          return String(error);
        }
      }, formPerson),
    ).toContain("steps of 1 from 1");
    expect(read(formPerson)).toBe(before);
  });
});
