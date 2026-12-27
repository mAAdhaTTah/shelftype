# Shelftype

Shelftype is an Obsidian plugin that makes a vault a system of typed objects.
One type definition says what a kind of note is: its frontmatter fields, where
it lives, the body it starts from, the form that creates and edits it, its
action buttons, and the content embedded on every note of that type.

It also registers commands on the Obsidian CLI, so an agent can list the
types, read a type's fields, and create an object with every field given as a
flag.

The name nods to Anytype.

> Shelftype is not released yet. There are no releases and it is not in the
> community plugin directory. Install it by building it into a vault, as
> described below.

## What a type looks like

A type is a folder in the types folder (`_meta/types` by default):

```
_meta/types/interaction/
  type.md        the schema, as frontmatter
  template.md    the body a new note starts from
  header.md      shown above every interaction's content
  footer.md      shown below it
```

Only `type.md` is required. Here is one:

```markdown
---
label: Interaction
folder: objects/interactions
filename: "{{date}} {{title}}"
tags: [inbox]
fields:
  - name: date
    type: date
    required: true
    default: "{{date}}"
  - name: title
    required: true
  - name: venue
    type: select
    options: [call, zoom, in-person]
  - name: summary
    type: textarea
  - name: participants
    type: list
    of: { type: link, to: person }
form: [title, date, participants, venue, summary]
actions:
  - id: remove-from-inbox
    label: Remove from inbox
    do: remove-tag
    tag: inbox
---
```

From that folder you get:

- A **New interaction** command that opens a form and creates the note at
  `objects/interactions/<date> <title>.md`, tagged `inbox` and `interaction`.
- `obsidian shelftype:new:interaction values.title=... values.participants=...`, which does
  the same with no form.
- A fields panel on every interaction, where the note's properties sit, in
  reading view and in the editor: the same form, filled in, saving as you
  edit, with the "Remove from inbox" button under it.
- The type applied to any empty note that appears in `objects/interactions`.

The **New interaction** form, with some fields filled in:

![The New interaction form, with fields for title, date, participants, venue and summary, and an Also row to add the Web or Person type](docs/images/form.png)

The note it creates. The fields panel sits above the note's text, with the
"Remove from inbox" button under it. The type's footer runs a Dataview query
for each participant's other interactions:

![An interaction note open in the editor: the fields panel above the text, the Remove from inbox button, and a Recent Interactions footer with a table per participant](docs/images/fields-panel.png)

The test vault's definitions in [vault/\_meta/types](vault/_meta/types) are
working examples.

## Documentation

- [Type definitions](docs/type-definitions.md): the format, including
  periodic types (daily, weekly) and how Templater fits in.
- [Typed notes](docs/notes.md): what a type does to its notes in Obsidian.
- [Notes with more than one type](docs/multiple-types.md).
- [When a type changes](docs/changing-types.md): bringing existing notes in
  line.
- [Script API](docs/api.md): for scripts and other plugins.
- [CLI reference](docs/cli.md): every command, as `obsidian help` shows it.

## Commands

In Obsidian:

- **New &lt;type&gt;**, one per type, and **New object…** to pick a type.
- **Edit this object's fields** puts the cursor in the note's fields panel.
- **Add a type to this note…** gives an existing note another type, and
  **Remove a type from this note…** takes one off. The creation form's
  **Also** row creates a note as several types at once.
- **New type…** starts a type: it asks for a name, folder and filename, and
  writes a starter `type.md`.
- **Reload type definitions**. Definitions also reload when anything in the
  types folder changes.

On the Obsidian CLI (desktop):

```sh
obsidian shelftype                        # what Shelftype is, and every command
obsidian shelftype:describe type=person   # one type, with an example command
obsidian shelftype:new:person values.first_name=Ada values.last_name=Lovelace \
  values.emails=ada@example.com,countess@example.com
obsidian shelftype:set:person path="objects/people/Ada Lovelace.md" values.company=  # clear a field
obsidian shelftype:get path="objects/people/Ada Lovelace.md"  # types, values, actions
obsidian shelftype:check                  # problems in the definitions
obsidian help shelftype:list              # any command's flags
```

Each type has its own `shelftype:new:<type>`, `shelftype:apply:<type>` and
`shelftype:set:<type>` commands, so `obsidian help` shows that type's real
flags. Each field is a `values.<name>` flag, apart from options such as
`open`, so a field can have any name. [docs/cli.md](docs/cli.md) has the help
for every command.

