---
name: ui-audit
description: Use when asked to audit the UI, find UI bugs, review every screen with coverage numbers, or when the owner says the app works badly and has no list of what is wrong. For a quick exploratory pass use qa. Not for one file (use that file's review rubric) and not during a delivery run.
---

# UI Audit

Finds the UI defects of a running web app. The audit opens every screen,
tab, dialog, form, filter and table state. It checks each one against
[CHECKLIST.md](CHECKLIST.md) and gives a ranked list of findings with
evidence. It finds defects. It does not change code.

The audit has three passes, and the report keeps them apart:

- **Measure.** Scripts decide what has one answer: the candidate list, the
  map checks, the capture, the crawl, the looks of each control, the raw
  elements in the code, the dedupe and the coverage numbers.
- **Judge.** You look at the screenshots and the measurements: defects that
  a script cannot see, against [CHECKLIST.md](CHECKLIST.md), and weak design,
  against [DESIGN.md](DESIGN.md).
- **Reproduce.** You do each serious finding by hand in the app. A 🔴
  finding that nobody reproduced is not in the report.

It is a one-time review, as a product owner and a designer would do it. It
does not watch for later regressions: visual regression tests do that.

Everything project-specific comes from the project layer, two files in
`.delivery-skills/`: `ui-audit.json` holds the settings that the scripts read,
and `ui-audit.md` holds the prose that you and the human read (the brand,
the base components, the reason for each exception). The start, sign-in and cleanup come from `.delivery-skills/verify.md`.
Nothing is committed. The human reads `git diff` for the map and the layer.

In the commands, `UI` is `${CLAUDE_PLUGIN_ROOT}/skills/ui-audit` and `MAP` is
`.delivery-skills/ui-map.json`. `OUT` is the directory of one audit,
`.delivery-skills/ui-audit/<name>`: the screenshots, the measurements, the
findings and the report. Get it with `bash $UI/scripts/out.sh`:

- With no name, it gives the newest audit, or a new one named by the date.
  Use it to continue an audit.
- `bash $UI/scripts/out.sh <name>` starts another audit.
- It adds `.delivery-skills/ui-audit/` to `.gitignore` when git does not ignore
  it: the screenshots can show the data of real users. Tell the human. The
  human removes the line to keep an audit in the repository.

### More than one web app

A repository can have more than one web app, such as an admin app and a
public site. Audit each one: each app has its own layer, map and audits.

- The app that the owner names first keeps the files with no name. Give
  each other app a short name of `A-Z a-z 0-9 _ -`, such as its directory:
  `site`.
- The files of the app `site` are `.delivery-skills/ui-audit.site.json`,
  `ui-audit.site.md` and `ui-map.site.json`. `MAP` is that map.
- Add `--app site` to each command of `layer.mjs`, `map.mjs check`,
  `capture.mjs`, `crawl.mjs`, `components.mjs`, `packet.mjs` and
  `findings.mjs`. The script then reads the layer of that app.
- `OUT` is `bash $UI/scripts/out.sh --app site [<name>]`, a directory in
  `.delivery-skills/ui-audit.site/`.
- The layer of an app is whole: it does not read the layer of another app.
- If the pages of an app need no sign-in, give its layer no `accounts` and
  no `signIn`. A role in its map is then only a name, such as `visitor`.
- A script of another skill reads the app with no name, unless you give it
  `--app`: `screens.mjs` of `design-system` takes `--app site`.

## Stops and files

The human can be away for hours while the audit runs.

- Stop three times only: after the layer (step 2), after the map (step 3)
  and after the first area (step 5.6). Ask nothing at another time. Make the
  safe choice, continue, and put the question in `Asked:` of the output.
- Do not offer to correct a defect. The audit changes no code.
- While the capture, the crawl, the walk or the judge runs, do not run a
  command that needs an approval. A run that waits for an approval stops
  until the human comes back.
- Do not remove files in `OUT` by hand. `--fresh` does a capture again, and
  each script removes its own temporary files and the sign-in state.
- Put your own temporary files in the scratch directory of the session, not
  in `OUT` and not in `.delivery-skills/`.
- Write no report and no summary file of your own. The scripts write each
  file of the audit. `render.mjs` prints `EXTRA:` for each entry of `OUT`
  that no script wrote: move it out, unless it is the `--shots` directory.

## Workflow

### 1. Root and refusals

1. The root is the git root of the cwd.
2. Run `bash ${CLAUDE_PLUGIN_ROOT}/skills/chunked-delivery/scripts/run.sh status`.
   Exit 0 means a run is active: stop, because this skill writes project files.
3. If `.delivery-skills/verify.md` does not exist, stop with
   `UI AUDIT: no verify recipe — run verify-recipe first`.

### 2. Project layer

1. If `.delivery-skills/ui-audit.json` does not exist, draft it and
   `.delivery-skills/ui-audit.md` from
   [`templates/ui-audit.json`](../../templates/ui-audit.json),
   [`templates/ui-audit.md`](../../templates/ui-audit.md), the code and
   `verify.md`. No settings go in the `.md` file. A layer from before has
   them in a `json` block of `ui-audit.md`: move the block to
   `ui-audit.json`. Find the brand, the base components, the brand colours
   (`palette`, a list of `#rrggbb`) and the sign-in selectors in the code.
   For each base component, write in `components` the raw elements that it
   replaces.
2. Ask the human only three things. Then stop for review.
   - The account: one role, the one that sees the most, and its two env var
     names. Add a second role only when the human asks for a role check.
   - Which instance is shared.
   - The taste, for `design`: who uses the app and on which device, and two
     or three apps or principles that the UI must follow. If the human has
     none, leave `design` empty.
3. Run `node $UI/scripts/layer.mjs check --env`. It is silent when the layer
   is correct. Exit 2 gives one line for each problem, such as an env var
   that is not set. Correct the problem before you start a browser.

Credentials are never in a file. The layer names env vars only.

If the sign-in has more screens after `submit`, such as a one-time code or
an organisation picker, write them in `signIn.steps`. The example is
[`examples/sign-in.json`](examples/sign-in.json).

- A step has one of `wait`, `fill`, `click` (each a selector) or `press` (a
  key). The steps run in sequence after `submit`. Then the script waits for
  `ready`.
- `fill` needs `value` or `command`. `value` is a text, `$USER` or
  `$PASSWORD`. `command` is a local command as a list of words: the step
  types what the command prints. `$USER` in a word becomes the user name.
  No shell reads the command.
- `"optional": true` skips a step when its selector does not show in 3 s.
- `signIn.before` is a command that runs before each sign-in, for example
  to delete an old code.
- A command runs only for an instance with `shared: false`. On a shared
  instance the sign-in fails and each state is `UNREACHED`. The scripts
  write the output of a command to no file and no log. Do not print it
  yourself.

### 3. Map

First audit:

1. Run `node $UI/scripts/surface.mjs <app-root>`. It needs ast-grep (setup
   offers it). It lists candidates. It is not a proof of
   completeness. Its header lists what it does not find. If it prints
   `stack: unknown`, build the map from the code and say so in the report.
2. Write `MAP` from the candidates and the code (format below). The map
   covers the whole app, also when the walk starts with one area. `roles`
   holds the one role of the layer. Do not
   read the templates yourself: dispatch one subagent for each area. It gets
   the candidate lines of its area and the map format, and returns the
   `screens` of that area as JSON. With no subagents, read one area at a
   time.
3. Run `node $UI/scripts/map.mjs check $MAP` until it is silent.
4. Run `node $UI/scripts/map.mjs summary $MAP` and show the output. With a
   `features/` directory beside the map, it lists the feature files of each
   area by their `Area:` line. `NO FEATURE: <area>` is an area that
   `verify-recipe` has not mapped: say so, and continue.
5. Stop. The human reads the map: wrong areas, missing screens, screens to
   skip.

Later audits use the map again:

1. Run `node $UI/scripts/surface.mjs --diff $MAP <app-root>`. `NEW` is a
   candidate that the map does not have.
2. Run `node $UI/scripts/map.mjs drift $MAP`. `DRIFT` is a component that
   changed since `asOf`. `GONE` is a component file that does not exist.
3. Correct the map for each line. Run `map.mjs check` again.

### 4. Capture

1. Run `bash ${CLAUDE_PLUGIN_ROOT}/skills/delivery-pipeline/scripts/browser.sh ensure`.
   It vets Playwright 1.66.0 and axe with dep-vet on each run. It installs them in the plugin data
   directory, never in the project. Continue only after `BROWSER: ready`.
2. Start the app as `verify.md` says. Run its doctor.
3. If the layer has `seed` and the instance has `shared: false`, run the
   seed command.
4. Run
   `node $UI/scripts/capture.mjs --map $MAP --out "$OUT" [--area A] [--role R] [--instance N] [--fresh]`.
   - The default instance is the first instance in the layer. Put the shared
     instance first.
   - A second run skips the rows that are done. It tries `UNREACHED: signed
     out` and `UNREACHED: timed out` rows again. Other `UNREACHED` rows stay.
     Use `--fresh` to redo all rows.
   - Each row holds its instance. If `OUT` has rows of another instance, the
     run stops: use `--fresh` or another `--out`.
   - A role signs in again one time. A role stops after its sign-in fails,
     or after two states stay signed out. An `ok` row resets the count.
   - Requests to `ignoreHosts` of the layer and aborted requests are not
     reported. A page error is a console `error`.
   - Each row also holds the `census` (the look of each control) and the
     `geometry`: crowded rows, text flush under a list, a note at the weight
     of the name, cut text, text under 11 px, a heading nearer to the block
     before it, and at phone width a control under 32 px. After the
     screenshot it presses Tab over 40 controls at most and forces a hover on
     one control of each kind: a control with no focus style, a control with
     the focus under a fixed element, a layout that moves under the pointer.
     `findings.mjs` makes findings from the geometry.
   - Limits: the screenshot is cut at an inner scroll container. A token in
     `sessionStorage` is not kept by `storageState`.
   - Each state has 45 s at most.
   - For a signed-in role, the sign-in page must not be a screen in the map.
5. Read the two last lines. `RUN:` gives the rows written. `CAPTURE:` gives
   `ok`, `unreached`, `skipped` and `to walk`. `to walk` is a `WALK`
   state with no walk record.
6. Only when an instance has `shared: false`, operate each control:
   `node $UI/scripts/crawl.mjs --map $MAP --out "$OUT" [--area A] [--role R] [--width W] [--minutes N]`.
   - It opens a fresh page for each control of each state, operates the
     control and writes what changed to `$OUT/crawl/<role>@<width>.jsonl`.
   - One process does one width (default: the first viewport). Run one
     process for each width at the same time, in the background.
   - It signs in again when the session ends. A second run skips the states
     that are done. `--minutes` (default 60) stops a run; run it again.
   - `DELETE` requests do not reach the server. A control that signs out, an
     external link, a file input and a control that an `exceptions` entry
     names are `skipped`.
   - `node $UI/scripts/crawl.mjs status --map $MAP --out "$OUT"` prints one
     `CRAWL:` line for each role and width. Use it to answer how the run
     goes.
   - A `nothing` row is a control that changed nothing: no text, no value,
     no URL, no dialog, no request. A `failed` row could not be operated.
     Both are candidates, not findings: do each one by hand in the walk.
   - The crawl types text and stops deletes. Its screenshots show what the
     crawl did, not the app. Never judge them.
7. Run `node $UI/scripts/components.mjs <app-root> --out "$OUT"`. It needs
   no browser. It counts the uses of each base component of the layer and
   lists each raw element that the component replaces, with file and line.
   The `COMPONENTS:` line goes in the report.
   With no `components` in the layer, it reads them from the inventory of the design system when that is fresh; on the stale line, run the scorecard of the design system first.
8. Run `node $UI/scripts/consistency.mjs --out "$OUT"`. It needs no browser.
   It reads the census that the capture wrote for each state and lists, for
   each element type, each look, its count and its screens. For each type
   with `NO STANDARD`, choose the look to keep: the base component of the
   layer when it has one, else the most used look. Write
   `$OUT/standards.json`, a list of `{"type","standard","why"}`, and run the
   script again.

### 5. Walk

An area is a value of `area` in the map. Walk one area at a time.

1. Get the states:
   `node $UI/scripts/map.mjs states $MAP --area A`.
2. For each state, read the capture lines in `$OUT/capture/capture.jsonl`
   first. Then use the harness that `verify.md` names. Do what a script
   cannot do:
   - Do each `WALK` state.
   - Open each dialog. Close it with the button, `Escape` and cancel.
   - Submit each form empty, then with invalid values.
   - Try each filter and search. Go to the next page of each table.
   - Open a record with long data and a record with empty data.
   - Change the window size. Use the keyboard in each dialog.
3. Shared instance: validate, then cancel. Never submit a valid form, never
   delete, never send a message. Do the write checks only on an instance with
   `shared: false`. With no such instance, each write check is
   `SKIPPED: shared`. Never delete the records that the walk made, in the
   app or in the database: give them a name that shows they are test data,
   and let the cleanup of `verify.md` remove the instance.
4. Judge each screenshot against [CHECKLIST.md](CHECKLIST.md).
5. Write two files for the area:
   - `$OUT/walk/<area>.json`: the findings (format below).
   - `$OUT/walk/<area>.states.json`: one row for each state that you walked:
     `{"screen","state","role","status":"walked"|"UNREACHED"|"SKIPPED","reason","evidence"}`.
     `reason` is required for `UNREACHED` and `SKIPPED`. `evidence` is
     required for `walked`: the screenshots of that state that you saved
     under `walk/<area>/`, named `<name>@<width>.png`. A `walked` row with
     no such file counts as `to walk`. Never write these rows from a script.
6. After the first area, run `findings.mjs build` (step 6.1). Show the
   output. Stop for calibration: the human corrects the checklist or the
   layer. Decide these yourself and list them, do not ask: a third-party
   widget goes to `ignoreHosts`, a mechanical false positive gets an
   `exceptions` entry, `{"match": "<text in the symptom>", "reason": "<what
   is true of this element>"}`. `layer.mjs` refuses a reason under 24
   characters, a reason such as "by design", and a reason used twice. Ask only about a finding that can be intended
   behaviour.
7. Then walk all other areas with no stops.

Walk each area in a subagent with its own browser context: give it the area,
`OUT`, the checklist and this step. It writes the two files and returns the
counts only. Do not read the screenshots of an area that a subagent walked.
With no subagents, walk the areas one after the other.

### 6. Judge

The judge reads what the audit already has. It starts no browser.

1. Run `node $UI/scripts/packet.mjs --map $MAP --out "$OUT"`. It prints one
   `JUDGE` line for each screen: `to judge`, `done` or `no screenshots`.
2. For each screen `to judge`, dispatch one subagent. Give it the output of
   `node $UI/scripts/packet.mjs --map $MAP --out "$OUT" --screen <id>`,
   [CHECKLIST.md](CHECKLIST.md) and [DESIGN.md](DESIGN.md). It looks at each
   screenshot of the packet and writes one file, the `writeTo` of the packet:
   a list of findings in the format below. It returns the count only.
   - A defect that the screenshot shows has `"basis": "judged"`. It is
     🟡 or ⚪.
   - A defect that can be 🔴 is 🟡 with `"check": true`.
   - A design finding has `"category": "design"`.
   - An empty list is a correct result.
3. Reproduce each finding with `check`: do it by hand in the app, as in the
   walk. If it is real, set `"basis": "reproduced"`, give the `repro` steps
   and the severity. If it is not, delete it. `findings.mjs` refuses a 🔴
   finding with `basis` `judged`.
4. Do not verify the other judged findings one by one. The report shows
   them in their own section, marked as not verified.

The packet reads clean screenshots only: `capture/`, or the directory under
`OUT` that `--shots` names. It refuses `crawl`.

### 7. Report

1. Run `node $UI/scripts/findings.mjs build --map $MAP --out "$OUT"`. It
   writes `$OUT/findings.json`. A state is `ok` only when each viewport is
   `ok`. `stale rows` means that the map changed after the capture. Run the
   capture for those areas again. `NOT COVERED:` lists the widths with no
   walk record and a missing crawl. `BASIS:` counts the findings that are
   measured, reproduced, judged and design.
2. Run `node $UI/scripts/render.mjs "$OUT"`. It writes two files from the
   same findings:
   - `$OUT/report.html`, for a person: the counts, one card for each
     finding with its screenshot and the element marked, the meaning of
     each label, the consistency tables, the base components and the
     coverage.
   - `$OUT/report.md`, for an agent that plans the fixes.
3. Run `node ${CLAUDE_PLUGIN_ROOT}/skills/delivery-pipeline/scripts/config.mjs get pages`.
   - `artifact`: if the capture instance is shared, or the PNGs are more than
     about 12 MiB, give the path and ask before you publish. Else publish
     `report.html` and each PNG that it links as one artifact. Keep the paths
     `capture/...` and `walk/...`: the page links them by relative path. Give
     the link.
   - `file`: give the path of `$OUT/report.html`.
   - `none`: make no page.
4. After a full pass of all areas, run `node $UI/scripts/map.mjs stamp $MAP`.
   Exit 1 means a component has uncommitted changes: do not stamp, and say
   so.
5. Do the cleanup that `verify.md` gives. `OUT` stays.

After the fixes, a later audit compares itself with this one. Start it with
`bash $UI/scripts/out.sh <name>` and give step 1
`--before <the directory of the older audit>`. `BEFORE:` counts the findings
that are fixed, still there and new, and the page shows each fixed finding
with its screenshot before and after. A finding is fixed only when the later
audit looked at its screen. The before screenshots show in the local file
only, not in an artifact.

Steps 1 to 3 work as soon as one capture row exists. Do them after the
capture and after each area of the walk and the judge, and publish the same
artifact again. The human reads the page while the audit runs.

## Continue an audit

When `OUT` has a capture, do not capture again. Each step reads what is
there:

- `components.mjs` reads the code only.
- `consistency.mjs` reads the census in `capture/capture.jsonl` and each
  `census/*.jsonl`. A row is
  `{"screen","state","role","width","census":[{"type","sig","source","n","text"}]}`.
  A capture from before the census has none: run the capture again with
  `--fresh` for that, a script run of some minutes.
- `packet.mjs` reads the screenshots. If clean screenshots of each state are
  in another directory of `OUT`, as `<role>/<screen>/<state>@<width>.png`,
  give `--shots <directory>`.
- The judge skips each screen that has its `walk/judge-<screen>.json`.
- `findings.mjs` and `render.mjs` build the report from all of it.

## The map

The example is [`examples/map.json`](examples/map.json): one screen with a page and a form.

- `id` of a screen, a state and a role: only `A-Z a-z 0-9 _ -`.
- `component` is relative to `app`. Nx libs outside `<app-root>` are not
  scanned: add them by hand.
- Each `:param` in a route needs a value in `params`, from the seed data.
  If there is none, the state is `UNREACHED: no param`.
- `kind` is one of `page tab dialog form filter table empty menu`. Each kind
  other than `page` needs `reach`. `write` is `true` or `false` for each
  state other than `page`.
- A `reach` step has one key: `click fill value press wait goto`. Another
  key fails the check. Use labels, roles and test ids. A state with a step
  other than `click`, or with `write` other than `false`, is `WALK`.
- `write: false` with a click on a selector that matches `delete`, `remove`,
  `send`, `save`, `submit`, `archive`, `approve`, `confirm`, `invite` or
  `pay` needs a `reason` text. Else the check fails.
- The summary shows the reach selectors of each state.
- `roles` on a state overrides the roles of the screen.
- `surface` holds the detail column of the `surface.mjs` lines that this
  state covers. `--diff` then counts them as covered.

## A walk finding

The example is [`examples/finding.json`](examples/finding.json): a list with one finding.

- Give each field. A missing `repro` or `evidence` becomes an empty list.
  `findings.mjs` refuses a bad `severity` or `category`, a missing `screen`,
  `state` or `role`, and a `width` that is not a number. It names the file
  and the index.
- `category` is one of `broken forms layout states consistency text a11y friction design`.
  A `design` finding also needs `principle` and `proposal`:
  see [DESIGN.md](DESIGN.md).
- `severity` is `red`, `yellow` or `white`.
- `basis` is `reproduced` (you did it in the app; the default) or `judged`
  (you saw it on a screenshot). A capture finding is `measured`. The same
  finding on two screens is `reproduced` if one of them is.
- `box` is `[x, y, width, height]` of the element, in pixels of the first
  screenshot in `evidence`. The page cuts the screenshot to that element and
  marks it. Take it from the bounding box of the element in the browser, in
  the same page state as the screenshot. Give it for each 🔴 and 🟡 finding
  of the walk. A judge has no browser: it gives no `box`.
- Save walk screenshots under `$OUT/walk/<area>/`. The page shows only
  evidence paths that start with `capture/` or `walk/`.
- Use the same `rootCause` and `symptom` for the same defect on another
  screen. `findings.mjs` merges them into one finding with occurrences. The
  merged finding keeps the highest severity.
- A walk record `UNREACHED` or `SKIPPED` replaces an `ok` capture row for
  that state.
- Mechanical findings group by axe rule, by request kind and path (numbers
  as `:n`, UUIDs as `:id`) and by console message (numbers as `:n`). Overflow
  and raw keys group by component.

## Output format

```
UI audit — <root>
Coverage: <the COVERAGE line of findings.mjs>
Not covered: <the NOT COVERED line of findings.mjs>
Controls: <each CRAWL line of crawl.mjs status>
Consistency: <for each element type of consistency.mjs: its looks and the standard>
Components: <the COMPONENTS line of components.mjs>
Findings: 🔴 <n>  🟡 <n>  ⚪ <n>  excepted <n>
Basis:    <the BASIS line of findings.mjs>
Top groups:
  <the five group lines of findings.mjs>
Unreached: <n> — <each reason and its count>
Skipped:  <n> — <each reason and its count>
Page:     <link or path>
Files:
  read    <the REPORT line of render.mjs>
  plan    <the BRIEF line of render.mjs>
  commit  .delivery-skills/ui-audit.json, ui-audit.md, ui-map.json, and the same files of each named app — the next audit reads them
  data    <OUT> — screenshots and measurements; git ignores it; keep it to continue or to compare
Asked:    <each thing the human must supply>
```

A line with nothing to list is left out.
