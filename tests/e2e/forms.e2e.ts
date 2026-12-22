import { describe, it, expect } from "vitest";
import {
  evaluate,
  obReadOnly,
  waitFor,
  sleep,
  frontmatter,
  read,
  withSlowTimers,
} from "./support/obsidian";
import {
  reserve,
  daily,
  seedDaily,
  seedPerson,
  PEOPLE,
  INTERACTIONS,
  DAILY,
  formPerson,
  formMeeting,
} from "./support/fixtures";

describe("Creation forms", () => {
  it("opens the note saved from required text fields", () => {
    reserve(formPerson);
    const person = evaluate(
      async ({ app, until, openForm, find, type }, PEOPLE) => {
        const form = await openForm("shelftype:new-person");
        type(form.input("first_name"), "Form");
        type(form.input("last_name"), "Person");
        await form.save();
        await until(
          () =>
            app.workspace.getActiveFile()?.path === `${PEOPLE}/Form Person.md`,
        );
        return {
          title: find(form.modal, ".modal-title").innerText,
          labels: form.labels,
          active: app.workspace.getActiveFile()?.path,
        };
      },
      PEOPLE,
    );
    expect
      .soft(
        [person.title, ...person.labels],
        "person: the form asks for first and last name",
      )
      .toEqual(["New person", "First name *", "Last name *"]);
    expect
      .soft(person.active, "person: the new note is opened")
      .toEqual(`${PEOPLE}/Form Person.md`);
    expect
      .soft(
        frontmatter(`${PEOPLE}/Form Person.md`),
        "person: path, frontmatter and tags",
      )
      .toEqual({
        tags: ["inbox", "person"],
        first_name: "Form",
        last_name: "Person",
      });
  });
  it("keeps the form open and reports a missing required field", () => {
    expect
      .soft(
        evaluate(async ({ closeModals, openForm, type }) => {
          const form = await openForm("shelftype:new-person");
          type(form.input("first_name"), "Only");
          const error = await form.submitInvalid();
          const open = form.modal.isConnected;
          await closeModals();
          return { error, open };
        }),
        "person: the form refuses to submit without a required field",
      )
      .toEqual({ error: "Last name is required", open: true });
  });
  it("saves selected options, multiline text and resolved links", () => {
    seedPerson();
    reserve(formMeeting);
    const interaction = evaluate(
      async ({ app, closeModals, openForm, find, type }) => {
        const form = await openForm("shelftype:new-interaction");
        const { field } = form;
        type(form.input("title"), "Form meeting");
        type(form.input("date"), "2026-12-04");
        for (const name of ["Ada Lovelace", "Form Person"]) {
          type(form.input("participants"), name);
          find<HTMLButtonElement>(
            field("participants"),
            ".shelftype-link-add",
          ).click();
        }
        const pills = [
          ...field("participants").querySelectorAll<HTMLElement>(
            ".shelftype-link-pill a",
          ),
        ].map(
          a =>
            a.innerText +
            (a.classList.contains("is-unresolved") ? " (unresolved)" : ""),
        );
        const venues = [
          ...field("venue").querySelectorAll<HTMLOptionElement>("option"),
        ].map(o => o.value + "=" + o.innerText);
        type(find<HTMLSelectElement>(field("venue"), "select"), "zoom");
        type(
          find<HTMLTextAreaElement>(field("summary"), "textarea"),
          "From the form",
        );
        await form.save();
        await closeModals();
        return {
          labels: form.labels,
          venues,
          pills,
          active: app.workspace.getActiveFile()?.path,
        };
      },
    );
    expect
      .soft(
        interaction.pills,
        "interaction: added participants show as link pills",
      )
      .toEqual(["Ada Lovelace", "Form Person"]);
    const formInteraction = `${INTERACTIONS}/2026-12-04 Form meeting.md`;
    expect
      .soft(interaction.labels, "interaction: the form's fields")
      .toEqual(["Title *", "Date *", "Participants", "Venue", "Summary"]);
    expect
      .soft(interaction.venues, "interaction: the venue choices")
      .toEqual([
        "=",
        "google-meet=Google Meet",
        "zoom=Zoom",
        "in-person=In Person",
        "call=Call",
      ]);
    expect
      .soft(interaction.active, "interaction: the new note is opened")
      .toEqual(formInteraction);
    expect
      .soft(
        frontmatter(formInteraction),
        "interaction: path, frontmatter and tags",
      )
      .toEqual({
        date: "2026-12-04",
        title: "Form meeting",
        venue: "zoom",
        summary: "From the form",
        tags: ["inbox", "interaction"],
        participants: ["[[Ada Lovelace]]", "[[Form Person]]"],
      });
  });
  it("defaults the date to today and saves period links", async () => {
    reserve(daily(8));
    seedDaily(3);
    const dateForm = evaluate(async ({ app, closeModals, openForm, type }) => {
      const form = await openForm("shelftype:new-daily");
      const today = form.input("date").value;
      type(form.input("date"), "2026-12-08");
      await form.save();
      await closeModals();
      return {
        labels: form.labels,
        today,
        expectedToday: window.moment().format("YYYY-MM-DD"),
        active: app.workspace.getActiveFile()?.path,
      };
    });
    expect
      .soft(
        [dateForm.labels, dateForm.today],
        "daily: the form asks for a date, defaulting to today",
      )
      .toEqual([["Date *"], dateForm.expectedToday]);
    expect
      .soft(dateForm.active, "daily: the new note is opened")
      .toEqual(`${DAILY}/2026-12-08.md`);
    await waitFor(
      "Templater to finish the form-created note",
      () => !read(`${DAILY}/2026-12-08.md`).includes("<%"),
    );
    expect
      .soft(
        frontmatter(`${DAILY}/2026-12-08.md`),
        "daily: path, frontmatter, tags and period links",
      )
      .toEqual({
        date: "2026-12-08",
        tags: ["daily"],
        previous: "[[2026-12-03]]",
        week: `[[${evaluate(() => {
          return window.moment("2026-12-08").format("gggg-[W]ww");
        })}]]`,
      });
  });
});
describe("Automatic type application", () => {
  it("fills an empty note in a configured folder", async () => {
    reserve(`${PEOPLE}/Untitled.md`);
    evaluate(async ({ app }, PEOPLE) => {
      await app.vault.create(`${PEOPLE}/Untitled.md`, "");
    }, PEOPLE);
    await waitFor("automatic type application", () =>
      read(`${PEOPLE}/Untitled.md`).includes("person"),
    );
    expect
      .soft(
        frontmatter(`${PEOPLE}/Untitled.md`),
        "person: an empty note in objects/people gets the person tags",
      )
      .toEqual({ tags: ["inbox", "person"] });
  });
  it("fills an empty note while Obsidian is in the background", async () => {
    const path = `${PEOPLE}/Background.md`;
    reserve(path);
    await withSlowTimers(async () => {
      evaluate(async ({ app }, path) => {
        await app.vault.create(path, "");
      }, path);
      await waitFor("automatic type application with slow timers", () =>
        read(path).includes("person"),
      );
    });
    expect(frontmatter(path)).toEqual({ tags: ["inbox", "person"] });
  });
  it("preserves existing content in a configured folder", async () => {
    reserve(`${INTERACTIONS}/keep.md`);
    evaluate(async ({ app }, INTERACTIONS) => {
      await app.vault.create(`${INTERACTIONS}/keep.md`, "already has content");
    }, INTERACTIONS);
    await sleep(1500);
    expect
      .soft(
        read(`${INTERACTIONS}/keep.md`),
        "a new note that already has content is left alone",
      )
      .toEqual("already has content");
  });
  it("leaves a note deleted just after it is created alone", () => {
    // Apply-on-create waits for a new note's creator before reading it, so
    // deletions land on either side of that read.
    const paths = Array.from(
      { length: 40 },
      (_, i) => `${INTERACTIONS}/Deleted at once ${i}.md`,
    );
    reserve(...paths);
    evaluate(async ({ app, sleep }, paths) => {
      for (const [i, path] of paths.entries()) {
        const file = await app.vault.create(path, "");
        await sleep(190 + (i % 20));
        await app.vault.delete(file);
      }
      await sleep(1000);
    }, paths);
    expect(
      obReadOnly("dev:errors"),
      "no error from reading a deleted note",
    ).toMatch(/^No errors/);
  });
});
