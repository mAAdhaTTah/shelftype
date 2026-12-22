# Plan: tell the author when a saved definition has problems (#17)

## Where things stand

- `TypeRegistry.load()` (`src/registry.ts`) re-reads every definition and
  rebuilds `registry.problems: Map<path, Problem[]>` from scratch, then fires
  `change`. `watch()` calls it on any create/modify/delete/rename in the
  types folder, debounced 300 ms (trailing).
- Keys are not always a `type.md`: the types folder itself, a folder with no
  `type.md`, and a stray `.md` file each get an entry. Problems in
  `template.md` / `header.md` / `footer.md` are filed under the type's
  `type.md`.
- A save can cause a problem in _another_ file: deleting or renaming
  `person` leaves "the link points at the type "person", which is not
  defined" in `interaction/type.md`.
- `Problem` is `{ at, line?, problem, fix }`. Lines shift as the author
  edits above a problem.
- Today problems reach the author only via the settings tab, a
  `console.warn` in `onTypesChanged`, and `shelftype:check`.

## Approach

One idea runs through all three parts: **the notice reports what has changed
since the author was last told, and fires once their typing pauses**. Both
the notice and the banner give live feedback. The banner is passive, and the
notice interrupts, so the notice waits for a pause.

### 1. Which problems are new (pure, `src/core/problems.ts`)

- `problemKey(path, p) = path + at + problem`, leaving out `line` so that
  editing above a problem does not make it "new".
- `newProblems(before, after): [path, Problem][]` treats both as multisets
  of keys and returns what is in `after` beyond `before`, in `after`'s order.
- `problemNoticeText(news, total)` gives the first new problem's
  `path:line` and text, and how to see the rest. For example:
  `Shelftype: _meta/types/book/type.md:9 — "choice" is not a field type, so
the field is left out. 2 more new problems. Click to see them all.`

### 2. When to notify (`src/ui/problemNotifier.ts`, a `Component`)

State:

- `acknowledged`: the problems the author has already been told about, or
  that were already there.
- The folder `acknowledged` was taken for.
- `pending`: a reload has happened that has not been reported yet.
- `lastTyped`: when the author last edited a types-folder file.
- `lastWrite`: when a file in the types folder was last written or removed.
- `pendingAsOf`: the `lastWrite` that `pending` was read after.
- The notice on screen, if there is one.

The rules:

- **First load, or a types-folder change:** set `acknowledged` to the
  current problems silently. Problems that were already there never nag.
- **On `registry.on("change")`:** set `pending` to a copy of the problems
  and `pendingAsOf` to `lastWrite`, then schedule a settle for `IDLE_MS`
  (1500 ms) after `lastTyped`, which is at once if nobody is typing.
- **On `workspace.on("editor-change")` for a types-folder file:** if the
  editor's text differs from the file as saved, set `lastTyped` and push the
  scheduled settle back. Obsidian also reports a write from outside as an
  editor change on an open file; that text matches the saved file, so it is
  not typing.
- **When the settle timer fires:** settle only if `lastWrite ===
pendingAsOf` and `pendingAsOf >= lastTyped`. Together these mean the
  problems were read from what the author last typed. Otherwise a save or a
  reload is still coming, and the reload after it schedules again.
- **On `active-leaf-change`:** if `pending` is set and the active file has
  left the types folder, settle now. This covers an edit that ends where it
  began, which saves nothing.
- **Settle:** compute `newProblems(acknowledged, current)`. If it is
  non-empty, hide the notice on screen and show a new one, so there is only
  ever one. The notice lasts about 10 s, and clicking it opens the problem
  list. Then set `acknowledged = current` and clear `pending`.

In practice the notice appears about 2.3 s after the author stops typing:
Obsidian autosaves after about 2 s, and the registry reload is debounced
300 ms. That is live, and it never fires on a buffer that is mid-word. The
cost is that a pause in the middle of an edit, such as a field name typed
without its settings yet, can still produce a notice. Two things limit
that: only one notice is ever on screen, and fixing the problem before the
pause means nothing is reported.

