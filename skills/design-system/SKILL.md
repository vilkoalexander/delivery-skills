---
name: design-system
description: Use when asked to evaluate, score or audit the design system of a web repository, to find its tokens, base components and raw elements from the code, to say how far the pages are from one, or to design or propose a design system from the code that exists. Not for defects on a running screen (use ui-audit) and not for one component file (use that file's review rubric).
---

# Design System

Scores the design system of a web repository from its code, and proposes
the system that the code already holds. The code is the source of truth: no
design file is read. The stages `evaluate` and `design` change no file of
the app. The stage `build` changes it, through `chunked-delivery`.

A design system here is five layers with one direction of imports. A layer
imports only from the layers above it in this table:

| Layer | Examples | Knows the product |
| --- | --- | --- |
| `tokens` | colours, spacing, type | no |
| `base` | button, input, select | no |
| `patterns` | table, dialog shell, page header | no |
| `domain` | a person picker, the details of one record | yes |
| `pages` | routes and their dialogs | yes |

This version has four stages. `evaluate` gives the scorecard of
[CHECKLIST.md](CHECKLIST.md). `design` gives the proposal: the tokens, the
text styles, the layer of each component, the merges and the contracts.
`build` makes the workshop, the tokens and the components, one for each
delivery chunk. `migrate` moves the domain components and the pages to the
system, one area for each chunk, and proves that no other screen changed.

A request to evaluate, score or audit runs `evaluate` only. A request to
design or propose the system runs `evaluate`, then `design`. A request to
build it runs `build` when the design is approved, and `evaluate` and
`design` first when it is not. A request to migrate runs `migrate` when
each component of `build` is stable. Run the UI audit before this skill when the
project has none: the guide and the later comparison of screens use its
capture.

Everything project-specific comes from the project layer,
`.delivery-skills/design-system.json`. Nothing is committed. The human reads
`git diff`.

In the commands, `DS` is `${CLAUDE_PLUGIN_ROOT}/skills/design-system` and
`OUT` is `.delivery-skills/design-system`. Run each command in the project.

## Who does what

Scripts do the work. In `evaluate` you do two things only, and in `design`
one. A script checks each.

| Step | Who | Reads | Writes |
| --- | --- | --- | --- |
| Name the stack | `detect.mjs` | dependency files | the `STACK` line |
| Check the layer | `layer.mjs` | the layer | one line for each problem |
| List the raw values | `values.mjs` | styles, templates | `values.json` |
| List the components | `inventory.mjs` | source files | `inventory.json` |
| Score the rubric | `scorecard.mjs` | the two lists, `judged.json` | `scorecard.json`, `to-judge.json` |
| Sort the unsorted components | you | `to-judge.json`, the component file | `judged.json` |
| Judge four lines | you | `to-judge.json`, the evidence files | `judged.json` |
| Count the four gate numbers | `measure.mjs` | source files | the `METER` line |
| Draft the proposal | `proposal.mjs draft` | source files, `judged.json` | `proposal.draft.json`, `to-decide.json` |
| Answer the questions | you | `to-decide.json`, the evidence files | `decisions.json` |
| Build and check the proposal | `proposal.mjs build`, `check` | the draft, `decisions.json` | `proposal.json` |
| Show the proposal | `page.mjs` | `proposal.json` | `proposal.html` |
| Record the approval | `state.mjs` | `proposal.json` | `state.json` |
| Build and read the workshop | `workshop.mjs`, `stories.mjs` | the project, the built workshop | `workshop.json`, `stories.json`, `shots/`, `baseline/` |
| Cut the build into chunks | `chunks.mjs` | `proposal.json`, the inventory, the scorecard | `chunks.json` |
| Write the code of one chunk | an implementer of `chunked-delivery` | one entry of `chunks.json` | the change |
| Explain why, with pictures | `guide.mjs`, `story.mjs` | the files above, the capture of `ui-audit` | `guide.html`, `story.html` |

## The guide

The guide teaches the principles behind each step, on the code and the
screens of this repository. It is optional. No stage needs it.

- At the start of the first stage, ask one time: "Do you want the guide?
  Yes: I make pages that show why each step exists, with pictures of your
  app. No: I skip them." Write the answer in the report. Do not ask again
  in a later stage.
- No: skip each guide step below.
- Yes, after `scorecard.mjs`: `node $DS/scripts/guide.mjs --out $OUT`. It
  writes `guide.html`: one part for each principle, with a picture made
  from the values of this repository. Show it as you show the proposal.
- Yes, after `proposal.mjs draft` and again after `build`:
  `node $DS/scripts/story.mjs --out $OUT`. It writes `story.html`: real
  screens from the capture of `ui-audit`, with a mark on each element that
  shows a principle, and the screen after each merge. `COULD NOT RUN: no
  capture` is not an error of the stage: say that the screens need the
  capture step of `ui-audit`, and continue with `guide.html`.
- You write no text of the guide. The text is `guide/lessons.json`; the
  pictures and the marks come from the scripts.

## Workflow: evaluate

1. The root is the git root. Run
   `bash ${CLAUDE_PLUGIN_ROOT}/skills/chunked-delivery/scripts/run.sh status`.
   Exit 0 means a run is active: stop, because this skill writes a project file.
2. `node $DS/scripts/detect.mjs`. Show the line. The skill reads the
   components of Angular and React. For another framework the scorecard
   prints `stack: unknown — components not read`: the values and the raw
   elements are still counted.
3. The layer. If `.delivery-skills/design-system.json` does not exist:
   1. Run `node $DS/scripts/inventory.mjs --out $OUT` one time. With no
      layer, the signals sort the components.
   2. Read `$OUT/inventory.json`: the `file` and the `layer` of each
      component. Find the directory that each layer has in this project.
   3. The scope. If the repository holds more than one app or library
      directory, ask the human one time which of them are in scope. `roots`
      holds the answer. With one, do not ask.
   4. Write the file from
      [`templates/design-system.json`](../../templates/design-system.json)
      with the patterns that fit those directories. A layer that the
      project does not have gets an empty list. A filled file is in
      [`examples/layer.json`](examples/layer.json).
   5. Tell the human that the file is new and that `git diff` shows it. Do
      not stop.

   Then `node $DS/scripts/layer.mjs check`, until it is silent.
4. `node $DS/scripts/scorecard.mjs --out $OUT`. To compare with an older
   scorecard, add `--before <its directory>`.
5. Your step. Read `$OUT/to-judge.json` and [CHECKLIST.md](CHECKLIST.md).
   - For each component in `unsorted`: read its file and give its layer.
   - For each row in `lines`: read the `evidence` files and answer the
     `question`. The verdict is `pass` or `fail`.
   - Write `$OUT/judged.json` in the form of
     [`examples/judged.json`](examples/judged.json). Each `why` names what
     you saw in the file, in 24 characters or more.
   - With more than 20 rows, dispatch one subagent for each 20 rows. Give
     it the rows, the path of `CHECKLIST.md` and the root. It returns its
     rows as JSON and writes no file.
6. `node $DS/scripts/scorecard.mjs --out $OUT` again. Exit 2 names the row
   that the script refused: correct the row and run it again.
7. `node $DS/scripts/measure.mjs`.
8. `node $DS/scripts/chunks.mjs gate`. Exit 1 is not an error here: its
   `GATE` line goes in the report, so the human knows the step now and not
   after the approval.
9. Report in the format below. Each `MESS` line says what is wrong with the
   values of one family: copy it as it is, and do not soften it. If the
   human asked for the scorecard only, stop.

## Workflow: design

1. `node $DS/scripts/state.mjs status --out $OUT`. With `STAGE: evaluate`,
   do the workflow above first: the proposal uses the layer and
   `judged.json`.
2. `node $DS/scripts/proposal.mjs draft --out $OUT`. Show the `DRAFT` line.
   A `NEAR NOT SHOWN` or `ROLES NOT ASKED` line counts what the script did
   not ask about. Put it in the report.
3. Your step. Read `$OUT/to-decide.json`. Each question has an `id`, a
   closed list of `choices` and `evidence` files.
   - Read the evidence of the question before you answer it.
   - `merge`: `merge` only when the two values have the same purpose in the
     evidence. A merge changes pixels. When you are not sure, `keep-both`.
   - `scale`: this one is the human's choice, not yours. `designed` moves
     each value that is off the steps to the nearest step, and it changes
     pixels in each place the question counts. Answer `copy`, with the
     reason `the human has not chosen`, and put the question in the report
     with its count of places. After the human chooses `designed`, change
     the answer and its reason to their words.
   - `role`: the one role that most uses have, or `none`.
   - `duplicate`: `same` only when one component can replace the other with
     no new input.
   - `layer`: the layer of the table at the top of this file.
   - `variant-names`: `rename` with `names`, one for each value in the same
     order, or `keep`.
   - Write `$OUT/decisions.json` in the form of
     [`examples/decisions.json`](examples/decisions.json): `id`, `choice`,
     and a `reason` that names what you saw.
   - With more than 20 questions, dispatch one subagent for each 20. Give
     it the questions and the root. It returns its answers as JSON and
     writes no file.
4. `node $DS/scripts/proposal.mjs build --out $OUT`. Exit 2 names each
   answer that the script refused: correct it and run it again. A
   `DROPPED` line names an answer whose question is gone. `no answer for`
   names a question that is new, or whose members changed: read it and
   answer it.

   Later, before another stage reads the proposal,
   `node $DS/scripts/proposal.mjs check --out $OUT` fails when the
   repository changed under it.
5. `node $DS/scripts/page.mjs --out $OUT`.
6. Show the page.
   `node ${CLAUDE_PLUGIN_ROOT}/skills/delivery-pipeline/scripts/config.mjs get pages`
   prints where. `artifact`: publish `proposal.html` as a private artifact
   and give the link. `file`: give the path. `none`: put the merges and the
   counts in the answer.
7. **Stop 1.** Report in the format below and end the turn. `Asked:` holds
   the two questions of the format, word for word.
8. After the human answers:
   - Approved: `node $DS/scripts/state.mjs approve design --out $OUT`. Run
     it only when the human said so in this conversation.
   - A correction: change the layer file or `decisions.json` as the human
     said. Then do steps 2 to 7 again. `decisions.json` stays: an answer is
     used again while its question exists.

## Workflow: build

The stage changes the app. `chunked-delivery` runs it; this skill gives the
plan and the checks.

1. `node $DS/scripts/state.mjs require design --out $OUT`. On exit 1, stop:
   the stage needs the approval of Stop 1.
2. `node $DS/scripts/proposal.mjs check --out $OUT`. On exit 2, the
   repository changed under the proposal: do the stage `design` again.
3. `bash ${CLAUDE_PLUGIN_ROOT}/skills/delivery-pipeline/scripts/browser.sh ensure`,
   then `node $DS/scripts/screens.mjs baseline --out $OUT`: the screens
   before a file changes. `COULD NOT RUN: no map` means that the UI audit
   did not run: do its steps 2 to 4, then this step again. On exit 1 with
   `UNREACHED` states, show them: the human corrects the sign-in, or says
   that these states are not compared, and then you add
   `--allow-unreached`. Then
   `node $DS/scripts/workshop.mjs status --out $OUT`.
   `not supported` ends the stage: the proposal is the result. Say so.
   A React Native project gets a web workshop: `the first chunk adds one`
   and `is an on-device workshop` do not end the stage. With more than one
   workshop, give `--dir <d>` to this command and to the next one.
4. `node $DS/scripts/chunks.mjs --out $OUT`. Show the `CHUNKS` line and each
   `NOT PLANNED` line. A `NOT PLANNED` element has no component yet: the
   human names it in the layer file, or it stays raw.
5. `node $DS/scripts/chunks.mjs gate`. On exit 1 show the `GATE` line and
   stop, with the question of the format in `Asked:`. The human adds the
   step to `.delivery-skills/delivery.json` before the run. Do not add it.
6. Start `chunked-delivery` with `$OUT/chunks.json` as the plan: one chunk
   for each entry, in the order of the file. The `does` lines are the task.
   The `verify` lines are the criteria of the chunk, word for word. The
   verify stage is on for each chunk. Each chunk has `after` and, when it
   must run by itself, `alone`. Thus `chunked-delivery` can build the
   components that do not use each other in one wave.
7. After the last chunk: `node $DS/scripts/scorecard.mjs --out $OUT`,
   `node $DS/scripts/state.mjs status --out $OUT` and
   `node $DS/scripts/workshop.mjs running --out $OUT`. Report the system
   lines before and after. A `RUNNING` line that is not a pass goes in the
   report as it is: `NOT CHECKED` means that nobody opened the workshop
   that the human uses.

Rules for an implementer of a chunk:

- A page changes only by the import path of a component that moved.
- A replacement that is the same on each page is a codemod. Write it, run
  it, and delete it in the same chunk.
- The baseline changes only through `stories.mjs accept --only <the
  components of the chunk>`. Do not copy a file into `baseline/`.
- A story that is `unstable` is corrected at its cause: a clock, an
  animation, a random value. Do not shoot again until it passes.
- A count of `ok` stories is not a look at them. Read each picture that
  `stories.mjs shots --only <the components of the chunk>` lists: at rest,
  with the pointer on it, open, and the Docs page. Name each file in the
  report. A picture that looks wrong is a defect of the chunk.
- When the layer has a `workshop.url`, `workshop.mjs running` exits 0
  before the chunk is done.
- A value comes from the proposal. Do not add a token that the chunk does
  not name.

## Workflow: migrate

1. `node $DS/scripts/state.mjs require build --out $OUT`. On exit 1, show
   the components that are not stable and stop.
   Then `node $DS/scripts/screens.mjs settle --out $OUT`: the stage `build`
   applied the approved merges, so the screens are compared one time with
   each merge allowed on each screen, and become the baseline. On exit 1,
   `build` changed a screen in a way that no merge explains: show the
   lines and stop. A `MERGES:` line means that the proposal is from an
   older version: do `proposal.mjs build` again and ask for the approval
   again. Each command of `screens.mjs` takes `--instance <name>` when
   the audit layer has more than one instance.
2. `node $DS/scripts/areas.mjs --out $OUT`. Show the `AREAS` line and each
   `NO SCREEN`, `NO TOKEN` and `NO COMPONENT` line. A `NO SCREEN` file is
   checked by no screen: it is not in the map of the audit, or no code
   uses it. The human decides if it moves. A `shared` chunk changes the
   screens of more than one area: say how many. `NO TOKEN` and
   `NO COMPONENT` need a decision of the stage `design`.
3. Start `chunked-delivery` with the first chunk of `$OUT/areas.json` only.
   The `does` lines are the task. The `verify` lines are the criteria,
   word for word.
4. **Stop 2.** After the first chunk, show its lines of `$OUT/screens.json`.
   If the guide is on, run `story.mjs` again and give the link. `Asked:`
   holds the question of the format, word for word. End the turn.
5. After the human approves: `node $DS/scripts/state.mjs approve migrate
   --out $OUT`. After a correction: do the stage that the correction
   belongs to, then step 2 again.
6. Run the other chunks with `chunked-delivery`, in the order of the file.
   Chunks that share a screen have `after`. `chunked-delivery` can build
   the others in one wave.
7. After the last chunk: `node $DS/scripts/scorecard.mjs --out $OUT` and
   `node $DS/scripts/state.mjs status --out $OUT`. Report the system lines
   before and after. Tell the human to run the UI audit again.

Rules for an implementer of a migration chunk:

- Change only the files of the chunk.
- Do not make a new component. A component that is missing is a finding
  for the human.
- A screen that the chunk does not name does not change.
- A walk is done in the browser. Do not judge it from the code.
- The screen baseline changes only through `screens.mjs accept --named`.

## Rules

- Do not count. Do not read a style file to find values. Do not change a
  number, a status or a layer that a script gave.
- You write three files: `$OUT/judged.json`, `$OUT/decisions.json` and the
  layer. You change no file of the app.
- Do not write `proposal.json`, a token name or a value. `proposal.mjs`
  makes each of them from your answers.
- The values are a copy of the app of today, or the designed scale that the
  script offers and the human chose. Do not propose a new colour, a new size
  or a better look of your own.
- Do not record an approval that the human did not give.
- A `not-measured` line stays `not-measured`. Do not judge it from the code.
- A file in a `NOT READ` line was not counted: a rule in it does not close,
  or it is generated. Put it in the report. Do not
  read it by hand to fill the gap.
- An exception in the layer needs a reason that is true of that one row. Do
  not add an exception to make a number smaller.
- Do not remove files in `OUT` by hand. Each run writes them again.
- Ask nothing while the scripts run. Put each question in `Asked:` of the
  output. An ask is one plain question that names what to decide. After it,
  say what each answer starts. The question names no script and no file.

## The layer file

| Key | Meaning | Default |
| --- | --- | --- |
| `roots` | The directories that hold the source | `["src"]`; the whole repository when none exists |
| `layers` | For each layer, patterns of file paths from the git root. The first layer in the order wins | no patterns: the signals sort the components |
| `product` | Patterns of an import that knows the product: the specifier or the file it names | none |
| `components` | `use` is the selector or the name of a base component; `replaces` holds the raw elements it replaces: `tag`, `[attribute]` or `tag[attribute=value]` | the five usual elements, with no component |
| `states` | The story states that a `base` component, a `patterns` component, or one named component must show | `default`, `disabled`; `default`, `empty`, `loading`, `error` |
| `variantInputs` | Input names whose values each need a story | `variant`, `size`, `appearance`, `kind`, `tone`, `color` |
| `workshop` | `null`, or an object. `build`: the command that builds the workshop. `url`: the address of the dev workshop that the human opens; `workshop.mjs running` reads it | `null` |
| `exceptions` | `{"match", "reason"}`: a row of the meter whose text `<file> <kind> <detail>` holds `match` is not counted. The kinds are `value`, `element`, `import` and `state` | none |

The meter can be a step of the static gate. `node $DS/scripts/chunks.mjs
gate` prints the step for a workspace in `.delivery-skills/delivery.json`,
with the path of the plugin on this computer: the gate runs in a plain
shell that has no `CLAUDE_PLUGIN_ROOT`. The step fails when a changed
file has more raw values, raw elements, bad imports or missing states than
at the base commit.

## Output format

```
Design system — <root>
Stack:     <the STACK line>
Inventory: <the INVENTORY line>
Stories:   <the STORIES line>
Values:    <the VALUES line>
Raw:       <the RAW line>
System:    <the SYSTEM line>
Meter:     <the METER line>
Components: <n> stable, <n> candidate
Worst:
  <the WORST lines>
Mess:
  <each MESS line>
Before:    <the BEFORE line, and each GONE line>
Gate:      <the GATE line, if the gate exits 1>
Not measured: <n> lines, as the SCORECARD line counts them — most need the workshop
To judge:  <n> lines with no verdict
Not read:  <each NOT READ line, up to three, then the count of the rest>
Files:
  commit  .delivery-skills/design-system.json — the next run reads it
  data    .delivery-skills/design-system/ — the scorecard and the inventory
Asked:    <each question, and what each answer starts>
```

A line with nothing to list is left out. Copy each script line as the script
printed it.

After `design`:

```
Design system proposal — <root>
Draft:     <the DRAFT line>
Decided:   <the DECIDED line>
Not asked: <each NEAR NOT SHOWN and ROLES NOT ASKED line>
Text styles: <the TEXT STYLES line>
Proposal:  <the PROPOSAL line>
Dropped:   <each DROPPED line>
Page:      <the link or the path>
Merges:
  <family>: <values> → <value>, <n> uses — <your reason>
Scale:
  <family>: copy of today, or designed — <n> values in <n> places would move to <the rule>
Asked:     Do you approve this proposal? Approve: I build the components, one at a time, and no page changes. Correct: tell me which merge, scale or layer is wrong, and I make the proposal again.
           For each scale above: a copy of today, or the designed steps? Copy: no pixel changes. Designed: those values move to the steps, in the places counted.
```

At the start of `build`, before the run of `chunked-delivery`:

```
Design system build — <root>
Workshop:  <the WORKSHOP line>
Chunks:    <the CHUNKS line>
Not planned: <each NOT PLANNED line>
Gate:      <each GATE line>
Asked:     <if the gate exits 1> Will you add the check above to the delivery settings? Added: I start the build. Not added: the build does not start.
```

After Stop 2 and after the last chunk of `migrate`:

```
Design system migration — <root>
Stage:     <the STAGE line>
Areas:     <the AREAS line>
Screens:   <the SCREENS line of the last compare, and each line that is not same>
System:    <the SYSTEM line>
Before:    <the BEFORE line>
Asked:     <at Stop 2> Are the screens of the first area right? Approve: I migrate the other areas, one at a time. Correct: tell me which screen is wrong, and I correct the system first.
```

After the last chunk of `build`:

```
Design system build — <root>
Stage:     <the STAGE line>
Scorecard: <the SCORECARD line>
System:    <the SYSTEM line>
Before:    <the BEFORE line>
Stories:   <the SHOOT line of the last run>
Running:   <the RUNNING line>
```

Scripts live next to this file; installed as a plugin, under
`${CLAUDE_PLUGIN_ROOT}/skills/design-system/scripts/`.
