# Shelftype: initial implementation

**Flow:** local thread on the operator's Mac (not `start-idea`)

## Summary

Shelftype is an Obsidian plugin that makes a vault a system of typed objects.
One type definition says what a kind of note is: its frontmatter fields, where
it lives, the template it starts from, the form that creates and edits it, the
inline widgets that edit it in place, and the content embedded on every note
of that type. Today the operator's vault spreads each type across six plugins
and four scripts joined only by a tag; Shelftype replaces that with one
definition per type.

The plugin also registers commands on the Obsidian CLI so an agent can list
types, describe a type, and create an object with every field prefilled from
flags. This is the base for later agent tasks on objects.

The name nods to Anytype, one of the inspirations.

## Confirmed decisions

Each item was confirmed by the operator in the brainstorm on 2026-12-06.
Items 16 to 18 were added by the operator the same day, during the build, and
item 19 while first testing it.

1. **Name and home.** The plugin is called Shelftype. The repository is
   public, on GitHub, under `mAAdhaTTah`.
2. **Open source, overfit first.** It is meant to be open-sourced. Fit the
   operator's vault first; file issues for flexibility wanted later instead of
   building it now.
3. **What it replaces.** Shelftype absorbs the roles these plugins play in the
   operator's vault:
   - Metadata Menu: type schemas and field definitions.
   - Templater: its role in creating objects.
   - Modal Forms: creation and edit forms.
   - Virtual Footer: per-type embedded content.
   - Meta Bind: inline field widgets bound to frontmatter, and action
     buttons. The goal is to drop Meta Bind from the vault entirely.
4. **Periodic Notes stays installed.** The Calendar plugin reads its folder,
   format and template settings from Periodic Notes, and the operator creates
   weekly notes from Calendar. Periodic Notes keeps deciding filename and
   folder. Shelftype supplies the content.
5. **Apply on create.** When a new empty note appears in a type's folder,
   Shelftype applies that type's template and frontmatter and sets the
   previous/next links. This covers notes made by Calendar, by another plugin,
   by drag-and-drop or by an agent writing a file.
6. **Declarative type definitions.** A type definition is data, not code:
   fields, path pattern, body template with placeholders, form, embed,
   actions. Shelftype has no scripting layer of its own.
7. **Templater is the escape hatch.** A body template may contain Templater
   tags. After Shelftype creates the note and fills its own placeholders, it
   hands the file to Templater if Templater is installed. If it is not, warn
   and leave the tags in place. Field values are fixed before Templater runs.
8. **CLI is in-app only.** The agent interface is subcommands registered with
   `registerCliHandler` and run as `obsidian shelftype:<action>`. There is no
   standalone binary in the initial build.
9. **Test vault in the repo.** A `vault/` directory in the repository, as in
   the operator's `obsidian-poker` plugin, is where the plugin is installed
   and exercised. Verification drives that vault through the Obsidian CLI.
10. **No migration in the initial build.** No importer for existing Metadata
    Menu classes. The operator converts types by hand afterwards.
11. **The agent designs the type-definition format.** The operator chose not
    to settle it up front: "I'd rather define it by doing. The Vault is
    committed, so we can do widespread refactoring as needed." Expect the
    format to change as real types are converted, and keep it easy to change.
12. **Work lands on `main`.** Commit straight to `main` and push as the work
    goes, until the acceptance test passes. No pull requests are needed for
    the initial build.
13. **Signed commits only on the remote.** If commit signing is unavailable
    (the 1Password prompt goes unanswered), commit with `--no-gpg-sign` and
    keep working, but push nothing until every unpushed commit is signed. Ask
    the operator to sign them; do not work around it.
14. **Project setup.** TypeScript. A CI workflow on GitHub Actions that runs
    type-checking, lint, format check, tests and the build. A linter and a
    formatter wired into the usual scripts. Use Obsidian's own ESLint plugin
    (`eslint-plugin-obsidianmd`, which the operator's `obsidian-poker` already
    uses). Take the official plugin template,
    https://github.com/obsidianmd/obsidian-sample-plugin, as the starting
    point for layout and release conventions.
