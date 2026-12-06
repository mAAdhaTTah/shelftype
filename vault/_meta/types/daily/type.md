---
label: Daily
plural: Daily notes
description: The note for one day. Periodic Notes decides its name and folder.
icon: calendar
periodic: daily
folder: objects/daily
fields:
  - name: date
    type: date
    default: "{{date}}"
  - name: tags
    type: tags
  - name: previous
    type: link
    to: daily
    relation: previous
  - name: next
    type: link
    to: daily
    relation: next
  - name: week
    type: link
    to: weekly
    relation: week
form: []
---

A daily note. An empty note created in `objects/daily` (by Calendar, by
Periodic Notes, or by anything else) gets this body, and its `previous`,
`next` and `week` links are set. The last lines of `template.md` are
Templater tags, which Templater runs after Shelftype has filled in the rest.
