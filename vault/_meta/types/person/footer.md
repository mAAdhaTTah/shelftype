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