15. **Mobile gets no special work.** Do nothing mobile-specific, but do not
    make the plugin desktop-only without a reason: the operator hopes it just
    works in the Obsidian mobile app, and will file problems separately. The
    CLI is desktop-only by nature.
16. **Licence.** MIT, with a `LICENSE` file in the repository.
17. **Notes with more than one type.** The operator's vault composes types: a
    note can carry several type tags and combine their fields, and there are
    real cases of this. The type-definition format and the data model account
    for it from the start, so it needs no format change later. The full
    behaviour need not be built in the initial implementation, but the design
    says how a multi-type note resolves its fields, embeds, widgets and
    actions, and what happens to the things that can have only one answer
    (path, body template).
18. **No publishing yet.** No GitHub releases, tags or release workflow, and
    no submission to the community plugin directory, until the operator has
    it buttoned up. Instead the build takes an optional `--vault <path>`
    flag that builds the plugin into that vault's
    `.obsidian/plugins/shelftype/` folder. This is how the operator installs
    it into their real vault. The agent uses it with the repo's test vault
    only; the rule against writing to `~/Documents/Vault` still applies.
19. **One editing UI.** A note's fields are edited in one place: a fields
    panel generated from the type definition, shown where the note's
    properties sit. It replaces both the edit dialog and the inline field
    widgets, and it carries the type's action buttons. The creation dialog
    is the same form, in a dialog only because the note does not exist yet.
    Meta Bind's syntax is not a goal; editing frontmatter from the type
    definition is. Where the acceptance test below says "field widgets", read
    "the fields panel".

## Guidance for the implementing agent

Fixed: the decisions above, and the acceptance test below. Free: the
type-definition format, architecture, package layout, UI framework, tooling.

**Acceptance test.** In the repo's test vault, the `person`, `interaction` and
`daily` types work end to end, matching what the operator's current stack
produces (see Research notes for where to read it):

- Create each from a command in the app, through a form, landing at the right
  path with the right frontmatter and tags.
- Create each from the CLI with every field prefilled by flags, with no modal.
- Open a note of each type and see its embedded content, with field widgets
  that write to frontmatter.
- `interaction` has a working "Remove from inbox" action.
- Creating an empty note in the `daily` folder gets the daily template, and
  its `previous`, `next` and `week` links are set, including `next` on the
  previous day's note.
- A type whose body has a Templater tag is rendered by Templater when it is
  installed.
- `obsidian help` shows the Shelftype commands with usable descriptions, and
  an agent can discover the types and their fields from the CLI alone.

**Order.** Set up the project (decision 14) and the test vault first. Then
build one type end to end (definition, creation in app,
creation from CLI, embed, widgets), then widen to the other two.

**Rules.**

- Read `~/Documents/Vault` freely for reference. Never write to it.
- Read the prior art in Research notes before designing the format.
- Verify by running Obsidian against the test vault and reading the result,
  not by reasoning about the code.
- When something the operator's vault needs is out of reach for the initial
  build, file a GitHub issue for it and move on.

## Open questions

- Value conventions for list and object fields on the CLI. `registerCliHandler`
  passes every flag as a string, so `emails` or `phone_numbers` need a
  convention (repeated flags, JSON, or something else).
- One CLI command per type (`shelftype:new:person`, real per-type help) or one
  generic command (`shelftype:new type=person`). Flags are declared when the
  command is registered.
- How type identity is expressed. The vault uses tags, with folders mapping
  one to one to types, and allows a note to carry several type tags.
- How Calendar and the Google Calendar daily block behave once Periodic
  Notes' template setting is emptied and Shelftype fills the note instead.
  Untested.
- Whether the agent container can run Obsidian so agents there can use the
  CLI: tracked as a spike in mAAdhaTTah/mAAdclanKKer issue 1047 on the
  operator's Gitea. It does not block this build.

## Research notes

