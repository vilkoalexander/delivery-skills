---
name: ui-audit
description: Use when asked to audit the UI, find UI bugs, review every screen with coverage numbers, or when the owner says the app works badly and has no list of what is wrong. For a quick exploratory pass use qa. Not for one file (use that file's review rubric) and not during a delivery run.
---

# UI Audit

Finds the UI defects of a running web app. The audit opens every screen,
tab, dialog, form, filter and table state. It checks each one against
[CHECKLIST.md](CHECKLIST.md) and gives a ranked list of findings with
evidence. It finds defects. It does not change code.

Scripts decide what has one answer: the candidate list, the map checks, the
capture, the dedupe and the coverage numbers. You judge the rest.

Everything project-specific comes from `docs/review/ui-audit.md`, the project
layer. The start, sign-in and cleanup come from `docs/review/verify.md`.
Nothing is committed. The human reads `git diff` for the map and the layer.

In the commands, `UI` is `${CLAUDE_PLUGIN_ROOT}/skills/ui-audit` and `MAP` is
`docs/review/ui-map.json`. `OUT` is one directory per audit under the
evidence directory of `verify.md`, never in the working tree. Use the same
`OUT` when you continue an audit.

## Workflow

### 1. Root and refusals

1. The root is the git root of the cwd.
2. Run `bash ${CLAUDE_PLUGIN_ROOT}/skills/chunked-delivery/scripts/run.sh status`.
   Exit 0 means a run is active: stop, because this skill writes project files.
3. If `docs/review/verify.md` does not exist, stop with
   `UI AUDIT: no verify recipe — run verify-recipe first`.

### 2. Project layer

1. If `docs/review/ui-audit.md` does not exist, draft it from
   [`templates/ui-audit.md`](../../templates/ui-audit.md), the code and
   `verify.md`. Find the brand, the base components, the brand colours
   (`palette`, a list of `#rrggbb`) and the sign-in selectors in the code.
2. Ask the human only two things: the accounts (a role and two env var
   names for each) and which instance is shared. Then stop for review.
3. Run `node $UI/scripts/layer.mjs check --env`. It is silent when the layer
   is correct. Exit 2 gives one line for each problem, such as an env var
   that is not set. Correct the problem before you start a browser.

Credentials are never in a file. The layer names env vars only.

### 3. Map

First audit:

1. Run `node $UI/scripts/surface.mjs <app-root>`. It needs ast-grep (setup
   offers it). It lists candidates. It is not a proof of
   completeness. Its header lists what it does not find. If it prints
   `stack: unknown`, build the map from the code and say so in the report.
2. Write `MAP` from the candidates and the code (format below).
3. Run `node $UI/scripts/map.mjs check $MAP` until it is silent.
4. Run `node $UI/scripts/map.mjs summary $MAP` and show the output.
5. Stop. The human reads the map: wrong areas, missing screens, screens to
   skip.

Later audits use the map again:

1. Run `node $UI/scripts/surface.mjs --diff $MAP <app-root>`. `NEW` is a
   candidate that the map does not have.
2. Run `node $UI/scripts/map.mjs drift $MAP`. `DRIFT` is a component that
   changed since `asOf`. `GONE` is a component file that does not exist.
3. Correct the map for each line. Run `map.mjs check` again.

### 4. Capture

1. Run `bash $UI/scripts/browser.sh ensure`. It vets Playwright 1.66.0 and
   axe with dep-vet on each run. It installs them in the plugin data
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
   - Limits: the screenshot is cut at an inner scroll container. A token in
     `sessionStorage` is not kept by `storageState`.
   - Each state has 45 s at most.
   - For a signed-in role, the sign-in page must not be a screen in the map.
5. Read the two last lines. `RUN:` gives the rows written. `CAPTURE:` gives
   `ok`, `unreached`, `skipped` and `to walk`. `to walk` is a `WALK`
   state with no walk record.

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
   `SKIPPED: shared`.
4. Judge each screenshot against [CHECKLIST.md](CHECKLIST.md).
5. Write two files for the area:
   - `$OUT/walk/<area>.json`: the findings (format below).
   - `$OUT/walk/<area>.states.json`: one row for each state that you walked:
     `{"screen","state","role","status":"walked"|"UNREACHED"|"SKIPPED","reason"}`.
     `reason` is required for `UNREACHED` and `SKIPPED`.
6. After the first area, run `findings.mjs build` (step 6.1). Show the
   output. Stop for calibration: the human corrects the checklist or the
   layer. For a mechanical false positive, add an `exceptions` entry to the
   layer.
7. Then walk all other areas with no stops.

Subagents can walk areas in parallel only when each gets its own browser
context. If not, walk the areas one after the other.

### 6. Report

1. Run `node $UI/scripts/findings.mjs build --map $MAP --out "$OUT"`. It
   writes `$OUT/findings.json`. A state is `ok` only when each viewport is
   `ok`. `stale rows` means that the map changed after the capture. Run the
   capture for those areas again.
2. Run `node $UI/scripts/render.mjs "$OUT"`. It writes `$OUT/report.html`.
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
5. Do the cleanup that `verify.md` gives. The evidence stays.

## The map

```json
{
  "asOf": null,
  "app": "apps/web",
  "screens": [{
    "id": "person", "area": "people", "route": "/people/:id", "params": {"id": "1"},
    "component": "src/app/people/person.component.ts", "roles": ["admin"],
    "states": [
      {"id": "person-page", "kind": "page", "reach": [], "write": false},
      {"id": "edit-form", "kind": "form", "reach": [{"click": "role=button[name=Edit]"}],
       "write": true, "surface": ["[formGroup]=\"form\""]}
    ]
  }]
}
```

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

```json
{"screen": "person", "state": "edit-form", "role": "admin", "width": 390,
 "category": "forms", "severity": "red",
 "symptom": "Save stays enabled with an empty name", "consequence": "The server refuses the form and the input is lost",
 "repro": ["open /people/1 as admin", "click Edit", "clear Name", "click Save"],
 "evidence": ["walk/people/edit-form-empty@390.png"],
 "source": "src/app/people/person.component.ts", "rootCause": "libs/ui/form-field required"}
```

- Give each field. A missing `repro` or `evidence` becomes an empty list.
  `findings.mjs` refuses a bad `severity` or `category`, a missing `screen`,
  `state` or `role`, and a `width` that is not a number. It names the file
  and the index.
- `category` is one of `broken forms layout states consistency text a11y friction`.
- `severity` is `red`, `yellow` or `white`.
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
Consistency: <the CONSISTENCY line of findings.mjs>
Findings: 🔴 <n>  🟡 <n>  ⚪ <n>  excepted <n>
Top groups:
  <the five group lines of findings.mjs>
Unreached: <n> — <each reason and its count>
Skipped:  <n> — <each reason and its count>
Page:     <link or path>
Asked:    <each thing the human must supply>
```

A line with nothing to list is left out.
