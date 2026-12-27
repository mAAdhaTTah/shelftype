# Notes with more than one type

A note can carry several type tags and so be several types at once: an essay
that is also a `web` page, a map that is also an effort.

**Which types a note has.** Every defined type whose tag is among the note's
tags. Identity is by tag, never by folder.

**Their order.** The **primary** type is the one whose folder holds the note
(the deepest folder, if folders nest). The other types follow in the order
their tags appear in the note's `tags`. If no type's folder holds the note,
tag order alone decides.

**What combines:**

- _Fields_ are the union, in type order. When two types define a field with
  the same name, the earlier type's definition wins, so the primary type has
  the last word on any clash.
- _Headers and footers_ are all shown, each stacked in type order.
- _Actions_ are the union by `id`; the earlier type's action wins a clash.
- _The fields panel_ shows the combined fields and actions.

**What can have only one answer.** A note has one path and one body, and
both belong to the type it was created as, which is its primary type:

- _Path._ Creation uses the primary type's `folder` and `filename`, and so
  does [renaming a note from its fields](notes.md#renaming-a-note-from-its-fields).
  Adding or removing a type later never moves or renames the note.
- _Body template._ `template.md` is used once, at creation, from the type
  being created. Adding or removing a type later never touches the body.
- _Apply on create._ An empty note takes the type of the folder it appeared
  in.

**Adding a type** to an existing note (the "Add a type to this note…"
command) adds the type's tags and fills in defaults for its fields where the
note has no value. Nothing else changes. It is
[`applyType`](api.md#typing-a-note-that-already-exists) with
`frontmatter: "fill-empty"`, `body: "keep"`, `location: "keep"` and no
Templater.

**Creating a note as several types** happens in one step. The type being
created is the primary type: its `folder`, `filename` and `template.md` give
the note its path and body. Each added type gives its tags, its fields and
their defaults, and its required fields must have values. Any type can be
added, creatable or [mixin](type-definitions.md#schema-keys), apart from
periodic types, whose links come from the note's period. The primary type's
tags come first in the note's `tags`.

- In the creation form, **Also** lists the other types, mixins first.
  Ticking one adds its `form` fields below the primary type's.
- On the CLI, `with=` names the added types, and their fields are
  `values.<name>` flags like the primary type's:
  `obsidian shelftype:new:essay with=web values.title=Hello values.slug=hello`.
  `obsidian help` lists only the primary type's fields.
- From a script, [`createObject`](api.md#creating-a-note) takes the added
  types as `with`.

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
- From a script: [`removeType`](api.md#removing-a-type).
