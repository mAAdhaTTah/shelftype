import { it, expect } from "vitest";
import { ev, waitFor, sleep, frontmatter, read } from "./obsidian";
import {
  reserve,
  daily,
  seedDaily,
  PEOPLE,
  INTERACTIONS,
  DAILY,
  formPerson,
  formMeeting,
} from "./fixtures";

it("App: create from a command, through a form", async () => {
  reserve(formPerson, formMeeting, daily(8));
  seedDaily(3);
  const person = ev<{ labels: string[]; title: string; active: string }>(`
    app.commands.executeCommandById("shelftype:new-person");
    const modal = await until(() => document.querySelector(".modal.shelftype-form"));
    const labels = [...modal.querySelectorAll("[data-field] .shelftype-field-label")].map(e => e.innerText);
    type(modal.querySelector('[data-field="first_name"] input'), "Form");
    type(modal.querySelector('[data-field="last_name"] input'), "Person");
    modal.querySelector(".shelftype-form-submit").click();
    await until(() => !document.querySelector(".modal.shelftype-form"));
    await until(() => app.workspace.getActiveFile()?.path === "${PEOPLE}/Form Person.md");
    return { title: modal.querySelector(".modal-title").innerText, labels, active: app.workspace.getActiveFile()?.path };
  `);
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
  expect
    .soft(
      ev(`
      app.commands.executeCommandById("shelftype:new-person");
      const modal = await until(() => document.querySelector(".modal.shelftype-form"));
      type(modal.querySelector('[data-field="first_name"] input'), "Only");
      modal.querySelector(".shelftype-form-submit").click();
      const error = await until(() => modal.querySelector(".shelftype-form-error").innerText);
      await closeModals();
      return error;
    `) === "Last name is required",
      "person: the form refuses to submit without a required field",
    )
    .toBeTruthy();

  const interaction = ev<{
    labels: string[];
    venues: string[];
    pills: string[];
    active: string;
  }>(`
    app.commands.executeCommandById("shelftype:new-interaction");
    const modal = await until(() => document.querySelector(".modal.shelftype-form"));
    const labels = [...modal.querySelectorAll("[data-field] .shelftype-field-label")].map(e => e.innerText);
    const field = name => modal.querySelector('[data-field="' + name + '"]');
    type(field("title").querySelector("input"), "Form meeting");
    type(field("date").querySelector("input"), "2026-12-04");
    for (const name of ["Ada Lovelace", "Form Person"]) {
      type(field("participants").querySelector("input"), name);
      field("participants").querySelector(".shelftype-link-add").click();
    }
    const pills = [...field("participants").querySelectorAll(".shelftype-link-pill a")].map(a => a.innerText + (a.classList.contains("is-unresolved") ? " (unresolved)" : ""));
    const venues = [...field("venue").querySelectorAll("option")].map(o => o.value + "=" + o.innerText);
    type(field("venue").querySelector("select"), "zoom");
    type(field("summary").querySelector("textarea"), "From the form");
    modal.querySelector(".shelftype-form-submit").click();
    await until(() => !document.querySelector(".modal.shelftype-form"));
    await closeModals();
    return { labels, venues, pills, active: app.workspace.getActiveFile()?.path };
  `);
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

  const dateForm = ev<{
    labels: string[];
    today: string;
    expectedToday: string;
    active: string;
  }>(`
    app.commands.executeCommandById("shelftype:new-daily");
    const modal = await until(() => document.querySelector(".modal.shelftype-form"));
    const labels = [...modal.querySelectorAll("[data-field] .shelftype-field-label")].map(e => e.innerText);
    const today = modal.querySelector('[data-field="date"] input').value;
    type(modal.querySelector('[data-field="date"] input'), "2026-12-08");
    modal.querySelector(".shelftype-form-submit").click();
    await until(() => !document.querySelector(".modal.shelftype-form"));
    await closeModals();
    return { labels, today, expectedToday: window.moment().format("YYYY-MM-DD"), active: app.workspace.getActiveFile()?.path };
  `);
  expect
    .soft(
      [dateForm.labels, dateForm.today],
      "daily: the form asks for a date, defaulting to today",
    )
    .toEqual([["Date *"], dateForm.expectedToday]);
  expect
    .soft(dateForm.active, "daily: the new note is opened")
    .toEqual(`${DAILY}/2026-12-08.md`);
  await waitFor(() => !read(`${DAILY}/2026-12-08.md`).includes("<%"));
  expect
    .soft(
      frontmatter(`${DAILY}/2026-12-08.md`),
      "daily: path, frontmatter, tags and period links",
    )
    .toEqual({
      date: "2026-12-08",
      tags: ["daily"],
      previous: "[[2026-12-03]]",
      week: `[[${ev<string>(`return window.moment("2026-12-08").format("gggg-[W]ww")`)}]]`,
    });
});

it("fills empty person notes and preserves existing content", async () => {
  reserve(`${PEOPLE}/Untitled.md`, `${INTERACTIONS}/keep.md`);
  ev(`await app.vault.create("${PEOPLE}/Untitled.md", "");`);
  await waitFor(() => read(`${PEOPLE}/Untitled.md`).includes("person"));
  expect
    .soft(
      frontmatter(`${PEOPLE}/Untitled.md`),
      "person: an empty note in objects/people gets the person tags",
    )
    .toEqual({ tags: ["inbox", "person"] });

  ev(
    `await app.vault.create("${INTERACTIONS}/keep.md", "already has content");`,
  );
  await sleep(1500);
  expect
    .soft(
      read(`${INTERACTIONS}/keep.md`),
      "a new note that already has content is left alone",
    )
    .toEqual("already has content");
});