Changes made outside the editor settle as soon as the registry reloads.
That covers an agent writing through the CLI or `vault.process`, sync, and
a delete in the file explorer. A problem a save causes in another file is
reported too, under that file's path.

The diff is against `acknowledged`, not the previous reload. Suppose the
states are: S0 at the last settle, S1 after an autosave that was cut short
by more typing, and S2 at the next settle. Diffing S2 against S1 would hide
a problem that is in both, even though it is new since S0. The registry
needs no changes, because the notifier only reads `registry.problems` and
`registry.folder`.

Drop the blanket `console.warn` in `onTypesChanged`, or limit it to new
problems. Keeping it is optional.

### 3. Problem list command (`main.ts`)

`show-problems`, "Show problems in type definitions": a `SuggestModal` over
every current problem. Each entry renders `path:line`, `at`, and the problem
text. Choosing one opens the file at its line. For a folder key, it
reveals the folder in the file explorer. With no problems it shows a notice:
"No problems in type definitions." The notice from part 2 and the banner
both link here, which is how the issue's "how to see the rest" is answered.

Going to a line switches the view to source mode first. A definition is all
frontmatter, and live preview and reading view show it as properties, where
the editor cannot put the cursor on a line of YAML.

### 4. Banner on `type.md` (`src/ui/problemBanner.ts`)

The banner follows `EmbedManager`'s pattern. Pull its `slot()` out into a
shared helper and mount the banner in the header position (before
`.cm-contentContainer`, or before `.mod-header` in reading view). Mount it
on any open view whose file path has entries in `registry.problems`. The
banner shows "N problems in this definition", then one row per problem:
`Line 9 · fields › format › type`, the problem text, and the fix. Clicking a
row goes to that line. Refresh it from the existing debounced `refresh` in
`main.ts`, which already runs on `registry.on("change")`. The banner
disappears when the problems are fixed.

The banner is live even mid-edit, and does not interrupt. Lines can lag
behind by one autosave (about 2 s). It has to work in **source mode**, which is where authors edit nested YAML, so check that
the header slot is present there and does not shift the cursor.

## Tests

Unit tests (`tests/problems.test.ts`), for the pure rules:

- `newProblems` ignores line changes, counts duplicates, ignores problems
  that were removed, and keeps the order.
- `problemNoticeText` covers one problem vs. many, a problem with and
  without a line, and a folder key.

Live tests, in a new `tests/e2e/problems.e2e.ts`. Each case reserves its
type folder, clears `.notice` elements first, and restores the active leaf:

`describe("Definition problem notices", …)`

- `tells the author about a new problem once they stop typing`: open a
  valid `type.md` in source mode and break a field through the editor. Check
  that the notice names the file and the first problem after the pause, and
  that no notice appears while the edit keeps coming.
- `shows one notice at a time`: introduce a second problem after the first
  notice, and check that the first notice is replaced.
- `says nothing about problems that were already there`: start from a
  definition that already has a problem, edit something else, and pause.
- `tells at once about a problem written while the definition is closed`:
  write with `vault.modify`.
- `tells at once about a problem written while the definition is open`:
  the same write, with the definition open in source mode.
- `names a problem a change causes in another definition`: delete a type
  another one links to.
- `opens the problem list when the notice is clicked`.

`describe("Problem list", …)`

- `opens a problem's file at its line`.
- `says there are no problems when there are none`.

`describe("Definition banner", …)`

- `lists a definition's problems at the top of type.md`, checked in source
  mode and in reading view.
- `jumps to a problem's line when a row is clicked`.
- `goes away when the problems are fixed`.

## Docs

- `docs/type-definitions.md` (the "Problems are also listed in…" paragraph)
  and `README.md` (the `shelftype:check` section): add the notice, the
  banner, and the command.

## Delivery

One PR: all four parts, with their tests and docs (operator's choice).

## Decisions

- **Mid-edit noise:** notify once typing pauses, debounced, for live
  feedback (operator's choice). See part 2.
- **Writes from outside the editor:** notify straight away (operator's
  choice).
- **Banner and command:** both are included, in the same PR (operator's
  choice).
