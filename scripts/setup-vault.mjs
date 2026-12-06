// Download the third-party plugins the test vault uses. They are not
// committed; versions are pinned to the ones Shelftype was verified against.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PLUGINS = [
  { id: "templater-obsidian", repo: "SilentVoid13/Templater", tag: "2.27.0" },
  {
    id: "periodic-notes",
    repo: "liamcain/obsidian-periodic-notes",
    tag: "0.0.17",
  },
  { id: "calendar", repo: "liamcain/obsidian-calendar-plugin", tag: "1.5.10" },
  { id: "dataview", repo: "blacksmithgu/obsidian-dataview", tag: "0.5.68" },
];
const FILES = ["main.js", "manifest.json", "styles.css"];

for (const { id, repo, tag } of PLUGINS) {
  const dir = join("vault", ".obsidian", "plugins", id);
  mkdirSync(dir, { recursive: true });
  for (const file of FILES) {
    const url = `https://github.com/${repo}/releases/download/${tag}/${file}`;
    const response = await fetch(url);
    if (response.status === 404 && file === "styles.css") continue;
    if (!response.ok) {
      throw new Error(`${url}: ${response.status} ${response.statusText}`);
    }
    writeFileSync(join(dir, file), Buffer.from(await response.arrayBuffer()));
  }
  console.log(`${id} ${tag}`);
}
