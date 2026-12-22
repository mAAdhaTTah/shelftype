import { it, expect } from "vitest";
import {
  ob,
  obReadOnly,
  evaluate,
  waitFor,
  frontmatter,
  body,
  read,
} from "./support/obsidian";
import {
  reserve,
  daily,
  PEOPLE,
  DAILY,
  cliInteraction,
} from "./support/fixtures";

it("CLI: help and discovery", async () => {
  const help = obReadOnly("help");
  for (const command of [
    "shelftype",
    "shelftype:types",
    "shelftype:describe",
    "shelftype:new-type",
    "shelftype:check",
    "shelftype:docs",
    "shelftype:new:person",
    "shelftype:new:interaction",
    "shelftype:new:daily",
  ]) {
    const line = help
      .split("\n")
      .find(
        l =>
          l.trim().startsWith(`${command} `) ||
          l.trim().startsWith(`${command}[`),
      );
    expect
      .soft(line, `obsidian help lists ${command} with a description`)
      .toMatch(/\[Shelftype\]: \S+/);
  }
  const personHelp = obReadOnly("help", "shelftype:new:person");
  for (const flag of [
    "first_name=<text>",
    "(required)",
    "birthday=<YYYY-MM-DD>",
    "emails=",
    "phone_numbers=",
  ]) {
    expect.soft(personHelp).toContain(flag);
  }
  const types = JSON.parse(obReadOnly("shelftype:types", "format=json")) as {
    name: string;
  }[];
  expect
    .soft(types.map(t => t.name))
    .toEqual(expect.arrayContaining(["person", "interaction", "daily"]));
  const interaction = JSON.parse(
    obReadOnly("shelftype:describe", "type=interaction", "format=json"),
  ) as { fields: { name: string; type: string }[] };
  expect
    .soft(
      interaction.fields.map(f => `${f.name}:${f.type}`),
      "shelftype:describe gives an agent the interaction fields",
    )
    .toEqual([
      "event-id:text",
      "date:date",
      "title:text",
      "venue:select",
      "summary:textarea",
      "participants:list",
    ]);
  expect
    .soft(interaction.fields[3])
    .toMatchObject({ options: ["google-meet", "zoom", "in-person", "call"] });
  expect.soft(interaction.fields[5]).toMatchObject({ of: { to: "person" } });
  expect
    .soft(interaction)
    .toMatchObject({ create: { command: "shelftype:new:interaction" } });
  const describeText = obReadOnly("shelftype:describe", "type=person");
  expect.soft(describeText).toContain("Folder: objects/people");
  expect.soft(describeText).toContain("New notes get tags: inbox, person");
  expect.soft(describeText).toContain("obsidian shelftype:new:person");
});

it("CLI: create with every field prefilled, no modal", async () => {
  reserve(`${PEOPLE}/Cli Person.md`, cliInteraction, daily(3));
  let out = ob(
    "shelftype:new:person",
    "first_name=Cli",
    "last_name=Person",
    "birthday=1990-01-02",
    'phone_numbers=[{"type":"mobile","number":"555-0100"}]',
    'addresses=["1 Main St, Springfield"]',
    "company=Acme",
    "emails=cli@example.com,cli2@example.com",
    "facebook=fb",
    "github=gh",
    "image=cli.png",
    "job_title=Tester",
    "linkedin=li",
    "location=Earth",
    "twitter=tw",
    "circles=Friends,Family",
    "outreaches=Autumn drive",
    "websites=https://example.com",
  );
  expect
    .soft(out, "person: prints the new path")
    .toEqual(`${PEOPLE}/Cli Person.md`);
  expect
    .soft(
      frontmatter(`${PEOPLE}/Cli Person.md`),
      "person: frontmatter and tags",
    )
    .toEqual({
      tags: ["inbox", "person"],
      first_name: "Cli",
      last_name: "Person",
      birthday: "1990-01-02",
      phone_numbers: [{ type: "mobile", number: "555-0100" }],
      addresses: ["1 Main St, Springfield"],
      company: "Acme",
      emails: ["cli@example.com", "cli2@example.com"],
      facebook: "fb",
      github: "gh",
      image: "cli.png",
      job_title: "Tester",
      linkedin: "li",
      location: "Earth",
      twitter: "tw",
      circles: ["[[Friends]]", "[[Family]]"],
      outreaches: ["[[Autumn drive]]"],
      websites: ["https://example.com"],
    });

  out = ob(
    "shelftype:new:interaction",
    "event-id=evt_123",
    "date=2026-12-03",
    "title=1:1 Cli Person",
    "venue=google-meet",
    "summary=Talked about types",
    "participants=Cli Person,Ada Lovelace",
  );
  expect.soft(out, "interaction: prints the new path").toEqual(cliInteraction);
  expect
    .soft(
      Object.entries(frontmatter(cliInteraction)),
      "interaction: frontmatter and tags, in the vault's key order",
    )
    .toEqual([
      ["event-id", "evt_123"],
      ["date", "2026-12-03"],
      ["title", "1:1 Cli Person"],
      ["venue", "google-meet"],
      ["summary", "Talked about types"],
      ["tags", ["inbox", "interaction"]],
      ["participants", ["[[Cli Person]]", "[[Ada Lovelace]]"]],
    ]);
  expect
    .soft(body(cliInteraction).trim(), "interaction: body template")
    .toEqual("# Notes");

  out = ob("shelftype:new:daily", "date=2026-12-03");
  expect
    .soft(out, "daily: prints the new path")
    .toEqual(`${DAILY}/2026-12-03.md`);
  await waitFor(() => !read(`${DAILY}/2026-12-03.md`).includes("<%"));
  const week = evaluate(() => {
    return window.moment("2026-12-03").format("gggg-[W]ww");
  });
  expect
    .soft(
      Object.entries(frontmatter(`${DAILY}/2026-12-03.md`)),
      "daily: frontmatter, tags and period links",
    )
    .toEqual([
      ["date", "2026-12-03"],
      ["tags", ["daily"]],
      ["previous", "[[2026-12-01]]"],
      ["week", `[[${week}]]`],
    ]);
  expect
    .soft(
      evaluate(() => {
        return document.querySelectorAll<HTMLElement>(".modal").length;
      }) === 0,
      "no modal was opened by the CLI",
    )
    .toBeTruthy();
  expect
    .soft(
      ob("shelftype:new:interaction", "title=x", "venue=skype").startsWith(
        "Error: venue: expected one of google-meet, zoom, in-person, call",
      ),
      "bad input is refused with a message naming the field",
    )
    .toBeTruthy();
});
