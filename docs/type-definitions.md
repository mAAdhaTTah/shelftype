# Type definitions

A type is a folder in the types folder (`_meta/types` unless changed in
settings), named after the type. The format is plain data: there is no
scripting in it. Expect it to change while real types are converted to it.

## Writing a type

1. Start one with the **New type…** command, or from the CLI with
   `obsidian shelftype:new-type name=book folder=objects/books`. Either
   creates the type's folder and a starter `type.md` that loads as written.
2. Edit `type.md`. It reloads when saved; nothing needs restarting.
3. Check for problems. While `type.md` is open, its problems are listed at
   the top of it, each with its line: click one to go there. When a change
   leaves a new problem, Shelftype says so in a notice once typing pauses,
   or straight away for a change made outside the editor, such as by the
   CLI. Problems that were already there are not announced again. From an
   agent or a terminal, run `obsidian shelftype:check`. Each problem gives
   the file and line, what is wrong and what Shelftype did about it, and how
   to fix it. A definition with problems still loads what it can, so a type
   can be half right and working.

`obsidian shelftype:docs` prints this document. The **Show problems in type
definitions** command lists every problem and opens the one chosen at its
line. Problems are also listed in Shelftype's settings and in the developer
console.

A problem reads like this:

```
_meta/types/book/type.md:8  (fields › format › type)
  "choice" is not a field type, so the field is left out.
  Fix: Use one of: text, textarea, number, boolean, date, datetime, select, link, list, object, tags.
```

## The folder

```
_meta/types/person/
  type.md        frontmatter is the schema; the body is notes for people
  template.md    the body every new note of this type starts from
  header.md      shown above the content of every note of this type
  footer.md      shown below it
```

Only `type.md` is required. The other three are ordinary Markdown with one
job each, so they can be written and previewed in Obsidian.

`template.md` is body only. A new note's frontmatter comes from the type's
fields, so frontmatter in `template.md` is ignored and reported as a problem.

Changes to any of these files take effect when the file is saved.

## Schema keys

| Key           | Meaning                                                                                 |
| ------------- | --------------------------------------------------------------------------------------- |
| `name`        | Identifier used in command IDs and on the CLI. Defaults to the folder name.             |
| `label`       | Name shown to people. Defaults to the name, capitalised.                                |
| `plural`      | Plural of the label.                                                                    |
| `description` | One line on what the type is for. Shown by `shelftype:describe`.                        |
| `icon`        | A Lucide icon name, shown beside the type in settings. Unknown names are reported.      |
| `tag`         | The tag that makes a note this type. Defaults to the name.                              |
| `tags`        | Extra tags given to new notes, such as `inbox`.                                         |
| `folder`      | Where new notes go, and where empty notes get this type applied.                        |
| `filename`    | Pattern for a new note's name, such as `"{{first_name}} {{last_name}}"`.                |
| `rename`      | `ask`, `auto` or `never`: what an edit to the fields in `filename` does. See Renaming.  |
| `periodic`    | `daily`, `weekly`, `monthly`, `quarterly` or `yearly`. See Periodic types.              |
| `fields`      | The frontmatter fields, in the order they are written.                                  |
| `form`        | Names of the fields the creation form asks for, in order. Defaults to all input fields. |
| `actions`     | Buttons. See Actions.                                                                   |

A type with neither `filename` nor `periodic` is a **mixin**: it cannot be
created on its own, only added to a note that already has a type. See Notes
with more than one type.

## Fields

Each entry in `fields` is a mapping, or just a name for a plain text field.

| Key           | Meaning                                                  |
| ------------- | -------------------------------------------------------- |
| `name`        | The frontmatter key.                                     |
| `type`        | One of the types below. Defaults to `text`.              |
| `label`       | Shown in forms. Defaults to the name, capitalised.       |
| `description` | Help text in forms and CLI help.                         |
| `required`    | The form and the CLI refuse to create without it.        |
| `default`     | Value when none is given. A string may use placeholders. |

