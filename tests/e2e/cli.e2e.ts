import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import {
  ob,
  obReadOnly,
  evaluate,
  waitFor,
  frontmatter,
  body,
  read,
  repo,
} from "./support/obsidian";
import {
  reserve,
  daily,
  seedCliPerson,
  PEOPLE,
  DAILY,
  cliInteraction,
} from "./support/fixtures";

describe("CLI discovery", () => {
  it("lists commands and documents creation arguments", () => {
    const help = obReadOnly("help");
    for (const command of [
      "shelftype",
      "shelftype:types",
      "shelftype:describe",
      "shelftype:new-type",
      "shelftype:remove-type",
      "shelftype:check",
      "shelftype:docs",
      "shelftype:new:person",
      "shelftype:new:interaction",
      "shelftype:new:daily",
      "shelftype:set:person",
      "shelftype:refile",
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
      "values.first_name=<text>",
      "(required)",
      "values.birthday=<YYYY-MM-DD>",
      "values.emails=",
      "values.phone_numbers=",
    ]) {
      expect.soft(personHelp).toContain(flag);
    }
  });
  it("keeps docs/cli.md in step with the CLI's help", () => {
    const check = spawnSync(
      process.execPath,
      [join(repo, "scripts", "cli-docs.mjs"), "--check"],
      { encoding: "utf8", timeout: 120000 },
    );
    expect(check.stderr, "npm run docs:cli regenerates it").toBe("");
    expect(check.status).toBe(0);
  });
  it("lists loaded types as JSON", () => {
    const types = JSON.parse(obReadOnly("shelftype:types", "format=json")) as {
      name: string;
    }[];
    expect
      .soft(types.map(t => t.name))
      .toEqual(expect.arrayContaining(["person", "interaction", "daily"]));
  });
  it("describes typed fields and creation commands", () => {
    const interaction = JSON.parse(
      obReadOnly("shelftype:describe", "type=interaction", "format=json"),
    ) as { fields: { name: string; type: string }[] };
    expect(interaction).toMatchObject({
      create: { command: "shelftype:new:interaction" },
    });
    expect(
      interaction.fields.find(field => field.name === "participants"),
    ).toMatchObject({
      type: "list",
      of: { type: "link", to: "person" },
    });
    const describeText = obReadOnly("shelftype:describe", "type=person");
    expect.soft(describeText).toContain("Folder: objects/people");
    expect.soft(describeText).toContain("New notes get tags: inbox, person");
    expect.soft(describeText).toContain("obsidian shelftype:new:person");
  });
});
describe("CLI creation", () => {
  it("writes prefilled scalar and list fields without leaving a modal open", () => {
    reserve(`${PEOPLE}/Cli Person.md`);
    const out = ob(
      "shelftype:new:person",
      "values.first_name=Cli",
      "values.last_name=Person",
      "values.birthday=1990-01-02",
      'values.phone_numbers=[{"type":"mobile","number":"555-0100"}]',
      'values.addresses=["1 Main St, Springfield"]',
      "values.company=Acme",
      "values.emails=cli@example.com,cli2@example.com",
      "values.facebook=fb",
      "values.github=gh",
      "values.image=cli.png",
      "values.job_title=Tester",
      "values.linkedin=li",
      "values.location=Earth",
      "values.twitter=tw",
      "values.circles=Friends,Family",
      "values.outreaches=Autumn drive",
      "values.websites=https://example.com",
    );
    expect
      .soft(out, "person: prints the new path, then the links to no note")
      .toEqual(
        [
          `${PEOPLE}/Cli Person.md`,
          'Warning: circles: No note named "Friends" exists. Create a note named "Friends", or pick a note that exists.',
          'Warning: circles: No note named "Family" exists. Create a note named "Family", or pick a note that exists.',
          'Warning: outreaches: No note named "Autumn drive" exists. Create a note named "Autumn drive", or pick a note that exists.',
        ].join("\n"),
      );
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
    expect(
      evaluate(() => document.querySelectorAll(".modal").length),
      "open modals after the command",
    ).toBe(0);
  });
  it("writes linked participants and renders the body without leaving a modal open", () => {
    seedCliPerson();
    reserve(cliInteraction);
    const out = ob(
      "shelftype:new:interaction",
      "values.event-id=evt_123",
      "values.date=2026-12-03",
      "values.title=1:1 Cli Person",
      "values.venue=google-meet",
      "values.summary=Talked about types",
      "values.participants=Cli Person,Ada Lovelace",
    );
    expect
      .soft(out, "interaction: prints the new path")
      .toEqual(cliInteraction);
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
    expect(
      evaluate(() => document.querySelectorAll(".modal").length),
      "open modals after the command",
    ).toBe(0);
  });
  it("writes period links without leaving a modal open", async () => {
    reserve(daily(3));
    const out = ob("shelftype:new:daily", "date=2026-12-03");
    expect
      .soft(out, "daily: prints the new path")
      .toEqual(`${DAILY}/2026-12-03.md`);
    await waitFor(
      "Templater to finish the CLI-created note",
      () => !read(`${DAILY}/2026-12-03.md`).includes("<%"),
    );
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
    expect(
      evaluate(() => document.querySelectorAll(".modal").length),
      "open modals after the command",
    ).toBe(0);
  });
  it("asks for values.<name> when a field is given by its bare name", () => {
    expect(
      ob("shelftype:new:interaction", "values.title=x", "venue=zoom"),
      "a bare field name is refused, not dropped",
    ).toBe(
      "Error: venue: fields are given as values.<name> flags. Write values.venue=… instead.\nRun shelftype:describe type=interaction for every field's format and an example.",
    );
  });
  it("reports an invalid selection by field name", () => {
    expect
      .soft(
        ob(
          "shelftype:new:interaction",
          "values.title=x",
          "values.venue=skype",
        ).startsWith(
          "Error: venue: expected one of google-meet, zoom, in-person, call",
        ),
        "bad input is refused with a message naming the field",
      )
      .toBeTruthy();
  });
});
