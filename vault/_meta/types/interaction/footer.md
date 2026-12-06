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
