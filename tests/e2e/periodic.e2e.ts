import { describe, it, expect } from "vitest";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ob,
  evaluate,
  waitFor,
  vault,
  frontmatter,
  body,
  read,
  settled,
  startApi,
} from "./support/obsidian";
import { reserve, daily, seedDaily, DAILY, PEOPLE } from "./support/fixtures";

describe("Periodic note integration", () => {
  it("applies a daily type before Templater and updates neighbouring periods", async () => {
    seedDaily(3);
    seedDaily(8);
    reserve(daily(5));
    const week = evaluate(() => {
      return window.moment("2026-12-03").format("gggg-[W]ww");
    });
    // 2026-12-05 sits between 12-03 and 12-08, so it gets both neighbours.
    evaluate(async ({ app }, DAILY) => {
      await app.vault.create(`${DAILY}/2026-12-05.md`, "");
    }, DAILY);
    const applied = `${DAILY}/2026-12-05.md`;
    await waitFor(
      "the daily template and Templater output",
      () =>
        read(applied).includes("Written on a") && !read(applied).includes("<%"),
    );
    expect
      .soft(
        Object.entries(frontmatter(applied)),
        "daily: frontmatter with previous, next and week set",
      )
      .toEqual([
        ["date", "2026-12-05"],
        ["tags", ["daily"]],
        ["previous", "[[2026-12-03]]"],
        ["next", "[[2026-12-08]]"],
        ["week", `[[${week}]]`],
      ]);
    expect
      .soft(
        [
          "# Daily Planning: 2026-12-05",
          "## Mood",
          "### Breakfast",
          "## Goals",
          "## Review",
          "```gEvent\ndate: 2026-12-05\ntype: day",
        ].every(s => body(applied).includes(s)),
        "daily: the body is the daily template with its placeholders filled" +
          ": " +
          JSON.stringify(body(applied)),
      )
      .toBeTruthy();
    await waitFor(
      "both neighbouring notes to link to the new period",
      () =>
        frontmatter(`${DAILY}/2026-12-03.md`).next === "[[2026-12-05]]" &&
        frontmatter(`${DAILY}/2026-12-08.md`).previous === "[[2026-12-05]]",
    );
    expect
      .soft(
        frontmatter(`${DAILY}/2026-12-03.md`).next,
        "daily: next is set on the previous day's note",
      )
      .toEqual("[[2026-12-05]]");
    expect
      .soft(
        frontmatter(`${DAILY}/2026-12-08.md`).previous,
        "daily: previous is set on the following day's note",
      )
      .toEqual("[[2026-12-05]]");
    const weekday = evaluate(() => {
      return window.moment().format("dddd");
    });
    expect
      .soft(
        body(applied).includes(`Written on a ${weekday}.`) &&
          !body(applied).includes("<%") &&
          !body(applied).includes("%>"),
        "daily: the Templater tags in the body were rendered by Templater" +
          ": " +
          JSON.stringify(body(applied).split("\n").slice(-4).join("\n")),
      )
      .toBeTruthy();
    expect
      .soft(
        frontmatter(applied).date === "2026-12-05" &&
          body(applied).includes("# Daily Planning: 2026-12-05"),
        "daily: Shelftype's values were fixed before Templater ran",
      )
      .toBeTruthy();
  });

  it("applies the daily type to an empty file written directly to disk", async () => {
    seedDaily(5);
    seedDaily(8);
    reserve(daily(7));
    // A file written straight to disk, as an agent or a sync client would.
    writeFileSync(join(vault, DAILY, "2026-12-07.md"), "");
    const onDisk = `${DAILY}/2026-12-07.md`;
    await waitFor(
      "the on-disk note to be filled",
      () =>
        read(onDisk).includes("Written on a") && !read(onDisk).includes("<%"),
      15000,
    );
    expect
      .soft(
        [frontmatter(onDisk).previous, frontmatter(onDisk).next],
        "daily: an empty file written to disk is filled in too",
      )
      .toEqual(["[[2026-12-05]]", "[[2026-12-08]]"]);
  });

  it("renders Templater tags inside weekly code blocks", async () => {
    reserve("objects/weekly/2026-W51.md");
    const weekly = ob("shelftype:new:weekly", "date=2026-12-16");
    await waitFor(
      "Templater to finish the weekly code block",
      () => existsSync(join(vault, weekly)) && !read(weekly).includes("<%"),
    );
    expect
      .soft(
        body(weekly),
        "weekly: a Templater tag inside a code block is rendered as well",
      )
      .toMatch(/```gEvent\ntype: week\ndate: \d{4}-\d{2}-\d{2}\n/);
  });

  it("fills a note created by Periodic Notes", async ({ skip }) => {
    const today = evaluate(() => {
      return window.moment().format("YYYY-MM-DD");
    });
    const todayPath = `${DAILY}/${today}.md`;
    if (existsSync(join(vault, todayPath))) {
      skip(`${todayPath} already exists`);
    } else {
      reserve(todayPath);
      evaluate(({ app }) => {
        app.commands.executeCommandById("periodic-notes:open-daily-note");
      });
      await waitFor(
        "the Periodic Notes template to be filled",
        () =>
          read(todayPath).includes("Written on a") &&
          !read(todayPath).includes("<%"),
        15000,
      );
      expect
        .soft(frontmatter(todayPath))
        .toMatchObject({ tags: ["daily"], date: today });
      expect.soft(body(todayPath)).toContain(`# Daily Planning: ${today}`);
    }
  });
});

