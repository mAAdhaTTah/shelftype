import { ev, ob } from "./obsidian";

export default function setup() {
  ev(`
    for (const id of ["shelftype","templater-obsidian","periodic-notes","dataview"]) {
      await until(() => app.plugins.plugins[id]);
    }
  `);
  ob("plugin:reload", "id=shelftype");
  ev(
    `await until(() => app.plugins.plugins.shelftype?.registry.all().length === 5);`,
  );
  // Background windows can otherwise throttle timers to once a minute.
  const contents = `(window.electron?.remote ?? require("@electron/remote")).getCurrentWindow().webContents`;
  const throttled = ev<boolean>(`
    const contents = ${contents};
    const previous = contents.getBackgroundThrottling();
    contents.setBackgroundThrottling(false);
    return previous;
  `);
  return () => {
    ev(`${contents}.setBackgroundThrottling(${throttled});`);
  };
}