**The operator's vault today** (read on 2026-12-06 at `~/Documents/Vault`):

- `_meta/classes/`: 36 Metadata Menu fileClass files; a class maps to a tag.
- `_meta/templates/`: 16 Templater templates. Most are one line calling
  `tp.user.createObject(tp, '<type>', '<path pattern>')`.
- `_meta/scripts/`: `createObject.js` (form, then move, then frontmatter),
  `openForm.js` (a `switch` building Modal Forms forms for 7 types),
  `adjacentFile.js` and `updatePrevious.js` (periodic previous/next/week).
- Modal Forms settings hold 4 more forms.
- `_meta/embeds/`: 12 embed files, shown by 12 Virtual Footer rules keyed on
  tag. They hold Meta Bind inputs and Dataview, Datacore and SQLSeal queries.
- `objects/<plural>/`: 36 folders, one per type, about 14,000 notes.
- Fewer than half of the 36 types have a template, form or embed.
- Meta Bind is used in 8 files: frontmatter inputs in the `person` and
  `interaction` embeds; a "Remove from inbox" inline-JS button in `link` and
  `interaction`; a command button on `Home`; and three pages using in-memory
  inputs with `meta-bind-js-view` (rewrite tracked in the vault repo, issue
  129 on the operator's Gitea; not part of this build).
- `_meta/aios/me.md` and `_meta/aios/rules/` describe the vault's design.

**Obsidian CLI** (Obsidian 1.15.1 on the operator's Mac):

- `registerCliHandler(command, description, flags, handler)` is public plugin
  API since 1.12.2. Flags are `Record<string, { value?, description,
  required? }>`; omit `value` for a boolean. The handler receives
  `Record<string, string>` and returns a string or a promise of one.
- Command IDs are `<plugin-id>` or `<plugin-id>:<action>` and must be unique.
- Templater registers `templater:create-from-template template=<path>
  file=<path>`. Note Toolbar and Excalidraw also register commands; all three
  are in the operator's vault as worked examples.
- The CLI talks to the running app. `obsidian eval code=...` runs JavaScript
  in the app; `dev:screenshot`, `dev:dom`, `dev:console` and `dev:errors`
  exist for inspection.
- The operator has seen an agent drive a scratch vault through this CLI.

**Other findings.**

- Datacore 0.1.29 defines an `enableJs` setting but never reads it; JS blocks
  run regardless.
- The Calendar plugin's own weekly settings are blank in the vault; its code
  reads `periodic-notes` settings.
- The name Shelftype was unclaimed on 2026-12-06 in the Obsidian community
  plugin list (11,298 entries), on npm, and as a GitHub user or repo name.

**Prior art to read first** (the first is the inspiration the operator
recalled as having "a full-fledged custom language"; the rest were saved in
the operator's links):

- Obsidian Typing: https://konodyuk.github.io/obsidian-typing/. The operator
  never adopted it: as they recall, its development stalled, and "developing
  whole custom DSL for defining notes was too much." Take the ideas, not the
  ambition; decision 6 exists partly because of this.
- Anytype, as a product model: https://anytype.io
- obsidian-dataclass: https://github.com/meisocafe/obsidian-dataclass
- obsidian-note-types: https://github.com/jsmorabito/obsidian-note-types
- obsidian-note-type: https://github.com/koishiiko/obsidian-note-type
- obsidian-objects: https://github.com/finn-kraemer/obsidian-objects
- Sets, a community plugin whose description mentions Anytype (not read).

## Out of scope

- A standalone CLI that works without Obsidian running.
- Migrating or importing the vault's existing classes, templates and forms.
- Changing the operator's real vault in any way.
- Rewriting the three Meta Bind memory-input pages in Datacore.
- Making Obsidian run in the agent container.
- Replacing Dataview, Datacore, SQLSeal, Bases, Breadcrumbs or Note Toolbar.
- Agent tasks on objects beyond listing, describing and creating.
- Mobile-specific work (see decision 15).
- A custom language for defining types (see Research notes on Obsidian
  Typing).
