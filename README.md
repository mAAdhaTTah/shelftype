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

[docs/type-definitions.md](docs/type-definitions.md) is the full reference,
including periodic types (daily, weekly), notes with more than one type, and
how Templater fits in. The test vault's definitions in
[vault/\_meta/types](vault/_meta/types) are working examples.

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
obsidian shelftype                        # what Shelftype is, and the types
obsidian shelftype:types                  # the types, their folders and fields
obsidian shelftype:types format=json      # every type's full schema
obsidian shelftype:describe type=person   # one type, with an example command
obsidian shelftype:new:person values.first_name=Ada values.last_name=Lovelace \
  values.emails=ada@example.com,countess@example.com
obsidian shelftype:apply:interaction path=Inbox/Call.md values.title=Call  # type a note
obsidian shelftype:set:person path="objects/people/Ada Lovelace.md" values.company=  # clear a field
obsidian shelftype:get path="objects/people/Ada Lovelace.md"  # types, values, actions
obsidian shelftype:list type=person fields=first_name,emails  # a type's notes
obsidian shelftype:action path=Inbox/Call.md id=remove-from-inbox  # run an action
obsidian shelftype:new:interaction with=web values.title=Launch values.slug=launch
obsidian shelftype:remove-type path=Inbox/Call.md type=web   # take a type off
obsidian shelftype:new-type name=book folder=objects/books  # start a type
obsidian shelftype:check                  # problems in the definitions
obsidian shelftype:check-notes type=person   # notes that no longer fit their type
obsidian shelftype:rename-field type=person from=last_name to=surname confirm
obsidian shelftype:fill-defaults type=interaction   # preview; add confirm to write
obsidian shelftype:docs                   # the type-definition format
```

Each type has its own `shelftype:new:<type>`, `shelftype:apply:<type>` and
`shelftype:set:<type>` commands, so `obsidian help` shows that type's real flags. Each field is a
`values.<name>` flag, apart from options such as `open`, so a field can have
any name. Lists take comma-separated items or a JSON array;
objects and lists of objects take JSON; links take a note name. The command
prints the path of the note, or a line starting `Error:`. A link to a note of
the wrong type is an error. A link to a note that does not exist yet is saved,
with a line starting `Warning:` after the path.

`shelftype:check` is how to find out why a definition is not doing what it
should. Each problem gives the file and line, what is wrong, and the fix. In
Obsidian, the same problems are listed at the top of the `type.md` they are
in, a notice names a new one once typing pauses, and **Show problems in type
definitions** goes to any of them.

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
  [Creating a note from a script](docs/type-definitions.md#creating-a-note-from-a-script).
  They type a note they created themselves with
  `api.applyType(file, type, options)`. The
  Google Calendar plugin's event-note template can pass the event's values
  this way, optionally opening the type's form for the rest. See
  [Typing a note that already exists](docs/type-definitions.md#typing-a-note-that-already-exists).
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
