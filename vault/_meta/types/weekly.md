---
label: Weekly
plural: Weekly notes
description: The note for one week. Periodic Notes decides its name and folder.
icon: calendar-days
periodic: weekly
folder: objects/weekly
fields:
  - name: week_of
    default: "{{title}}"
  - name: tags
    type: tags
  - name: previous
    type: link
    to: weekly
    relation: previous
  - name: next
    type: link
    to: weekly
    relation: next
  - name: quarter
    type: link
    to: quarterly
    relation: quarter
form: []
---

%% shelftype:template %%

# Weekly Planning: {{title}}

## Journal

- What is worth remembering about this week?
- What did I accomplish this week?

## Goals

## Schedule

```gEvent
type: week
date: <% tp.date.now() %>
showAllDay: true
hourRange: [8, 23]
timespan: 7
```
