# Script API

Scripts and other plugins reach Shelftype at
`app.plugins.plugins.shelftype.api`. Each call does what one of the CLI
commands does, and takes a note as a `TFile` or a vault path.

`createObject`, `applyType` and `setFields` check every value, and whether
the note's new name is free, before they write anything: on a failure the
promise rejects and nothing changes.

## Creating a note

`createObject` creates a note, as `obsidian shelftype:new:<type>` does:

```js
const { path, existed, cancelled } =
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

It resolves with `{ path, existed: false }`. With a form, a failure shows in
the form instead, so it can be fixed and submitted again; cancelling resolves
with `{ cancelled: true }`, and no path, and creates nothing.

A periodic note that already exists for the date is given back, as the "New"
command opens it: the call resolves with `{ path, existed: true }`, leaves the
note as it was, and does not use `values` or `content`. `open` opens it. With
`with`, it is an error instead, as is a name that is taken for any other
type.

See [Notes with more than one type](multiple-types.md) for what `with` does.

## Typing a note that already exists

`applyType` gives an existing note a type, with values. It is how a template
run by another plugin, such as the Google Calendar plugin's event-note
template, hands a note to Shelftype:

```js
const { path, existed, cancelled } =
  await app.plugins.plugins.shelftype.api.applyType(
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

Defaults fill keys that are still empty, and the type's tags are added. On a
failure the note is left as it was. With a form, a failure shows in the form
instead, so it can be fixed and saved again; cancelling resolves with
`cancelled: true` and changes nothing. Until the call settles, form open or
not, [applying a type to new notes](notes.md#applying-a-type-to-new-notes)
leaves the note alone.

`obsidian shelftype:apply:<type>` does the same without a form, with the
options above as flags of the same names.

## Changing the fields of a typed note

`setFields` changes some fields of a note that already has the type, and
nothing else: no defaults, tags or body. A value that is empty (`null`,
`""` or `[]`) removes the field. A note without the type's tag, a name that
is not one of the type's fields, or clearing a required field is an error.

```js
await app.plugins.plugins.shelftype.api.setFields(
  "objects/people/Ada Lovelace.md", // a TFile or a vault path
  "person",
  { company: "Analytical Engines", linkedin: null },
);
```

The note keeps its name unless its primary type has `rename: auto` or the
call asks for a new one. A fourth argument, `{ location }`, decides:
`"rename"` names the note from its new fields where it is, `"move"` also puts
it in its type's folder, and `"keep"` leaves it. The new name is checked
with the values, so a name another note has changes nothing. See
[Renaming a note from its fields](notes.md#renaming-a-note-from-its-fields).

On the CLI it is `obsidian shelftype:set:<type>`. For a field that comes from
a mixin, use the mixin's command: `shelftype:set:web`.

## Renaming a note

`refile` names a note from its fields, as **Rename this note from its
fields** and `obsidian shelftype:refile` do, whatever its type's `rename`
says:

```js
const { from, path, changed } = await app.plugins.plugins.shelftype.api.refile(
  "objects/people/Ada Lovelace.md", // a TFile or a vault path
  { location: "rename" }, // or "move", into the type's folder
);
```

The note keeps its folder unless `location` is `"move"`. `dryRun: true`
reports the new path without renaming. When a note cannot be renamed is in
[Renaming a note from its fields](notes.md#renaming-a-note-from-its-fields).

## Removing a type

`removeType` takes a type off a note, as **Remove a type from this note…**
and `obsidian shelftype:remove-type` do:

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
`fields: "remove"`, otherwise kept. What else changes is in
[Notes with more than one type](multiple-types.md).