| Type       | Stored as                | Extra keys                                              |
| ---------- | ------------------------ | ------------------------------------------------------- |
| `text`     | string                   |                                                         |
| `textarea` | string, may span lines   |                                                         |
| `number`   | number                   |                                                         |
| `boolean`  | `true` or `false`        |                                                         |
| `date`     | `YYYY-MM-DD`             |                                                         |
| `datetime` | `YYYY-MM-DD HH:mm`       |                                                         |
| `select`   | one of the option values | `options`: a list of values, or a mapping value → label |
| `link`     | `"[[Note name]]"`        | `to`, `query`, and `relation` (see Periodic types)      |
| `list`     | YAML list                | `of`: a type name or a field mapping. Defaults to text  |
| `object`   | YAML mapping             | `fields`: the keys, as field definitions                |
| `tags`     | (not a field)            | Marks where `tags` sits among the keys                  |

A new note's frontmatter has its keys in field order. `tags` comes first
unless a field of type `tags` says where it goes. Fields with no value are
left out.

### Link suggestions

Use `to: person` to suggest notes with the registered person type's tag,
including a custom tag. A bare link suggests all Markdown files. For
compatibility, an unknown `to` alone also suggests all Markdown files and
produces a definition warning.

Use `query` to pick notes with [Obsidian Bases](https://help.obsidian.md/bases/syntax).
This works before the target has a Shelftype type. On a list, put the query on
the link under `of`. On a single link, put it directly on the field.

```yaml
fields:
  - name: circles
    type: list
    of:
      type: link
      query:
        filters:
          and:
            - file.hasTag("circle")
            - '!file.inFolder("_meta")'
        sort:
          - property: file.basename
            direction: ASC
  - name: effort
    type: link
    query:
      filters:
        and:
          - file.hasTag("effort")
          - intensity != "complete"
```

Bases includes inline and nested tags in `file.hasTag`. The folder exclusion
above also excludes subfolders of `_meta`. Inline queries take `filters`,
`sort`, or both, and can include a `formulas` mapping. Each sort entry has a
property and a direction (`ASC` or `DESC`). The default is ascending basename.

To reuse a saved view's filters and ordering, give the vault-relative path and
view name together. Keep inline options in the Base itself.

```yaml
- name: outreach
  type: link
  query:
    base: _meta/bases/People.base
    view: Outreaches
```

Queries consider Markdown notes outside the types folder and skip files
excluded in Obsidian. If you also set `to`, candidates must carry the
registered type's exact frontmatter tag **and** match the query. An unknown
`to` with a query gives no suggestions. Omit `to` during migration.

The creation form and fields panel filter results by the text you type and
show up to 50 matches in query order. A saved view's limit applies before
this search. Remove the limit to search all matching notes. In the fields
panel, `this` refers to the note being edited. Avoid `this` in creation forms
because the new note does not exist yet. A query with no matches stays empty.

Queries require the Bases core plugin and use internal Obsidian APIs. A
malformed definition produces a definition warning. If Bases is unavailable
or a query fails to load, the picker shows a notice and no suggestions.
If a filter throws on individual notes, the picker skips those notes and
reports the count and first error.
You can still type a link manually. A query only chooses suggestions: it
does not check or rewrite a link.

### Checking links

Shelftype checks each link against the note it points at:

- **The note does not exist.** This is allowed, as it is in Obsidian, and
  the link is flagged.
- **The note does not have the type in `to`.** The link is flagged in the
  fields panel and the creation dialog, and saved anyway. The CLI refuses it
  and changes nothing, since an agent cannot see a flag before it acts.

A flag sits under the field, with what is wrong and how to fix it. A note
has a type when its tags include the type's tag, so a note with several
types counts as each of them. Links in a list are checked one by one. A
`to` naming a type that is not defined checks only that the note exists.

## Placeholders

`template.md`, the filename pattern and string defaults may contain:

| Placeholder       | Becomes                                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------- |
| `{{field_name}}`  | That field's value. Lists are joined with commas.                                            |
| `{{title}}`       | The note's name. Not available inside `filename`.                                            |
| `{{date}}`        | The note's date as `YYYY-MM-DD`: the period's first day on a periodic type, otherwise today. |
| `{{date:FORMAT}}` | The same date in a Moment format.                                                            |
| `{{time}}`        | The time of creation, `HH:mm`. `{{time:FORMAT}}` also works.                                 |
| `{{type}}`        | The type's name.                                                                             |

A placeholder that names nothing known is left as written. In a filename,
characters a file name cannot hold become `-`, so a title of `1:1 Sam` gives
`1-1 Sam`.

## Templater

`template.md` may contain Templater tags (`<% ... %>`), including calls to
your own `tp.user` scripts. Shelftype fills its
own placeholders and writes the frontmatter first, then hands the note to
Templater if it is installed. If it is not, Shelftype shows a notice and
leaves the tags in place.

## Periodic types

`periodic: daily` (or `weekly` and so on) marks a type whose notes are named
by date. Periodic Notes stays in charge of the name and the folder: Shelftype
reads the format and folder from its settings, and falls back to the type's
`folder` and the usual formats (`YYYY-MM-DD`, `gggg-[W]ww`, `YYYY-MM`,
`YYYY-[Q]Q`, `YYYY`) when it is not installed.

Creating a periodic note takes a date (today by default) instead of a
filename. `{{date}}` is the first day of the note's period.

A link field with `relation` is computed, not asked for:

| `relation`                         | Value                                                                      |
| ---------------------------------- | -------------------------------------------------------------------------- |
| `previous`, `next`                 | The nearest earlier or later note of this type that exists.                |
| `week`, `month`, `quarter`, `year` | The note for the period containing this one, whether or not it exists yet. |

When a note is created, the notes either side of it are updated too: the
previous note's `next` and the following note's `previous` point at the new
one.

Shelftype owns these links. The fields panel shows them as links to follow,
not to edit, and the CLI does not take them. A link that is no longer what
Shelftype would set, such as `previous` after the note before it is deleted,
is flagged in the panel with an **Update** button that sets it. A `week`,
`month`, `quarter` or `year` link to a note that does not exist yet is not
flagged.

## Applying a type to new notes

When an empty Markdown file appears in a type's folder, Shelftype gives it
that type's frontmatter, tags and body, and its period links if it is
periodic. It does not matter what created the file: Calendar, Periodic Notes,
the file explorer, a sync client, or an agent writing to disk. A file that
already has content is left alone. This can be turned off in settings.

## Creating a note from a script

`createObject` creates a note, as `obsidian shelftype:new:<type>` does, from a
script or another plugin:

```js
const { path, cancelled } =
  await app.plugins.plugins.shelftype.api.createObject("person", {
    values: { first_name: "Ada", last_name: "Lovelace", slug: "ada" },
    with: ["web"],
    form: true,
    open: true,
  });
```

The options, with their defaults first:

| Option    | Values                                 | What it does                                                                                                                                                  |
| --------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `values`  | field values                           | Values in the shape the frontmatter takes, checked as `applyType` checks them. Fields left out take their defaults.                                           |
| `with`    | type names                             | Other types the note is created as too. They add their tags, fields and form fields; the path and body come from the type.                                    |
| `date`    | today, `YYYY-MM-DD`                    | Periodic types only: any date in the note's period. Give a periodic note's date here, not in `values`.                                                        |
| `content` | none, Markdown                         | Added after the body template.                                                                                                                                |
| `form`    | `false`, `true`, a list of field names | Ask for values first: `true` shows the `form` fields of the type and of the types in `with`, prefilled from `values`. A periodic type also asks for its date. |
| `open`    | `false`, `true`                        | Open the new note.                                                                                                                                            |

It resolves with `{ path }`. Every check, including whether the note's name
is free, runs before anything is written: on a failure the promise rejects
and nothing is created. A periodic note that already exists is an error too,
where the "New" command would open it. With a form, a failure shows in the
form instead, so it can be fixed and submitted again; cancelling resolves
with `{ cancelled: true }`, and no path, and creates nothing.

## Typing a note that already exists

`applyType` gives an existing note a type, with values from a script or
another plugin. It is how a template run by another plugin, such as the
Google Calendar plugin's event-note template, hands a note to Shelftype:

```js
const { path, cancelled } = await app.plugins.plugins.shelftype.api.applyType(
  tp.config.target_file, // a TFile or a vault path
  "interaction",
  {
    values: { "event-id": "abc123", date: "2026-12-21", title: "Planning" },
    form: true,
  },
);
```

The options, with their defaults first:

| Option        | Values                                 | What it does                                                                                                                                |
| ------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `values`      | field values                           | Values in the shape the frontmatter takes. A name that is not one of the type's fields is an error.                                         |
| `frontmatter` | `"overwrite"`, `"fill-empty"`          | Whether given values replace the note's, or only fill keys it has no value for.                                                             |
| `body`        | `"template"`, `"keep"`                 | Whether to add `template.md` when the note's body is empty.                                                                                 |
| `location`    | `"move"`, `"rename"`, `"keep"`         | Move the note into the type's folder and name it with `filename`, name it where it is, or leave it. A mixin can only `"keep"`, its default. |
| `templater`   | `true`, `false`                        | Run Templater tags in the body it adds. Inside another Templater run, they run once that run has finished.                                  |
| `form`        | `false`, `true`, a list of field names | Ask for values first: `true` shows the type's `form` fields, prefilled from `values`.                                                       |

Defaults fill keys that are still empty, and the type's tags are added. Every
check, including whether the new name is free, runs before anything is
written: on a failure the promise rejects and the note is left as it was.
With a form, a failure shows in the form instead, so it can be fixed and
saved again; cancelling resolves with `cancelled: true` and changes nothing.
Until the call settles, form open or not, applying a type to new notes leaves
the note alone.

The CLI does the same without a form:
`obsidian shelftype:apply:<type> path=<note> values.title=…`, with the options
above as flags of the same names.

## Changing the fields of a typed note

`setFields` changes some fields of a note that already has the type, and
nothing else: no defaults, tags or body. A value that is empty (`null`,
`""` or `[]`) removes the field. A note without the type's tag, a name that
is not one of the type's fields, or clearing a required field is an error,
and every value is checked before anything is written.

The note keeps its name unless its primary type has `rename: auto` or the
call asks for a new one. A fourth argument, `{ location }`, decides:
`"rename"` names the note from its new fields where it is, `"move"` also puts
it in its type's folder, and `"keep"` leaves it. The new name is checked
with the values, so a name another note has changes nothing. See Renaming a
note from its fields.

```js
await app.plugins.plugins.shelftype.api.setFields(
  "objects/people/Ada Lovelace.md", // a TFile or a vault path
  "person",
  { company: "Analytical Engines", linkedin: null },
);
```

On the CLI it is `obsidian shelftype:set:<type> path=<note> values.<name>=…`.
An empty flag, such as `values.linkedin=`, clears the field. For a field that
comes from a mixin, use the mixin's command: `shelftype:set:web`. It takes
`location=rename`, `move` or `keep` as well.

`shelftype:new:<type>`, `shelftype:apply:<type>` and `shelftype:set:<type>`
refuse a link to a note
that does not have the field's `to` type, and change nothing. A link to a
note that does not exist is saved, and the command prints a line starting
`Warning:` for it after the note's path. See Checking links.

## Renaming a note from its fields

A note is named from its fields when it is created. Change those fields
later, such as a person's last name or an interaction's title, and the name
it has no longer matches. The type's `rename` key says what happens then:

| `rename` | What an edit does                                                                                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ask`    | The default. The fields panel shows the name the fields give the note, with a **Rename** button.                                                                                     |
| `auto`   | The note is renamed when the edit is finished: when you leave the field, or at once for a dropdown or checkbox. `setFields`, `shelftype:set:<type>` and `set` actions rename it too. |
| `never`  | Nothing. The note keeps its name until you rename it.                                                                                                                                |

Whatever `rename` says, the **Rename this note from its fields** command,
`obsidian shelftype:refile path=<note>` and the API rename a note when asked:

```js
const { from, path, changed } = await app.plugins.plugins.shelftype.api.refile(
  "objects/people/Ada Lovelace.md", // a TFile or a vault path
  { location: "rename" }, // or "move", into the type's folder
);
```

The note keeps its folder unless `location` is `"move"`. `dry-run` on the CLI
(`dryRun: true` in the API) reports the new path without renaming. Obsidian
updates links to the note as its "Automatically update internal links"
setting says.

The note's primary type names it, from the values in its frontmatter now:

- Another note with the new name is an error, and nothing changes. The
  panel says so instead of offering the button.
- A periodic type's notes are named by Periodic Notes, and a mixin has no
  filename, so neither is renamed.
- A filename with `{{time}}`, or with `{{date}}` and no `date` field, holds
  the moment the note was made, which its fields cannot give back. Such a
  note is not renamed, and `shelftype:check` warns about a `rename` key on
  its type.

## The fields panel

A note that has a type shows the type's fields as a form where its
properties sit, in reading view and in live preview. It is the form that
created the note, filled in. Each field's editor comes from its type: a text
box, text area, number box, checkbox, date picker, dropdown, note picker, or
a list or group of those. A change is written to frontmatter as you make it.

This is the only place a note's fields are edited. There is no edit dialog
and no inline widget syntax.

- The panel's heading names the note's types. Clicking it folds that note's
  panel down to the heading. The fold is remembered per note, on this
  device, the way Obsidian remembers the fold of a note's properties. The
  **Edit this object's fields** command unfolds it.
- Fields with no value yet are tucked behind a "Show N empty fields" toggle,
  apart from required ones.
- The type's action buttons sit under the fields.
- Obsidian's own properties block stays below the panel for whatever the
  type does not define: `tags`, and any stray keys. Its rows for the panel's
  fields are hidden, so each value has one editor.
- Source mode shows the frontmatter as text and has no panel.
- A value that no longer fits its field is kept, and flagged under the
  field. See When a type changes.

## Headers and footers

`header.md` is rendered above the content of every note that has the type,
below the title and properties. `footer.md` is rendered below the content.
Both show in reading view and in the editor, and neither is written into the
note. Queries in them (Dataview and the like) see the note as the current
file.

They also show wherever the whole note is shown inside something else: a
hover preview, in reading or editing mode, a `![[note]]` embed, and a canvas
card. A preview or embed of part of a note, such as `![[note#Heading]]`,
shows neither.

## Actions

```yaml
actions:
  - id: remove-from-inbox
    label: Remove from inbox
    do: remove-tag
    tag: inbox
```

| `do`         | Needs            | Does                            |
| ------------ | ---------------- | ------------------------------- |
| `remove-tag` | `tag`            | Removes the tag from the note.  |
| `add-tag`    | `tag`            | Adds the tag.                   |
| `set`        | `field`, `value` | Sets a field to a fixed value.  |
| `command`    | `command`        | Runs an Obsidian command by ID. |

A type's actions are shown as buttons in the fields panel of its notes.
`style: default` makes the button plain instead of accented. A tag action's
button is disabled when it would change nothing.

On the CLI, `obsidian shelftype:action path=<note> id=<id>` runs one of a
note's actions and prints its path. When the action would change nothing, it
says so and changes nothing. A `command` action acts on the active note, so
the note is opened and made active first, from the CLI and from its button
alike.

## Notes with more than one type

A note can carry several type tags and so be several types at once: an essay
that is also a `web` page, a map that is also an effort.

**Which types a note has.** Every defined type whose tag is among the note's
tags. Identity is by tag, never by folder.

**Their order.** The **primary** type is the one whose folder holds the note
(the deepest folder, if folders nest). The other types follow in the order
their tags appear in the note's `tags`. If no type's folder holds the note,
tag order alone decides.

**What combines** (built):

- _Fields_ are the union, in type order. When two types define a field with
  the same name, the earlier type's definition wins, so the primary type has
  the last word on any clash.
- _Headers and footers_ are all shown, each stacked in type order.
- _Actions_ are the union by `id`; the earlier type's action wins a clash.
- _The fields panel_ shows the combined fields and actions.

**What can have only one answer.** A note has one path and one body, and
both belong to the type it was created as, which is its primary type:

- _Path._ Creation uses the primary type's `folder` and `filename`, and so
  does renaming a note from its fields. Adding or removing a type later never
  moves or renames the note.
- _Body template._ `template.md` is used once, at creation, from the type
  being created. Adding or removing a type later never touches the body.
- _Apply on create._ An empty note takes the type of the folder it appeared
  in.

**Adding a type** to an existing note (the "Add a type to this note…"
command) adds the type's tags and fills in defaults for its fields where the
note has no value. Nothing else changes. It is `applyType` with
`frontmatter: "fill-empty"`, `body: "keep"`, `location: "keep"` and no
Templater.

**Creating a note as several types** happens in one step. The type being
created is the primary type: its `folder`, `filename` and `template.md` give
the note its path and body. Each added type gives its tags, its fields and
their defaults, and its required fields must have values. Any type can be
added, creatable or mixin, apart from periodic types, whose links come from
the note's period. The primary type's tags come first in the note's `tags`.

- In the creation form, **Also** lists the other types, mixins first.
  Ticking one adds its `form` fields below the primary type's.
- On the CLI, `with=` names the added types, and their fields are
  `values.<name>` flags like the primary type's:
  `obsidian shelftype:new:essay with=web values.title=Hello values.slug=hello`.
  `obsidian help` lists only the primary type's fields.

**Removing a type** takes its tag off the note. The type's extra `tags`, such
as `inbox`, stay, since they may have been added for another reason. Values of
fields that only the removed type defines stay too unless you choose to
delete them; fields another of the note's types defines always stay.
When the primary type is removed, the rest are ordered as usual, by folder
and then by tag order. Removing the last type leaves a plain note.

- **Remove a type from this note…** picks one of the note's types. When the
  type has values no other type defines, it asks whether to keep or delete
  them.
- On the CLI: `obsidian shelftype:remove-type path=<note> type=web`, with
  `fields=remove` to delete those values.
- From a script, with a `TFile` or a vault path:

  ```js
  const { path, fields } = await app.plugins.plugins.shelftype.api.removeType(
    file,
    "web",
    {
      fields: "remove", // default "keep"
    },
  );
  ```

  `fields` lists the keys only that type defined: deleted with
  `fields: "remove"`, otherwise kept.

**Mixins** are types with no `filename`, such as `web`. They exist only to be
added, so they have no creation command of their own.

## When a type changes

A type's definition can change at any time, but notes made from it earlier
keep the shape they were given. Shelftype reports where they no longer fit,
and has commands to rename a field and fill in defaults across a type's
notes.

### Values that no longer fit

A note's values are checked against the fields its types define now:

- **A required field with no value.** A field that became required after
  the note was made.
- **A value that is not an option.** A select value taken out of `options`,
  or written as the option's label. The fix names the nearest option.
- **A value of another kind.** Text in a number field, a date written
  another way, a single value where a list belongs.
- **An unknown key in an object.** A key that is not one of the object
  field's `fields`. Keys at the top of the frontmatter that no type defines
  are not reported: notes carry `aliases`, `cssclasses` and other plugins'
  keys.

None of these stop anything being saved. The fields panel lists them under
the field, as it does link problems (see Checking links). A required field
with a default has a **Fill default** button.

The panel keeps a value it cannot show until you change it, so editing one
part of a note never loses another. A select shows a value that is not an
option as "value (not an option)". A list of objects keeps each item's
unknown keys and old options when another item is edited. A number or date
box that cannot show its value stays empty but keeps the value.

`obsidian shelftype:check-notes` reports the same problems for every typed
note, and the link problems with them, as the file, the field, what is
wrong and the fix. `type=<name>` checks only that type's notes, against its
fields. `format=json` gives
`[{ path, field, at, kind, problem, fix }]`, where `kind` is `required`,
`option`, `shape`, `key`, or one of the link kinds `missing`, `type` and
`relation`. `shelftype:check` checks definitions only.

### Renaming a field

`obsidian shelftype:rename-field type=<name> from=<field> to=<field>`
renames a field everywhere Shelftype stores it:

- its entry under `fields` in `type.md`, keeping comments and layout
- its place in `form`, and the `field:` of actions that set it
- `{{from}}` placeholders in `filename`, defaults, `template.md`,
  `header.md` and `footer.md`
- the key in every note of the type, where it was in the frontmatter

Without `confirm`, the command only lists what it would change, and writes
nothing. It also lists every other line that mentions the old name, for you
to check: Bases filters in `.base` files and in link queries, and
mentions in other types' definitions and in the body templates. Those are
not changed.

It refuses, changing nothing, when:

- a note has values under both names. Clear one and run it again.
- another of a note's types also has a field of the old name. Rename it in
  that type's `type.md` by hand first, then run the command.
- `type.md` is laid out in a way it does not edit, or the edit would
  change more than the name. Rename the field in `type.md` by hand, then
  run the command again to move the notes' values.

Notes are changed first and `type.md` last, so a run that stops part way
can be run again: notes already renamed are skipped. The palette's
**Rename a field of a type…** asks for the type, the field and the new
name, and shows what would change before it renames.

### Filling in defaults

`obsidian shelftype:fill-defaults type=<name>` gives every note of the type
the default of each field it has no value for. `field=<field>` fills one
field. Values already there are never changed. As with renaming, nothing is
written without `confirm`; until then it lists each note and the values it
would get.

Defaults are worked out as for a new note: `{{title}}` is the note's name,
other placeholders read the note's values, and `{{date}}` is the note's
period on a periodic type and today otherwise, not the day the note was
made. A default that does not give a value of the field's kind is left out.
The palette's **Fill in defaults on notes of a type…** lists the notes and
values, and asks before filling them in.

## Reading notes from the CLI

`obsidian shelftype:get path=<note>` shows a note's types, primary first,
the value of every field they define, and their actions, read from the note
as it is on disk, then any problems with its links (see Checking links).
`format=json` gives
`{ path, types, fields: { <name>: value or null }, actions: [{ id, label, applies }], problems: [{ field, problem, fix }] }`.

`obsidian shelftype:list type=<name>` lists the notes that carry a type's
tag, sorted by path, as a tab-separated table with a header row.
`fields=a,b` chooses the columns, which are otherwise the type's `form`
fields. `format=json` gives `[{ path, values }]`, with every field of the
type unless `fields` is given and `null` for a missing value. List values are
joined with `, ` in the table; objects are written as JSON.

## The CLI's value formats

Fields are given to `shelftype:new:<type>`, `shelftype:apply:<type>` and
`shelftype:set:<type>` as `values.<name>` flags, such as `values.first_name=Ada`, so they never clash
with the commands' own options. A field given by its bare name is an error. The prefix matches the `values`
option of `applyType`.

The CLI passes every flag as a string, so each field type has a convention.
`obsidian shelftype:describe type=<name>` shows them for a given type.

| Field type           | Write it as                                         |
| -------------------- | --------------------------------------------------- |
| text, textarea       | the text                                            |
| number               | `4.5`                                               |
| boolean              | the bare flag, or `true` / `false`                  |
| date                 | `2026-01-31`                                        |
| datetime             | `"2026-01-31 09:00"`                                |
| select               | an option value (or its label)                      |
| link                 | a note name, with or without `[[ ]]`                |
| list                 | `"one,two"`, or a JSON array if an item has a comma |
| object, list of them | JSON                                                |
