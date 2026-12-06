import { describe, expect, it } from "vitest";
import moment from "moment";
import { findNeighbours, type MomentFactory } from "../src/core/periodic";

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
