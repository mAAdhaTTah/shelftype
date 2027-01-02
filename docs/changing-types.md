# When a type changes

A type's definition can change at any time, but notes made from it earlier
keep the shape they were given. Shelftype reports where they no longer fit,
and has commands to rename a field and fill in defaults across a type's
notes.

## Values that no longer fit

A note's values are checked against the fields its types define now:

- **A required field with no value.** A field that became required after
  the note was made.
- **A value that is not an option.** A select value taken out of `options`,
  or written as the option's label. The fix names the nearest option.
- **A number outside its limits.** A value below `min`, above `max`, or
  between the steps allowed by [the field](type-definitions.md#number-fields).
- **A value of another kind.** Text in a number field, a date written
  another way, a single value where a list belongs.
- **An unknown key in an object.** A key that is not one of the object
  field's `fields`. Keys at the top of the frontmatter that no type defines
  are not reported: notes carry `aliases`, `cssclasses` and other plugins'
  keys.

None of these stop anything being saved. The fields panel lists them under
the field, as it does link problems (see
[Checking links](notes.md#checking-links)). A required field with a default
has a **Fill default** button.

The panel keeps a value it cannot show until you change it, so editing one
part of a note never loses another. A select shows a value that is not an
option as "value (not an option)". A list of objects keeps each item's
unknown keys and old options when another item is edited. A number or date
box that cannot show its value stays empty but keeps the value.

`obsidian shelftype:check-notes` reports the same problems for every typed
note, and the link problems with them, as the file, the field, what is
wrong and the fix. `type=<name>` checks only that type's notes, against its
fields. `shelftype:check` checks definitions only.

## Renaming a field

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

## Filling in defaults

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