describe("Creating a periodic note that exists", () => {
  it("the New command opens the daily note that exists", async () => {
    seedDaily(3);
    const before = read(daily(3));
    const active = evaluate(async ({ app, closeModals, openForm, type }) => {
      const form = await openForm("shelftype:new-daily");
      type(form.input("date"), "2026-12-03");
      await form.save();
      await closeModals();
      return app.workspace.getActiveFile()?.path;
    });
    expect.soft(active).toBe(daily(3));
    expect(read(daily(3))).toBe(before);
  });

  it("createObject resolves with the daily note that exists and leaves it as it was", async () => {
    seedDaily(3);
    const before = read(daily(3));
    startApi("createObject", "daily", {
      date: "2026-12-03",
      content: "Written by a script.",
    });
    expect(await settled()).toEqual({ path: daily(3), existed: true });
    expect(read(daily(3))).toBe(before);
  });

  it("createObject opens the daily note that exists when asked", async () => {
    seedDaily(3);
    startApi("createObject", "daily", { date: "2026-12-03", open: true });
    expect(await settled()).toEqual({ path: daily(3), existed: true });
    expect(
      evaluate(({ app }) => app.workspace.getActiveFile()?.path ?? null),
    ).toBe(daily(3));
  });

  it("createObject rejects the daily note that exists when other types are added", async () => {
    seedDaily(3);
    const before = read(daily(3));
    startApi("createObject", "daily", {
      date: "2026-12-03",
      with: ["web"],
      values: { slug: "day" },
    });
    expect((await settled()).error).toContain(
      `A note already exists at ${daily(3)}`,
    );
    expect(read(daily(3))).toBe(before);
  });

  it("the CLI prints the daily note that exists and leaves it as it was", () => {
    seedDaily(3);
    const before = read(daily(3));
    expect(
      ob("shelftype:new:daily", "date=2026-12-03", "content=From the CLI"),
    ).toBe(
      `${daily(3)}\nThis daily note already existed, so it was left as it was: no values or content were added.`,
    );
    expect(read(daily(3))).toBe(before);
  });

  it("the CLI still rejects a person whose name is taken", () => {
    const ada = `${PEOPLE}/Ada Lovelace.md`;
    const before = read(ada);
    expect(
      ob(
        "shelftype:new:person",
        "values.first_name=Ada",
        "values.last_name=Lovelace",
      ),
    ).toContain(`Error: A note already exists at ${ada}`);
    expect(read(ada)).toBe(before);
  });
});
