# UI audit layer

What the UI audit needs from this project, in words. The settings that the scripts read are in
`ui-audit.json`, beside this file. No settings go here.
Everything in `<angle brackets>` is a placeholder — replace it or delete the line.
The app start and sign-in recipe lives in `.delivery-skills/verify.md`.

## Brand

<The colour, type and spacing rules every page keeps. One short paragraph.>

## Base components

<The shared components screens must use, with their import path. One per line.>
`components` in `ui-audit.json` holds the same names, each with the raw elements it replaces:
a tag (`button`), an attribute (`[mat-button]`) or both (`input[type=checkbox]`).

## Design

<Who uses the app and on which device. The apps or the principles that the UI must follow.
`design` in `ui-audit.json` holds the same. Delete the section when the owner gave none.>

## Exceptions

<Each element the audit skips, and why. `exceptions` in `ui-audit.json` holds the same:
`{"match": "<text in the symptom>", "reason": "<what is true of this element, 24 characters or more>"}`.>

## Accounts

<Where each account comes from. `ui-audit.json` names env vars only (`userEnv`, `passwordEnv`), never values.>
