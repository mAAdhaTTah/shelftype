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
          `fields:
  - { name: rank, type: number, min: 1, max: 5, step: 1 }
  - name: ratings
    type: list
    of:
      type: object
      fields:
        - { name: score, type: number, max: 5 }
        - name: label
`,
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
      const warning = () =>
        form.field("rank").querySelector(".shelftype-field-problem")
          ?.textContent;
      form.input("last_name").focus();
      input.value = "2.5";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      const typing = warning();
      let prevented = false;
      input.addEventListener("invalid", event => {
        prevented = event.defaultPrevented;
      });
      find(form.modal, ".shelftype-form-submit").click();
      const error = warning();
      const focused = document.activeElement === input;
      type(input, "5");
      const corrected = warning();
      await form.save();
      return {
        prevented,
        typing,
        error,
        focused,
        corrected,
        limits: [input.min, input.max, input.step],
      };
    });
    expect(result.limits).toEqual(["1", "5", "1"]);
    expect(result.prevented).toBe(true);
    expect(result.typing).toBeUndefined();
    expect(result.focused).toBe(true);
    expect(result.error).toBe("Enter a whole number between 1 and 5.");
    expect(result.corrected).toBeUndefined();
    expect(frontmatter(formPerson).rank).toBe(5);
  });

  it("reports an old rank and keeps it through a rejected panel edit until corrected", async () => {
    seedPerson({ rank: 7 });
    const before = read(formPerson);
    expect(ob("shelftype:check-notes", "type=person")).toContain(
      "7 is not a number between 1 and 5",
    );
    expect(read(formPerson)).toBe(before);
    const warning = evaluate(
      async ({ openNote, panelOf, find, type }, path) => {
        const panel = await panelOf(await openNote(path, "source"), path);
        const input = find<HTMLInputElement>(
          panel,
          '[data-field="rank"] input',
        );
        const messages = () =>
          Array.from(
            panel.querySelectorAll(
              '[data-field="rank"] .shelftype-field-problem',
            ),
            el => el.textContent,
          );
        const saved = messages();
        input.focus();
        input.value = "2.5";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.blur();
        const warning = messages();
        type(
          find<HTMLInputElement>(panel, '[data-field="first_name"] input'),
          "Edited",
        );
        return { saved, warning };
      },
      formPerson,
    );
    const message = ["Enter a number between 1 and 5."];
    expect(warning).toEqual({
      saved: message,
      warning: ["Enter a whole number between 1 and 5."],
    });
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

  it("replaces only the edited score warning and keeps its sibling's saved value", async () => {
    seedPerson({
      ratings: [
        { score: 7, label: "First" },
        { score: "unknown", label: "Second" },
      ],
    });
    const result = evaluate(async ({ openNote, panelOf, find, type }, path) => {
      const panel = await panelOf(await openNote(path, "source"), path);
      const ratings = find(panel, '[data-field="ratings"]');
      const messages = () =>
        Array.from(
          ratings.querySelectorAll(".shelftype-field-problem"),
          el => el.textContent,
        );
      const before = messages();
      const score = find<HTMLInputElement>(ratings, 'input[type="number"]');
      type(score, "4");
      return { before, after: messages() };
    }, formPerson);
    expect(result.before).toHaveLength(2);
    expect(result.before[0]).toBe("Enter a number at most 5.");
    expect(result.before[1]).toContain('"unknown" is not a number');
    expect(result.after).toEqual([result.before[1]]);
    const saved = await waitFor("the first score to be saved", () => {
      const ratings = frontmatter(formPerson).ratings as { score: unknown }[];
      return ratings[0]?.score === 4 ? ratings : undefined;
    });
    expect(saved[1]?.score).toBe("unknown");
  });

  it("replaces a saved value the input cannot display with the draft error", () => {
    seedPerson({ rank: "unknown" });
    const messages = evaluate(
      async ({ openNote, panelOf, find, type }, path) => {
        const panel = await panelOf(await openNote(path, "source"), path);
        const row = find(panel, '[data-field="rank"]');
        type(find<HTMLInputElement>(row, "input"), "8");
        return Array.from(
          row.querySelectorAll(".shelftype-field-problem"),
          el => el.textContent,
        );
      },
      formPerson,
    );
    expect(messages).toEqual(["Enter a number between 1 and 5."]);
    expect(frontmatter(formPerson).rank).toBe("unknown");
  });

  it("rejects CLI and API writes without changing the note", () => {
    seedPerson({ rank: 3 });
    const before = read(formPerson);
    expect(
      ob("shelftype:set:person", `path=${formPerson}`, "values.rank=6"),
    ).toContain("rank: expected a number between 1 and 5");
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
    ).toContain("a whole number between 1 and 5");
    expect(read(formPerson)).toBe(before);
  });
});
