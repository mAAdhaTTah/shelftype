# Type definitions

A type is a folder in the types folder (`_meta/types` unless changed in
settings), named after the type. The format is plain data: there is no
scripting in it. Expect it to change while real types are converted to it.

This page is the format. What typed notes do in Obsidian, and the other ways
to work with them, are in [More](#more).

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
Where `header.md` and `footer.md` show is in
[Headers and footers](notes.md#headers-and-footers).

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
| `rename`      | `ask`, `auto` or `never`: what an edit to the fields in `filename` does.                |
| `periodic`    | `daily`, `weekly`, `monthly`, `quarterly` or `yearly`. See [Periodic types].            |
| `fields`      | The frontmatter fields, in the order they are written. See [Fields].                    |
| `form`        | Names of the fields the creation form asks for, in order. Defaults to all input fields. |
| `actions`     | Buttons. See [Actions].                                                                 |

[Periodic types]: #periodic-types
[Fields]: #fields
[Actions]: #actions

What each `rename` value does is in
[Renaming a note from its fields](notes.md#renaming-a-note-from-its-fields).

A type with neither `filename` nor `periodic` is a **mixin**, such as `web`:
it cannot be created on its own, only added to a note that already has a
type, so it has no creation command. See
[Notes with more than one type](multiple-types.md).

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

| Type       | Stored as                | Extra keys                                                 |
| ---------- | ------------------------ | ---------------------------------------------------------- |
| `text`     | string                   |                                                            |
| `textarea` | string, may span lines   |                                                            |
| `number`   | number                   | `min`, `max`, `step`                                       |
| `boolean`  | `true` or `false`        |                                                            |
| `date`     | `YYYY-MM-DD`             |                                                            |
| `datetime` | `YYYY-MM-DD HH:mm`       |                                                            |
| `select`   | one of the option values | `options`: a list of values, or a mapping value → label    |
| `link`     | `"[[Note name]]"`        | `to`, `query`, `extensions`, `relation`. See [Link fields] |
| `list`     | YAML list                | `of`: a type name or a field mapping. Defaults to text     |
| `object`   | YAML mapping             | `fields`: the keys, as field definitions                   |
| `tags`     | (not a field)            | Marks where `tags` sits among the keys                     |

[Link fields]: #link-fields

A new note's frontmatter has its keys in field order. `tags` comes first
unless a field of type `tags` says where it goes. Fields with no value are
left out.

### Number fields

Use any combination of `min`, `max` and `step` to limit a number. For example,
this field accepts the integers 1 through 5.

```yaml
fields:
  - name: rank
    type: number
    min: 1
    max: 5
    step: 1
```

Both bounds are inclusive. Steps start at `min`, or at zero when there is
no minimum. With `min: 0.5` and `step: 1`, the choices are 0.5, 1.5, 2.5 and
so on. A maximum must also fall on a step to be a valid choice. Without
`step`, any number within the bounds is allowed, including fractions.

Write finite numbers without quotes. A step must be positive. Shelftype
reports and ignores invalid keys, including these keys on other field types.
If `min` exceeds `max`, it ignores both bounds.

The creation form, fields panel, CLI and API check new values. After adding
constraints, run `obsidian shelftype:check-notes` to find existing violations.
Checking leaves the notes unchanged.

### Link fields

`to: person` says the link points at a note of the person type. The picker
suggests notes with the registered person type's tag, including a custom
tag, and a link to a note of another type is flagged. A bare link suggests
all Markdown files. For compatibility, an unknown `to` alone also suggests
all Markdown files and produces a definition warning.

Use `extensions` to suggest files by extension. Put it on the link itself,
under `of` for a list.

```yaml
fields:
  - name: portrait
    type: link
    extensions: [png, jpg, jpeg, webp]
  - name: pictures
    type: list
    of:
      type: link
      extensions: [png, jpg, jpeg, webp]
```

Supply a nonempty list of extensions. Matching ignores case and accepts a
leading dot. The picker searches and inserts vault paths, so two files named
`Photo.png` in different folders stay distinct. For example, choosing
`Photos/Photo.png` saves `[[Photos/Photo.png]]`. You can still enter any link
by hand. The filter never changes existing links. Combining `extensions` with
`to`, `query` or `relation` produces a warning and disables suggestions.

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

A query only chooses suggestions: it does not check or rewrite a link. How
the picker shows its results, and how links are checked, is in
[Link suggestions](notes.md#link-suggestions) and
[Checking links](notes.md#checking-links).

`relation` makes a link computed rather than asked for. It is for periodic
types: see [Periodic types].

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
`YYYY-[Q]Q`, `YYYY`) when it is not installed. `{{date}}` is the first day of
the note's period.

A link field with `relation` is computed, not asked for:

| `relation`                         | Value                                                                      |
| ---------------------------------- | -------------------------------------------------------------------------- |
| `previous`, `next`                 | The nearest earlier or later note of this type that exists.                |
| `week`, `month`, `quarter`, `year` | The note for the period containing this one, whether or not it exists yet. |

How periodic notes are created and how Shelftype keeps these links up to
date is in [Periodic notes](notes.md#periodic-notes).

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

`style: default` makes the button plain instead of accented. How the buttons
behave is in [Action buttons](notes.md#action-buttons).

## More

- [Typed notes](notes.md): creating them, the fields panel, headers and
  footers, renaming, link checks and periodic notes.
- [Notes with more than one type](multiple-types.md).
- [When a type changes](changing-types.md): notes that no longer fit, and
  renaming a field or filling in defaults across a type's notes.
- [Script API](api.md): creating, typing and changing notes from a script or
  another plugin.
- [CLI reference](cli.md): every command, as `obsidian help` shows it. On
  the CLI, `obsidian shelftype` lists them.
