# Shelftype

## Live Obsidian tests

Group tests in `tests/e2e/` by feature, as in `describe("Fields panel", …)`.
Use note types such as person and interaction as fixtures. Name each
`it` for an observable behavior so it can be selected with `-t`. Keep steps
together when the transition matters, such as folding a panel and reopening
the note to check that it stays folded.

Each case should run on its own. Seed only what it needs, reserve paths before
creating files, and restore changed settings and UI state. Wait for observable
results. Use live tests for behavior that depends on Obsidian or other plugins,
and cover pure parsing and formatting rules in unit tests.
