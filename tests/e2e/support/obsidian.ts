import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

export const repo = realpathSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../.."),
);
export const vault = join(repo, "vault");
// A CLI call that gets no answer is cut off rather than left to hang: once
// in development a call reached the app and its reply never came back.
const run = (args: string[]) =>
  execFileSync(join(repo, "scripts", "ob"), args, {
    encoding: "utf8",
    timeout: 60000,
  }).trim();
export const ob = (...args: string[]) => run(args);
/** For calls that change nothing, so are safe to send a second time. */
export const obReadOnly = (...args: string[]) => {
  try {
    return run(args);
  } catch {
    return run(args);
  }
};

// All code, including installation and teardown, must pass the vault guard.
function renderer(code: string): unknown {
  const wrapped = `(async () => {
    if (app.vault.adapter.basePath !== ${JSON.stringify(vault)}) {
      throw new Error("wrong vault: " + app.vault.adapter.basePath);
    }
    const value = await (async () => { ${code} })();
    return JSON.stringify({ value });
  })()`;
  const out = ob("eval", `code=${wrapped}`);
  // Console output during the eval comes first; the result is the last line.
  const result = out
    .split("\n")
    .reverse()
    .find(line => line.startsWith("=> "));
  if (!result) throw new Error(`eval failed: ${out}`);
  return (JSON.parse(result.slice(3)) as { value?: unknown }).value;
}

export function installRuntime(bundle: string) {
  renderer(`${bundle}\nwindow.__shelftypeE2E = runtime;`);
  return () => {
    renderer("delete window.__shelftypeE2E;");
  };
}

type Runtime = typeof import("./runtime");
export type Data =
  string | number | boolean | null | Data[] | { [key: string]: Data };

/** Runs in Obsidian. Pass values explicitly: closures and imports stay in Node. */
export function evaluate<Args extends Data[], Result>(
  callback: (runtime: Runtime, ...args: Args) => Result,
  ...args: Args
): Awaited<Result> {
  return renderer(`
    const runtime = window.__shelftypeE2E;
    if (!runtime) throw new Error("Obsidian test runtime missing. Restart the suite.");
    return (${callback.toString()})(runtime, ...${JSON.stringify(args)});
  `) as Awaited<Result>;
}

/**
 * Runs `fn` with Obsidian's timers a minute slow, as in a window left in the
 * background. Wait with `waitFor` inside it: in-page waits use timers.
 */
export async function withSlowTimers<T>(fn: () => Promise<T>): Promise<T> {
  evaluate(({ slowTimers }) => slowTimers());
  try {
    return await fn();
  } finally {
    evaluate(({ restoreTimers }) => restoreTimers());
  }
}

export const read = (path: string) => readFileSync(join(vault, path), "utf8");
export const frontmatter = (path: string) => {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(read(path));
  if (!match) throw new Error(`${path} has no frontmatter`);
  return parse(match[1]!) as Record<string, unknown> & {
    tags: string[];
    summary?: string;
    addresses?: string[];
    phone_numbers?: { type?: string; number?: string }[];
  };
};
export const body = (path: string) =>
  read(path).replace(/^---\n[\s\S]*?\n---\n?/, "");
export const sleep = (ms: number) =>
  new Promise(resolve => setTimeout(resolve, ms));
export const waitFor = async <T>(label: string, fn: () => T, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    let lastError: unknown;
    let lastValue: T | undefined;
    try {
      lastValue = fn();
      if (lastValue) return lastValue;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() > end)
      throw new Error(
        lastError === undefined
          ? `Timed out waiting for ${label}. Last value: ${String(lastValue)}`
          : `Timed out waiting for ${label}`,
        { cause: lastError },
      );
    await sleep(150);
  }
};

/**
 * Starts a Shelftype API call in Obsidian without waiting for it, so a test
 * can drive the form it opens. `settled()` reads how the call ended.
 */
export function startApi(method: string, ...args: Data[]) {
  evaluate(
    ({ app }, method, args) => {
      const w = window as unknown as Record<string, unknown>;
      w.__apiResult = undefined;
      const api = app.plugins.plugins.shelftype.api as unknown as Record<
        string,
        (...args: unknown[]) => Promise<unknown>
      >;
      api[method]!(...args).then(
        result => (w.__apiResult = result),
        (error: Error) => (w.__apiResult = { error: error.message }),
      );
    },
    method,
    args,
  );
}
export const settled = () =>
  waitFor("the API call to settle", () =>
    evaluate(
      () =>
        (window as unknown as Record<string, unknown>).__apiResult as
          { path?: string; cancelled?: true; error?: string } | undefined,
    ),
  );
