---
label: Web
plural: Web pages
description: A mixin for notes published to the website. It has no folder or filename, so it is added to a note that already has a type.
icon: globe
fields:
  - slug
  - title
  - description
  - name: published_at
    type: datetime
  - name: updated_at
    type: datetime
  - name: share
    type: boolean
---

%% shelftype:embed %%

## Publishing

```shelftype
fields: [slug, published_at, share]
```
