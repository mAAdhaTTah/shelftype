import { describe, expect, it } from "vitest";
import moment from "moment";
import {
  fillFilename,
  fillPlaceholders,
  hasTemplaterTag,
  momentPlaceholders,
  type TemplateContext,
} from "../src/core/template";

const ctx: TemplateContext = {
  values: { first_name: "Ada", emails: ["a@b.c", "d@e.f"], title: "1:1 Sam" },
  type: "person",
  title: "Ada Lovelace",
  date: moment("2026-12-03", "YYYY-MM-DD"),
  now: moment("2026-12-06 09:30", "YYYY-MM-DD HH:mm"),
};

describe("fillPlaceholders", () => {
  it("fills fields and built-ins", () => {
    expect(
      fillPlaceholders(
        "{{first_name}} {{ emails }} {{type}} {{date}} {{date:gggg-[W]ww}} {{time}}",
        ctx,
      ),
    ).toBe("Ada a@b.c, d@e.f person 2026-12-03 2026-W49 09:30");
  });

  it("prefers a field over a built-in of the same name", () => {
    expect(fillPlaceholders("{{title}}", ctx)).toBe("1:1 Sam");
  });

  it("leaves unknown placeholders and Templater tags alone", () => {
    const text = "{{gEvent.id}} {{nope}} <% tp.date.now() %>";
    expect(fillPlaceholders(text, ctx)).toBe(text);
    expect(hasTemplaterTag(text)).toBe(true);
    expect(hasTemplaterTag("plain {{date}}")).toBe(false);
  });
});

describe("fillFilename", () => {
  it("replaces characters a filename cannot hold", () => {
    expect(fillFilename("{{date}} {{title}}", ctx)).toBe("2026-12-03 1-1 Sam");
  });

  it("drops placeholders that have no value", () => {
    expect(fillFilename("{{first_name}} {{last_name}}", ctx)).toBe("Ada");
  });

  it("unwraps links", () => {
    expect(
      fillFilename("{{who}}", { ...ctx, values: { who: "[[Ada Lovelace]]" } }),
    ).toBe("Ada Lovelace");
  });
});

describe("momentPlaceholders", () => {
  it("finds {{time}} and a {{date}} that no field backs", () => {
    expect(momentPlaceholders("{{date}} {{time:HHmm}} {{title}}", [])).toEqual([
      "date",
      "time",
    ]);
  });

  it("leaves out placeholders a field fills", () => {
    expect(momentPlaceholders("{{date}} {{title}}", ["date", "title"])).toEqual(
      [],
    );
    expect(momentPlaceholders("{{first_name}} {{type}}", [])).toEqual([]);
  });
});
