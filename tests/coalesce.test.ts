import { describe, it, expect } from "vitest";
import { coalesce } from "../src/core/coalesce";

const tick = () => new Promise<void>(resolve => setImmediate(resolve));

describe("coalesce", () => {
  it("runs once for calls in the same turn, after the caller's code", async () => {
    const calls: string[] = [];
    const run = coalesce(() => calls.push("run"));
    run();
    run();
    calls.push("caller");
    run();
    await tick();
    expect(calls).toEqual(["caller", "run"]);
  });

  it("runs again for a call in a later turn", async () => {
    let count = 0;
    const run = coalesce(() => count++);
    run();
    await tick();
    run();
    await tick();
    expect(count).toBe(2);
  });

  it("runs again for a call made while it runs", async () => {
    let count = 0;
    const run: () => void = coalesce(() => {
      if (++count === 1) run();
    });
    run();
    await tick();
    expect(count).toBe(2);
  });
});
