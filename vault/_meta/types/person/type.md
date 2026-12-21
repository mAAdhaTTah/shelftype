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
    of:
      type: link
      query:
        filters:
          and:
            - file.hasTag("circle")
            - '!file.inFolder("_meta")'
        sort:
          - property: file.basename
            direction: ASC
  - name: outreaches
    type: list
    of:
      type: link
      query:
        filters:
          and:
            - file.hasTag("outreach")
            - '!file.inFolder("_meta")'
        sort:
          - property: file.basename
            direction: ASC
  - name: websites
    type: list
form:
  - first_name
  - last_name
---

A person. New people land in `objects/people`, named first and last name,
tagged `inbox` and `person`.
