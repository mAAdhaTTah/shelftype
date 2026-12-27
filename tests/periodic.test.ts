import { describe, expect, it } from "vitest";
import moment from "moment";
import {
  findNeighbours,
  periodStart,
  reusesExisting,
  type MomentFactory,
} from "../src/core/periodic";

const factory = moment as unknown as MomentFactory;

describe("findNeighbours", () => {
  const names = ["2026-12-01", "2026-12-04", "2026-12-09", "Untitled"];

  it("finds the nearest existing notes either side", () => {
    expect(findNeighbours(factory, "2026-12-05", names, "YYYY-MM-DD")).toEqual({
      previous: "2026-12-04",
      next: "2026-12-09",
    });
  });

  it("omits a side with no note", () => {
    expect(findNeighbours(factory, "2026-12-10", names, "YYYY-MM-DD")).toEqual({
      previous: "2026-12-09",
    });
  });

  it("ignores itself and names in another format", () => {
    expect(
      findNeighbours(factory, "2026-12-04", [...names], "YYYY-MM-DD"),
    ).toEqual({ previous: "2026-12-01", next: "2026-12-09" });
    expect(findNeighbours(factory, "Untitled", names, "YYYY-MM-DD")).toEqual(
      {},
    );
  });

  it("works for weeks", () => {
    expect(
      findNeighbours(
        factory,
        "2026-W49",
        ["2026-W47", "2026-W48", "2027-W01"],
        "gggg-[W]ww",
      ),
    ).toEqual({ previous: "2026-W48", next: "2027-W01" });
  });
});

describe("periodStart", () => {
  it("returns the start of the period the date falls in", () => {
    expect(
      periodStart(factory, "2026-12-21", "daily").format("YYYY-MM-DD"),
    ).toBe("2026-12-21");
    expect(
      periodStart(factory, "2026-12-21", "monthly").format("YYYY-MM-DD"),
    ).toBe("2026-12-01");
  });

  it("rejects anything but a strict YYYY-MM-DD date", () => {
    for (const raw of ["2026-12-32", "21/12/2026", "2026-12", ""]) {
      expect(() => periodStart(factory, raw, "daily")).toThrow(
        `date: expected a date as YYYY-MM-DD, got "${raw}"`,
      );
    }
  });
});

describe("reusesExisting", () => {
  it("gives back a periodic note made as its type alone", () => {
    expect(reusesExisting({ periodic: "daily" }, [])).toBe(true);
  });

  it("keeps a collision an error when other types are added", () => {
    expect(reusesExisting({ periodic: "daily" }, [{ name: "web" }])).toBe(
      false,
    );
  });

  it("keeps a collision an error for a type that is not periodic", () => {
    expect(reusesExisting({ periodic: undefined }, [])).toBe(false);
  });
});
