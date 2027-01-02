# Typed notes

What a type does to its notes in Obsidian. The type's own files are described
in [Type definitions](type-definitions.md).

## Creating a note

Each creatable type has a **New &lt;type&gt;** command, and **New object…**
picks a type first. Either opens the type's form: the fields in its `form`
key, with their defaults. The note is created in the type's `folder`, named
by its `filename`, with the type's tags and `template.md` as its body.

`obsidian shelftype:new:<type>` does the same without a form, with each field
given as a `values.<name>` flag. Scripts and other plugins use
[`createObject`](api.md#creating-a-note). To create a note as several types at
once, see [Notes with more than one type](multiple-types.md).

### Applying a type to new notes

When an empty Markdown file appears in a type's folder, Shelftype gives it
that type's frontmatter, tags and body, and its period links if it is
periodic. It does not matter what created the file: Calendar, Periodic Notes,
the file explorer, a sync client, or an agent writing to disk. A file that
already has content is left alone. This can be turned off in settings.

A note that already has content is given a type with **Add a type to this
note…**, `obsidian shelftype:apply:<type>`, or
[`applyType`](api.md#typing-a-note-that-already-exists).

## The fields panel

A note that has a type shows the type's fields as a form where its
properties sit, in reading view and in live preview. It is the form that
created the note, filled in. Each field's editor comes from its type: a text
box, text area, number box, checkbox, date picker, dropdown, note picker, or
a list or group of those. A change is written to frontmatter as you make it.

This is the only place in Obsidian a note's fields are edited. There is no
edit dialog and no inline widget syntax. Outside Obsidian, use
`obsidian shelftype:set:<type>` or
[`setFields`](api.md#changing-the-fields-of-a-typed-note).

- The panel's heading names the note's types. Clicking it folds that note's
  panel down to the heading. The fold is remembered per note, on this
  device, the way Obsidian remembers the fold of a note's properties. The
  **Edit this object's fields** command unfolds it.
- Fields with no value yet are tucked behind a "Show N empty fields" toggle,
  apart from required ones.
- The type's [action buttons](#action-buttons) sit under the fields.
- Obsidian's own properties block stays below the panel for whatever the
  type does not define: `tags`, and any stray keys. Its rows for the panel's
  fields are hidden, so each value has one editor.
- Source mode shows the frontmatter as text and has no panel.
- A value that no longer fits its field is kept, and flagged under the
  field. See [When a type changes](changing-types.md).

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

## Action buttons

A type's [actions](type-definitions.md#actions) are shown as buttons in the
fields panel of its notes. A tag action's button is disabled when it would
change nothing.

On the CLI, `obsidian shelftype:action path=<note> id=<id>` runs one of a
note's actions and prints its path. When the action would change nothing, it
says so and changes nothing. A `command` action acts on the active note, so
the note is opened and made active first, from the CLI and from its button
alike.

## Link suggestions

A link field suggests Markdown notes by default. Use `to` and `query` to
narrow the notes, or `extensions` to search file paths for attachments.
See [Link fields](type-definitions.md#link-fields).

Choosing a suggestion adds the link immediately, whether the field holds one
link or a list. To replace a single link, remove it with **×** and choose
another. To add a link manually, type it and click **Add**. Creating a note
leaves out unfinished searches.

The creation form and fields panel filter results by the text you type and
show up to 50 matches in query order. A saved view's limit applies before
this search. Remove the limit to search all matching notes. In the fields
panel, `this` refers to the note being edited. Avoid `this` in creation forms
because the new note does not exist yet. A query with no matches stays empty.

Queries require the Bases core plugin and use internal Obsidian APIs. A
malformed definition produces a definition warning. If Bases is unavailable
or a query fails to load, the picker shows a notice and no suggestions.
If a filter throws on individual notes, the picker skips those notes and
reports the count and first error. You can still type a link manually.

## Checking links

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

On the CLI, `shelftype:new:<type>`, `shelftype:apply:<type>` and
`shelftype:set:<type>` print a line starting `Warning:` after the note's path
for each link to a note that does not exist. `shelftype:get` lists a note's
link problems, and `shelftype:check-notes` lists them for every typed note.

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
`obsidian shelftype:refile path=<note>` and [`refile`](api.md#renaming-a-note)
rename a note when asked. The note keeps its folder unless asked to move it
into its type's folder. Obsidian updates links to the note as its
"Automatically update internal links" setting says.

The note's primary type names it, from the values in its frontmatter now:

- Another note with the new name is an error, and nothing changes. The
  panel says so instead of offering the button.
- A periodic type's notes are named by Periodic Notes, and a mixin has no
  filename, so neither is renamed.
- A filename with `{{time}}`, or with `{{date}}` and no `date` field, holds
  the moment the note was made, which its fields cannot give back. Such a
  note is not renamed, and `shelftype:check` warns about a `rename` key on
  its type.

## Periodic notes

A [periodic type](type-definitions.md#periodic-types)'s notes are named by
date. Creating one takes a date (today by default) instead of a filename. Its
`relation` links are filled in, not asked for.

When the note for that date already exists, creating it gives back that
note, left as it was, as Calendar does: the **New** command opens it, and
`shelftype:new:<type>` and `createObject` return its path. Values given for
it are not used. When other types are added, it is an error instead.

When a note is created, the notes either side of it are updated too: the
previous note's `next` and the following note's `previous` point at the new
one.

Shelftype owns these links. The fields panel shows them as links to follow,
not to edit, and the CLI does not take them. A link that is no longer what
Shelftype would set, such as `previous` after the note before it is deleted,
is flagged in the panel with an **Update** button that sets it. A `week`,
`month`, `quarter` or `year` link to a note that does not exist yet is not
flagged.
