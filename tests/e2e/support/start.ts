import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";
import { evaluate, ob, installRuntime } from "./obsidian";

export default function setup() {
  const bundle = buildSync({
    entryPoints: [fileURLToPath(new URL("./runtime.ts", import.meta.url))],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "runtime",
    external: ["@electron/remote"],
  }).outputFiles[0]!.text;
  const uninstall = installRuntime(bundle);
  let previous: boolean | undefined;
  const teardown = () => {
    try {
      if (previous !== undefined)
        evaluate(({ throttle }, value) => throttle(value), previous);
    } finally {
      uninstall();
    }
  };
  try {
    // Background windows can otherwise throttle timers to once a minute.
    previous = evaluate(({ throttle }) => throttle(false));
    evaluate(async ({ app, until }) => {
      for (const id of [
        "shelftype",
        "templater-obsidian",
        "periodic-notes",
        "dataview",
      ])
        await until(() => app.plugins.plugins[id]);
    });
    ob("plugin:reload", "id=shelftype");
    evaluate(async ({ app, until }) => {
      await until(
        () => app.plugins.plugins.shelftype?.registry.all().length === 5,
      );
    });
    return teardown;
  } catch (error) {
    teardown();
    throw error;
  }
}
