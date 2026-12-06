---
label: Person
plural: People
description: Someone I know or have met.
icon: contact
folder: objects/people
filename: "{{first_name}} {{last_name}}"
tags:
  - inbox
fields:
  - name: first_name
    required: true
  - name: last_name
    required: true
  - name: birthday
    type: date
  - name: phone_numbers
    type: list
    of:
      type: object
      fields:
        - name: type
          type: select
          options: [mobile, home, unknown]
        - name: number
  - name: addresses
    type: list
  - company
  - name: emails
    type: list
  - facebook
  - github
  - image
  - job_title
  - linkedin
  - location
  - twitter
  - name: circles
    type: list
    of: { type: link, to: circle }
  - name: outreaches
    type: list
    of: { type: link, to: outreach }
  - name: websites
    type: list
form:
  - first_name
  - last_name
---

A person. New people land in `objects/people`, named first and last name,
tagged `inbox` and `person`.

%% shelftype:embed %%

`field:first_name` `field:last_name`

```shelftype
field: emails
label: Emails
```

```shelftype
field: addresses
label: Addresses
```

# Interactions

```dataview
TABLE
  summary as "Summary",
  participants as "Participants",
  choice(
    venue = "google-meet",
    "Google Meet",
  choice(
    venue = "zoom",
    "Zoom",
  choice(
    venue = "in-person",
    "In Person",
  choice(
    venue = "call",
    "Call",
  "?")))) as "Venue"
FROM #interaction AND !"_meta"
WHERE contains(participants, [[]])
SORT date DESC
LIMIT 25
```