`shelftype:check` is how to find out why a definition is not doing what it
should. Each problem gives the file and line, what is wrong, and the fix. In
Obsidian, the same problems are listed at the top of the `type.md` they are
in, a notice names a new one once typing pauses, and **Show problems in type
definitions** goes to any of them.

![A type.md with a misspelled field type, a select field with no options, and a link to an undefined type, each listed at the top of the file with its line and a fix](docs/images/problems.png)

## Working with other plugins

- **Periodic Notes** keeps deciding the name and folder of periodic notes. A
  type marked `periodic: daily` reads them from its settings. Leave Periodic
  Notes' template setting empty and Shelftype fills the note in when it
  appears, whether Calendar, Periodic Notes or anything else created it.
- **Templater** is the escape hatch. `template.md` may contain Templater
  tags. Shelftype fills its own placeholders first, so field values are fixed,
  then hands the note to Templater. Without Templater it warns and leaves the
  tags in place.
- **Dataview** and similar query blocks work inside a header or footer, and
  see the note they are shown on as the current note. That holds in a hover
  preview, an embed or a canvas card too.
- **Other plugins and scripts** create a note with
  `app.plugins.plugins.shelftype.api.createObject(type, options)`. See
  [Creating a note](docs/api.md#creating-a-note).
  They type a note they created themselves with
  `api.applyType(file, type, options)`. The
  Google Calendar plugin's event-note template can pass the event's values
  this way, optionally opening the type's form for the rest. See
  [Typing a note that already exists](docs/api.md#typing-a-note-that-already-exists).
  They change fields of a typed note with `api.setFields(file, type, values)`.

## Installing it into a vault

```sh
npm install
npm run build -- --vault /path/to/your/vault
```

That builds the plugin into `<vault>/.obsidian/plugins/shelftype/`. Enable
Shelftype under Community plugins. Without `--vault`, the build goes to
`dist/shelftype/`. Shelftype needs Obsidian 1.14 or later.

## Developing

```sh
npm install
npm run vault:setup    # download the test vault's third-party plugins
npm run build:vault    # build Shelftype into vault/
npm test               # types, format, lint, unit tests
```

`vault/` is a test vault. Open it in Obsidian as a vault and enable community
plugins. `npm run dev` rebuilds into it on every change.

With the Obsidian CLI enabled and the test vault open, run the live Vitest
suite separately from `npm test`. Use a clean test vault and leave it idle
while the tests run.

```sh
npm run test:e2e
npm run test:e2e -- tests/e2e/bases.e2e.ts
npm run test:e2e -- -t "Remove from inbox"
```

[docs/cli.md](docs/cli.md) is generated from the CLI's help. After changing a
command's description or flags, rebuild into the test vault and run
`npm run docs:cli` with it open. It adds two example types, `book` and
`journal`, to the vault while it runs and removes them after. The live suite
fails while the file is out of date.

The screenshots in this README come from the test vault. To retake them,
rebuild into the test vault and run `npm run docs:screenshots` with it open.
It adds two interactions and a `book` type with mistakes in it while it runs,
removes them after, and writes `docs/images/`.

`npm run test:acceptance` remains an alias. The scenarios share a running
Obsidian instance and run serially. Each sets up its own notes and restores
the vault fixtures afterward. The CLI matches names without regard to case,
so `scripts/ob` addresses the test vault by ID. Renderer code also checks
the vault path before running.

When writing a live test, use `evaluate` to run a callback in Obsidian. Its
first argument contains the helpers from `tests/e2e/support/runtime.ts`, installed
once per suite. Pass Node values as explicit arguments. The callback has no
access to Node imports or enclosing variables. Arguments and results cross
the CLI as JSON, so return data such as text or paths instead of DOM nodes.

```ts
const title = evaluate(async ({ openNote }, path) => {
  const view = await openNote(path, "preview");
  return view.getDisplayText();
}, notePath);
```

CI runs the same suite on Linux x64. To reproduce it on a disposable runner
with Xvfb, xauth and the Electron runtime libraries installed, run the setup
and build commands above, then run `xvfb-run -a scripts/acceptance-linux`.
The launcher accepts the same Vitest filters, for example
`xvfb-run -a scripts/acceptance-linux -t "Remove from inbox"`.
The launcher verifies a pinned Obsidian download and opens a temporary copy
of the test vault with a fresh profile. Use an isolated runner because it
enables community plugins and starts Electron with `--no-sandbox`.

## Licence

MIT. See [LICENSE](LICENSE).
