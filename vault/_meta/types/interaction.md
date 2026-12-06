---
label: Interaction
description: A meeting, call or conversation with one or more people.
icon: heart-handshake
folder: objects/interactions
filename: "{{date}} {{title}}"
tags:
  - inbox
fields:
  - name: event-id
    label: Event ID
    description: The calendar event this note is for.
  - name: date
    type: date
    required: true
    default: "{{date}}"
  - name: title
    required: true
  - name: venue
    type: select
    options:
      google-meet: Google Meet
      zoom: Zoom
      in-person: In Person
      call: Call
  - name: summary
    type: textarea
  - name: tags
    type: tags
  - name: participants
    type: list
    of: { type: link, to: person }
form:
  - title
  - date
  - participants
  - venue
  - summary
actions:
  - id: remove-from-inbox
    label: Remove from inbox
    do: remove-tag
    tag: inbox
---

An interaction. New ones land in `objects/interactions`, named by date and
title, tagged `inbox` and `interaction`.

%% shelftype:template %%

# Notes

%% shelftype:embed %%

## Summary

```shelftype
field: summary
```

```shelftype
action: remove-from-inbox
```

## Recent Interactions

```dataviewjs
const current = dv.current();
const participants = current.participants ?? [];
for (const link of participants) {
  const participant = dv.page(link);
  if (!participant) continue;
  dv.header(3, participant.first_name + ' ' + participant.last_name);
  const relatedInteractions = dv.pages(`#interaction`)
    .where(page => dv.array(page.participants).includes(link) && !dv.equal(page.file.link, current.file.link))
    .sort(page => page.date, "desc")
    .limit(5);
  dv.table(["Interaction", "Summary"], relatedInteractions.map(i => [i.file.link, i.summary]));
}
```
