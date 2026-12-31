---
name: chunked-delivery
description: Use when asked to execute an approved plan with subagents in chunks, build a feature with the agent team, dispatch an implementer or a task reviewer for a plan, or pause for human review between units instead of running a plan end to end.
---

# Chunked Delivery

You are the controller. You build an approved plan in chunks. A chunk is small
enough for the human to read in one sitting. After each chunk you stop and give
the human the diff. You start the next chunk only when the human tells you to.
You commit nothing.

`superpowers:subagent-driven-development` (SDD) owns the basic loop: a fresh
implementer for each task, the task review, the scoped re-review, the ledger
and the final review. Obey SDD. This file changes five SDD rules and adds what
SDD leaves to the project.

- **Change 1.** The SDD rule "do not pause to check in between tasks" does not
  apply. You stop at the end of each chunk.
- **Change 2.** The SDD implementer step "Commit your work" does not apply.
- **Change 3.** The SDD implementer step "Write tests" does not apply. A
  different agent writes the tests first (step 2a). The implementer makes
  them pass and does not edit them.
- **Change 4.** The SDD finish step that removes the workspace does not
  apply. The workspace holds the only undo of the run. The human removes it.
- **Change 5.** Leave the section "Before Reporting Back: Self-Review" out of
  the SDD implementer prompt, and step 5 that points to it. The model checks
  its own work without it, and the review and verify seats check it again.
- All other SDD rules apply. This includes rulings: decide a question that
  first appears inside a chunk. Do not stop for it. Record it as
  `Ruling: <decision> — <why> — <cost if wrong>` and put it on the `Rulings:`
  line of the report. A ruling cannot reverse a decision of the human or of
  the plan: stop and ask.

If the project has its own copy of this skill, the copy of the project wins.

## Rules for the whole run

1. **Commit nothing.** No controller and no subagent runs `git commit`,
   `git add`, `git push`, `git merge` or opens a pull request. This applies to
   each task, to the end of a clean run, and to a worktree branch. A ruling
   cannot change this rule. The work stays in the working tree for the human.
   The rule ends with the run. When the human asks for a commit, a push or a
   pull request, obey the `commit` row of step 9. Do not give the human the
   commands to type.
2. **Do not read a diff snapshot.** Your sources are the implementer reports,
   the reviewer reports and `git diff --stat`. A chunk diff stays in the most
   expensive context for the remaining run.
3. **Obey a refusal.** The hook of the plugin (`hooks/guard.sh` at the plugin
   root) refuses some actions and gives the reason on stderr. Most refusals
   apply only while the run marker exists. A refusal is the rule in
   operation. Do not find a way around it. The hook refuses:
   - a git command from the controller or a subagent that is not a read:
     `commit`, `add`, `push`, `merge`, `rebase`, `stash`, `clean`, `restore`,
     `reset`, `checkout`, `apply`, and `gh pr create`. The scripts of the run
     take the snapshots, thus you need no git write;
   - a read of a `chunk-*.diff` snapshot by the controller;
   - a write from a reviewer seat or a verifier seat, in a run or not:
     redirects, `sed -i`, `tee`, `rm`, `mv`, installs, `git apply`;
   - the stop of an implementer whose dispatch named the `## Proof` block or
     the `## Reuse` block, one time, when neither the report nor a file
     that it wrote after its last instruction has the block with a line in it;
   - an install or an `npx` of a package that `dep-vet.sh` gives a `BLOCK`;
   - the completion of a chunk task before the run log has an `accepted` or
     `edited` line for that chunk.

   The hook reads shell text and cannot see everything: a script that a
   command starts can do what the command line does not show. The rules apply
   where the hook does not see. `run.sh status` says when `HEAD` moved in the
   run.
4. **Write Simplified Technical English.** See "Writing" below.
5. **Do not do these things unless the human tells you to:**
   - start the next chunk. Long-run mode and the chunks of one approved
     wave are the only exceptions;
   - make a review map;
   - change the plan. If a chunk shows that the plan is wrong, stop work
     immediately and tell the human. Do not remove the run marker. The human
     and you change the plan together. Then the loop continues.

## The run in order

| Phase | Do | Text |
| --- | --- | --- |
| 0. Intake | Only when there is no approved plan: grill, then write the plan | `references/intake.md` |
| 1. Preflight | Make the checkout and the session ready | "Preflight" below |
| 2. Plan | Ask the questions, cut the chunks, get the approval | `references/plan.md` |
| 3. Loop | Build each chunk and stop | "The loop" below |
| 4. Final | Verify and review the whole tree | `references/final.md` |
| 5. Handoff | Remove the run marker | `references/final.md` |

Read each of these files when its condition is true, not before.

| File | Read when |
| --- | --- |
| `references/writing.md` | at the start, unless the setting is `free` |
| `references/intake.md` | the human gives a problem or a feature, and there is no approved plan file |
| `references/chunk-tasks.md` | the session has the `TaskCreate` tool |
| `references/test-first.md` | the tests and the code do not agree, or `test-first.sh` names a file |
| `references/plan.md` | at the start of phase 2 |
| `references/waves.md` | at the cut, when the plan names the files of each chunk |
| `references/static-gate.md` | a gate step fails and its output is not sufficient, or a step needs an allowance |
| `references/risk-content.md` | `risk.sh` ends with `escalators: jev` |
| `references/cross-model.md` | before the first cross-model review |
| `references/long-run.md` | the human answers the cut with `long` |
| `references/review-map.md` | the human says `map` |
| `references/models.md` | the run is long, you substitute a model, or cost is a concern |
| `references/final.md` | the human approves the last chunk |

After a compaction or in a new session, run
`bash chunked-delivery/scripts/run.sh status` first. It prints where each
chunk is and which phases can come next. Continue from there; do not start a
chunk again from memory.

Script paths in this file start at `skills/` of this plugin:
`chunked-delivery/scripts/` and `delivery-pipeline/scripts/`. `$WORKSPACE` is
the directory where SDD keeps the ledger of the run. Export it one time: the
scripts `snapshot.sh` and `redo.sh` read it.

## Writing

`node delivery-pipeline/scripts/config.mjs get writing` prints the setting.
The default is `ste100`. With this setting, all text that a person reads in a
run is ASD-STE100 Simplified Technical English. This includes your questions,
the chunk list, each report, each ruling, and the findings, comments and
documents of the subagents. `references/writing.md` has the
rules. Code, commands, tool output and quoted text do not change.

If the setting is `free`, do not read the file. Remove the Simplified
Technical English line from the Global Constraints.

## Pages

`node delivery-pipeline/scripts/config.mjs get pages` prints where a page
goes: a review map, or any report you make into a page. Reports stay in chat
in every setting.

| Setting | Do |
| --- | --- |
| `artifact` (default) | Publish the page as a private artifact and give the link |
| `file` | Write the page under `$WORKSPACE` and give its path. Do not publish an artifact |
| `none` | Make no page. Do not offer `map`. Do not publish an artifact |

This setting wins over any general instruction to publish finished work. A
subagent does not publish.

## Roles and models

Give an explicit model in each dispatch. Without one, the subagent uses the
most expensive model of the session. Use the cheapest model that can do the
role.

| Role | Model | Dispatch as |
| --- | --- | --- |
| Controller | Opus 5.6. Fable 5.2 for a run of more than six chunks | the session |
| Test author, low or medium risk | Sonnet 5.6 | `model: sonnet` |
| Test author, high risk | Opus 5.6 | `model: opus` |
| Implementer, low or medium risk | Haiku 5.5. Sonnet 5.6 for a medium-risk task that touches more than two files | `model: haiku` or `model: sonnet` |
| Implementer, high risk | Opus 5.6 | `subagent_type: delivery-skills:oneway-implementer`, `model: opus` |
| Task reviewer, medium risk | Sonnet 5.6 | `subagent_type: delivery-skills:reviewer`, `model: sonnet` |
| Task reviewer, high risk | Opus 5.6 | `subagent_type: delivery-skills:reviewer`, `model: opus` |
| Scoped re-review | Haiku 5.5 | `model: haiku` |
| Verifier | Sonnet 5.6 | `subagent_type: delivery-skills:verifier`, `model: sonnet` |
| Whole-tree reviewer | Opus 5.6 | `subagent_type: delivery-skills:reviewer`, `model: opus` |

- Use the short model names. Do not give a model ID with a date.
- A `subagent_type` replaces `general-purpose` in the SDD prompt template for
  that seat. The prompt body does not change.
- A row with no `subagent_type` stays `general-purpose`.
- The three agent definitions are in `agents/` of this plugin. The
  implementer and the reviewer set effort `high`, the verifier `medium`: it
  runs commands and pastes output. The reviewer and the verifier
  have no Edit tool and no Write tool. A review that you dispatch as
  `general-purpose` on Opus 5.6 is less deep than the Sonnet seat.
- Do not change the controller model during a run. A change loses the plan and
  the chunk summaries.
- `diagrams/delivery-factory.svg` in this repository shows the roles.

## What each risk class gets

Each chunk has a risk class: low, medium or high. `references/plan.md` tells
you how to classify. The class of a chunk is the highest class of its tasks.

| Class | Chunk review | Verify | Fix rounds | Cross-model |
| --- | --- | --- | --- | --- |
| low | none | none | 0 | no |
| medium | Sonnet 5.6 | Sonnet 5.6 | 3 at most | no |
| high | Opus 5.6 | Sonnet 5.6 | 5 at most | yes |

A low-risk chunk has no review of its own. The human reads its diff, and the
whole-tree review at the end includes it.

## Preflight

1. Use the checkout of the human. Use a feature branch that is not `main`.
   Make one if necessary. Do not make or enter a git worktree unless the human
   asks for one in the message. A worktree hides the diff and needs its own
   install and `.env`.
2. Make sure that the plan file exists and that the human approved it. If
   not, stop the preflight and do phase 0.
3. Make sure that `.delivery-skills/delivery.json` exists. It names the stack and
   the command for each static step in each workspace. The gate refuses to
   run without it. If it does not exist,
   run `bash delivery-pipeline/scripts/static-gate.sh init`. Then stop. The
   human reads and corrects the draft before the run starts. Do not write or
   change its commands during a run to make a chunk pass.
4. Read the `writing` and `pages` settings.
5. Run `bash chunked-delivery/scripts/run.sh start`. This marks the checkout.
   It prints the `writing` and `pages` settings. Obey those lines.
   The hook now applies the refusals of rule 3. The marker stays after a
   crash. If `start` says that a run is active already, do not stop it
   without a word: ask the human. `run.sh start --resume` continues that run
   and prints where each chunk is and which phases can come next.
   `run.sh stop` removes the marker.
6. Record each step of the loop at the start of the step:

   ```
   bash chunked-delivery/scripts/mark.sh phase=<test|implement|gate|review|fix|verify|cross|report> chunk=N of=M
   ```

   Add `name=<chunk name> risk=<class> plan=<path>` on the first call of a
   chunk; `risk` is necessary there. Use `phase=final` alone after the last
   chunk. The phases of the whole-tree pass after it take no `chunk`. The
   hooks and scripts record all other events, and the `factory-floor` page
   shows them. Do not write the event file by hand. Do not report progress in
   a different way.

   `mark.sh` is the owner of the order of the loop. It refuses a mark that
   the loop does not permit, and its message names the phases that can come
   next. It refuses: a mark outside a run, a phase out of order, a fix round
   above the limit, a review round on a low-risk chunk, a report with no gate
   or no verify, a rebuild with no `rejected` line in the run log, and, when
   the human did not answer the last report, the start of the next chunk.
   A chunk that cannot continue gets `phase=report parked="<reason>"`.
   A reviewed chunk of medium or high risk with no verify mark also needs
   `noverify="<words>"`: see step 6.

Then do phase 2: read `references/plan.md`.

## Parts of other skills

`skills` in `.delivery-skills/delivery.json` can name files of another installed
skill for a step: `plan`, `tests`, `implement`, `review` or `verify`.
`/delivery-skills:setup skills` picked them with the human. Before you dispatch
a seat of such a step, run
`node delivery-pipeline/scripts/skill-parts.mjs paths <step>`. When it prints
paths, add them to the dispatch with this paragraph:

> Read these files first: <paths>. They are the rules of this project for
> this step, taken from another skill. Use what they say. Do not invoke that
> skill. Do not do a step in them that reviews, fixes, runs tests, starts an
> agent or asks the user: the run does those.

Give the paths, not the text. When `paths` prints nothing, the dispatch is as
below. When it refuses, the seat works without the parts: put its line on the
report of the chunk. `skill-parts.mjs check` runs one time at the cut.

## The loop

Do these steps for each approved chunk, in the order of the chunk list.

Chunks that share no file are a wave. Their test authors work at the same
time, then their implementers. Steps 3 to 9 stay one chunk at a time, in the
order of the list. `references/waves.md` has the steps. Without it, build one
chunk at a time.

### Step 1. Snapshot before

```bash
bash chunked-delivery/scripts/snapshot.sh before "$N"
```

The script records the working tree as a git tree. It includes new files and
does not change the index. This record is the undo of the chunk, and the
diff of the chunk starts from it.

### Step 2a. Tests first

A test author writes the tests before there is code. A different agent
writes the code. Skip this step only for a task whose `tests:` line in the
approved chunk list is `none`.

```bash
bash chunked-delivery/scripts/test-first.sh open "$WORKSPACE/chunk-$N-tests.lock"
# dispatch the test authors of the chunk, one for each task
bash chunked-delivery/scripts/test-first.sh lock "$WORKSPACE/chunk-$N-tests.lock"
```

`lock` fails if a test author changed a file that is not a test.

The dispatch of a test author contains the task text, each acceptance
criterion that the task completes (quoted), the `tests:` line and the
`exercise:` line of the chunk, the Global Constraints, the output of
`bash test-review/scripts/inventory.sh` below a `## Inventory` heading, the
parts of the `tests` step, and these rules:

> Write tests only. Do not write or change code that is not a test, a fixture
> or a test helper. Write one test or more for each criterion. Assert the
> behaviour that the criterion states, through the public interface that the
> task names. Do not assert how the code does it.
>
> Run the tests. Each new test must fail on its assertion or on the symbol
> that does not exist yet. A test that fails on a syntax error or on the test
> setup is not ready.
>
> If a criterion is not clear enough for an assertion, stop with status
> BLOCKED and quote the criterion. Do not guess what it means.
>
> End the report with:
> ## Tests
> - wrote: <test file> — <number> tests
> - covers: <criterion, in short> — <test name>   (one line each)
> - red: <exact command> — <the output line that shows the failure>
> - not covered: <criterion> — <why no test can hold it>   (or "nothing")

- A `covers` line with no `red` line is not a test yet. Send the report back.
- Each `not covered` item goes to the verifier in step 6.
- A `BLOCKED` report is a question for the human: the plan has a criterion
  that nobody can assert.

### Step 2b. Implement

Dispatch one implementer for each task, after the lock. Tasks that touch
different files go in one message, thus they run at the same time. Use the
model from the table. The work stays uncommitted and unstaged.

Add these two paragraphs to the body of the SDD implementer prompt, and the
parts of the `implement` step:

> If this project has a skill for authoring the kind of file this task
> creates, invoke it before writing the first line. Otherwise follow the
> patterns in the sibling files and say so in one line.
>
> If an existing test or the task text looks wrong, or the task cannot be done
> as written, stop with status BLOCKED and say what you found. Do not edit the
> test, and do not build around the task. No change is a valid result.
>
> The tests in <the files of the `wrote` lines> are the specification. They
> fail now. Make them pass. Do not edit them and do not add a test. If one of
> them looks wrong, stop with status BLOCKED: name the test, quote its
> assertion, and quote the line of the task text that it does not agree with.

Do not copy the rules of an authoring skill into the prompt. A copy is
different from its source after two edits. `react-screen-authoring` is an
example of an authoring skill.

A `BLOCKED` report is a ruling for you or a question for the human at the end
of the chunk. Do not dispatch the same prompt again.

**Each implementer prompt has an `## Inventory` section.** One time for each
chunk, run the inventory script of each rubric that the paths of the chunk go
to, with `REVIEW_FILES` set to those paths: in a monorepo it picks the app
from them. `review-routing` has the table of paths and rubrics. Paste the output
below that heading in each implementer prompt. The script sets the maximum
length. If the plan task names a helper, the task text also names it by export
and path. The Global Constraints line "the shared-layer inventory shows none"
refers to this section. You cannot hold an implementer to a search that it
did not get.

**Each implementer report ends with these two blocks.** Add them to the SDD
implementer `## Report Format`:

```
## Proof
- ran: <exact command> — <the pass/fail line from its output>
- shows: <path of the shot before the first edit> → <path of the shot after
  the last edit> — <the screen and its width>   (only when the diff touches
  a rendered file: one line for each criterion that changes a screen)
- exercised: <the output itself, pasted — a log line, a response body, a
  CLI result — of the changed path running>   (medium and high risk)
- safe because: <the one fact that makes this change safe> — <exact
  command> — <the output line that shows the fact>   (high risk)
- not verified: <one line per thing you did not run or see, or "nothing">

## Reuse
- reused: <export> from <path>        (one line each, or "nothing")
- searched: <what you looked for> — none found   (one per new helper)
- new shared: <path> — <why nothing above fit>   (or "nothing")
- new dependency: <name> — <plan task that named it>   (or "nothing")
```

Rules for the blocks:

- A test that the implementer wrote but did not run is not proof. It goes
  below `not verified`.
- A `shows` line is a pair. The implementer takes the first shot before the
  first edit, because nobody can take it later. Give the directory in the
  prompt: `$WORKSPACE/shots/chunk-N/`. A line with one shot goes below
  `not verified`.
- `exercised` holds output. A sentence such as "manually verified N cases" is
  not proof. Send the report back for the output.
- `safe because` names one fact and the run that shows it: "the migration
  only adds a nullable column", "no caller outside this module reads the
  field". A list of callers is not the fact. A fact with no command goes
  below `not verified`, and the reviewer gets it as a focus.
- A `new shared` line needs a `searched` line above it. If there is none, send
  the report back.
- If a block is missing, send the report back for the block. Do not ask for a
  second implementation.
- On a high-risk chunk, each `not verified` item becomes a focus for the
  reviewer. On a low-risk chunk, the human does a check of it first.

### Step 3. Snapshot after, then the static gate

```bash
bash chunked-delivery/scripts/snapshot.sh after "$N"       # writes chunk-$N.diff: this chunk only
bash chunked-delivery/scripts/test-first.sh check "$WORKSPACE/chunk-$N-tests.lock"
DELIVERY_BASE=$(bash chunked-delivery/scripts/snapshot.sh base "$N") \
  bash delivery-pipeline/scripts/static-gate.sh check
```

With `DELIVERY_BASE`, the gate examines the paths and the lines of this chunk
only. Skip the `test-first.sh check` line on a chunk whose tasks all have
`tests: none`.

If `test-first.sh check` names a file, a test of a test author fails, or an
implementer stops with `BLOCKED` on a test, you decide which side is wrong.
The plan is the authority. Read `references/test-first.md` and do it before a
reviewer starts. The implementer never edits a test. The test author never
edits code.

Run the gate after each after-snapshot, before a reviewer, on each risk class.
The gate runs the commands that the config names for the workspace of each
changed path. A reviewer sees only a diff that the tools accept.

| Step of `check` | Fails the gate when |
| --- | --- |
| test lock | a test that was there before the chunk is gone, skipped, or has a changed assertion. If a plan task names the test file, set `TEST_LOCK_ALLOW` and name the file on the `Rulings:` line |
| revert check | a new test passes with the change of the chunk reversed |
| drift | two copies of one fact in `.delivery-skills/drift.checks` do not agree |
| typecheck, lint, format, test | the command from the config fails |
| each step | it could not run: a config that is not valid, a pattern that does not compile, a range that git does not know |
| reuse scan (`reuse-scan.sh`) | never. It gives flags |

The gate has no scan for credentials, silenced checkers or complex
functions. The CI of the project owns credentials. The lint step owns the
other two: `delivery-pipeline/STATIC-SETUP.md` has the rules, and
`static-gate.sh coverage` names each one that the project does not have.

- **A failure is a static round.** Send the tool output to the implementer.
  Then take the after-snapshot again and run the gate again. A static round
  does not count against the fix-round limit, because no reviewer worked. Do
  two static rounds at most, on each risk class. Then park the failure and
  say so in the report.
- **A failed step is never a known failure.** Do not continue to a reviewer
  with a step that fails. If the command in the config is wrong, stop and
  tell the human. The human corrects `.delivery-skills/delivery.json`. If the
  human tells you to continue, write the failed step on the `Fixed:` line of
  each report until it passes.
- **A skipped step is not a pass and not a failure.** The gate ends with one
  line for each step: `ok`, `flags`, `FAIL`, `could not run`, or skipped with
  the reason. Continue, and put each skipped step on the `Fixed:` line of the
  chunk report. `static gate: NOT RUN` means that no step that can fail ran:
  it is a failure.
- **Reuse flags do not fail the gate.** Send them to the reviewer with the
  snapshot. On a low-risk chunk, put them on the `Reuse:` line of the report.
  A flag that the Reuse block of the implementer answers is not a finding.
**On a low-risk chunk, go to step 8 now.** There is no reviewer and no fix
round after a review. The human reads the proof, the reuse flags and the
diff.

### Step 4. Review

Dispatch one task reviewer against the snapshot `chunk-$N.diff`. The reviewer
reads the snapshot file, does not run git again, and writes nothing. When the
`review` step has parts, they are the rubric: add them in place of the line
below. Otherwise add this line to the body of the SDD task-reviewer prompt:

> If this project has a skill that maps changed paths to review rubrics, invoke
> it first. Otherwise review on general code quality and say so in one line.

- That skill (usually `review-routing`) owns the table of paths and rubrics.
  Do not copy the table into the prompt.
- The reviewer gets the Global Constraints through the `[GLOBAL_CONSTRAINTS]`
  placeholder of the SDD prompt. This is the only approved path for project
  rules to a reviewer.
- A chunk reviewer does not get the acceptance criteria of the plan.
- **One reviewer for each chunk is the default.** On a backend chunk, the
  routing adds `observability-review` as a second pass in the same seat.
- Use one reviewer for each rubric only if the diff has two or more domains
  and is too large for one reviewer. Each of these reviewers gets only the
  part for its rubric:
  `bash chunked-delivery/scripts/snapshot.sh part "$N" <rubric> <paths>`
  writes `chunk-$N-<rubric>.diff`. Each one costs a full seat. Record the reason.

### Step 5. Fix rounds

1. Send each 🔴 and 🟡 finding about code to the implementer. Send each one
   about a test to the test author. A ⚪ finding goes on the `Parked:` line
   with the reason `minor`, and gets no fix round. For the test author: `test-first.sh open` before it, `lock` after.
   After each fix, take the after-snapshot again, run `test-first.sh check`
   and run the gate again (step 3). `mark.sh` refuses a review, a verify or a
   report that follows a fix with no gate.
2. Dispatch a scoped re-review. It gets the findings list and the fix diff,
   as the SDD re-review prompt says. It gets no rubric line and no
   `review-routing`.
3. Tell the human in one line that fix rounds are in progress.
4. Stop at three rounds on a medium-risk chunk and at five rounds on a
   high-risk chunk.
5. For the last round, dispatch the fix implementer on the next model up
   from the model that wrote the task: Haiku to Sonnet, Sonnet to Opus. Opus
   stays Opus. A model that did not correct a finding in two rounds rarely
   corrects it in the third.
6. Park the findings that stay open. Say so in the report. The human reads
   the chunk next, thus a parked finding costs the human one minute.

### Step 6. Verify

Proof and review do not run the change. On a medium-risk or high-risk chunk,
dispatch `delivery-skills:verifier` with:

- the `exercise:` line of the chunk from the approved chunk list;
- each acceptance criterion of the plan that the chunk completes, quoted;
- the Proof block of the implementer. The verifier does each `ran` claim,
  each `exercised` claim and each `safe because` claim again;
- each `not covered` item of the test author;
- each finding that is open after the fix rounds, quoted from the reviewer;
- the parts of the `verify` step.

The verifier reads `.delivery-skills/verify.md` and the feature map in
`.delivery-skills/features/` when the project has them. Do not copy them into the
dispatch.

The verifier gives one line for each item:

| Line | Do |
| --- | --- |
| `pass` | Put it on the `Verified:` line |
| `FAIL` | It is a finding. Do one more fix round, if the limit of the chunk permits one. Then verify only the lines that failed. If the limit does not permit one, park the `FAIL` and write `FAIL — parked` on the `Verified:` line |
| `needs human` | Put the tap on the `Verified:` line. It is the first thing that the human does |
| `confirmed`, `not reproduced` or `not runnable`, for a finding | Put the word on the `Parked:` line of that finding |
| `recipe — STALE` | `.delivery-skills/verify.md` or the feature map is wrong. Put the line on the `Verified:` line. Do not correct the recipe during the run: the `verify-recipe` skill does it after the handoff |

A claim that the verifier cannot reproduce is a `FAIL` of the Proof block.
Say so in the report.

Only the human drops the verify of a chunk. Do not drop it to make the run
faster, and do not offer to. A question from the human, such as "what if we
skip it?", is not an instruction: ask a question that takes a yes or a no. When
the human tells you to drop it, the report mark gets
`noverify="<words that the human typed>"`, copied from the message. `mark.sh`
looks for the words in the messages of the human in this run and refuses the
mark when they are not there. Put the same words on the `Verified:` line.

### Step 7. Cross-model review

Only on a high-risk chunk. A different model family reads the same diff, after
the fix rounds and the verify end and before the report. It runs also when
findings are parked. Its output is a claim. You make
a ruling on each item. Do not send it directly to a fix dispatch. Read
`references/cross-model.md` before the first one.

### Step 8. Report

Stop and write the chunk report. The format is below.

### Step 9. Wait

Do not start the next chunk. Do not prepare it. Do not read the next tasks.

| The human says | Do |
| --- | --- |
| `next` | Start the next chunk at step 1 |
| `fix <thing>` | Dispatch a fix implementer and a scoped re-review. Write the report of the same chunk again. If a map exists, make it again before the report. If the thing is a defect in a reviewed file, count it for `human_found`. Then offer one line for `.delivery-skills/<rubric>.md` of that rubric, as a rule that a reviewer can examine. Write the line only if the human says yes |
| `map` | Read `references/review-map.md`. Make the map for this chunk where `pages` says. Answer with the path or the link. With `none`, say that pages are off. Continue to wait |
| `redo` | Get a confirmation first: the chunk has no commit, thus the discarded work is a real loss. Add the run-log line with `decision=rejected`. Then run `bash chunked-delivery/scripts/redo.sh "$N"`. It returns the tree to the record of step 1 and saves what it discards as a patch. Then start the chunk again at step 2a, with the correction as added context. Not available in long-run mode |
| `stop` | Stop. Add the run-log line with `decision=stopped` if the human did not approve the chunk. Report the chunks that are complete and the chunks that you did not start. Then run `bash chunked-delivery/scripts/run.sh stop` |
| `commit` or `push`, before the final report | It accepts the chunk. Add the run-log line with `decision=accepted`, then run `git add`, `git commit` and `git push` (never forced), each as its own command: the hook permits them once that line is in and before the next chunk starts. Then wait, or start the next chunk if the human also said `next` |
| `open a PR` or `ship` before the final report | Ask one question: end the run now, with the chunks that did not start and the `redo` records lost? On a yes, do the `stop` row, then what the human asked |
| `commit`, `push`, `open a PR`, `ship`, after the final report | It is the approval of the work and the end of the run: run `bash chunked-delivery/scripts/run.sh stop` as its own command, then do what the human asked. Do not ask again |
| words that reject the design of the chunk | It is a `redo`. Say so and get the confirmation. Add the run-log line with `decision=rejected` before you build the chunk again |
| something else | It is a question about the chunk. Answer it and continue to wait. A question is not an approval |

When the decision of the human is `next`, `redo` or `stop`, add the line to
the run log ("The run log" below).

`redo.sh` is the only way back, and only to the start of a chunk. If the
human asks you to discard work in a different way, say that there is no
other restore point, and get a confirmation first.

If a chunk becomes larger than the size limit during the work (300
closer-look lines, 8 closer-look files, 20 files in total), stop at the end
of the chunk. Say by how much and why. Offer a split.

## The chunk report

The human reads this report. The ledger is for crash recovery; do not put it
in a report. Take the counts from the line that `snapshot.sh after "$N"`
prints. Take the `Files` line from
`DELIVERY_BASE=$(bash chunked-delivery/scripts/snapshot.sh base "$N") bash delivery-pipeline/scripts/risk.sh`. Take the
`Changed` lines from the implementer reports and the reviewer reports. Do not
read the diff to write the report. If `risk.sh` prints a `mixed:` line, put it
on the `Rulings:` line: a dependency change shares the chunk with other work.

```
Chunk N/M — <name>   [risk]
<files> files changed, <added>/<removed> lines

Files:   high: <each path> · medium: <each path> · low: <count> files
         (from `risk.sh` on the after-snapshot; read high closely,
          skim medium, take low on its proof)

Changed: <three to five lines. What it now does and why — not a file list.>

Example: <high risk only, when the chunk adds a mechanism: one real request
          through the new code, one line for each step, with the real names>

Flow:    <an ASCII flow, or omit the line — see below>

Tests:   <one line per task — number of tests, the criteria they cover,
          "not covered: <items>" — or "none — <reason from the chunk list>">

Proof:   <one line per task — ran · shows · exercised · safe because,
          condensed from the implementer's block — then "not verified: <items>" or
          "not verified: nothing">

Verified: <one line per criterion and claim from the verify seat — pass with
          what it saw, FAIL fixed in round N, or "needs human: <tap>" — or
          "not run — low risk">

Fixed:   <"static: clean" or "static: <n> type/lint/test failures, fixed";
          then each gate step that was skipped; then one line per finding the
          review caught and the implementer fixed, or "not reviewed — low risk">
Parked:  <one line per finding left standing, each with its reason and the
          verifier's confirmed / not reproduced / not runnable>
Reuse:   <"clean", or one line per reuse-scan flag the Reuse block did not
          answer and per "new shared" / "new dependency" line it did —
          what was added and why the inventory had nothing>
Cross:   <one line verdict, or "not run — low risk">
Rulings: <only decisions that could have gone the other way. Omit if none.>

Read it:  git diff
Map:      <path or link>   (only when a map exists)
Next:     "next" · "fix <thing>" · "redo" · "stop"
```

A report that is longer than its diff is a failure.

Name a chunk by its number and its name only. Do not use a task label of the
plan file (`2e`, `3a`) in text for the human. If the cut changes during a
run, show the full new chunk list immediately and say what changed.

Offer a review map when the chunk has more than approximately twenty files or
more than one layer (backend, shared contracts, UI), and `pages` is not
`none`. To offer it, add `· "map"` to the `Next:` line. Do not make a map
unless the human says `map`. After a map exists, make it again after each fix
round and put its path or link on the `Map:` line.

### The Flow line

The Flow line is a diagram of the behaviour of the chunk, not of its files.

- Draw it when the `Changed` lines tell of three or more steps, or of a branch.
- Omit it for one edited place, a rename, config, tests only, tooling, or
  arrows that only repeat the file list. Most chunks are one of these. Omit
  the line; do not draw a diagram of two boxes.
- Draw it from the implementer reports. Do not open the diff.
- Use plain ASCII: an indented tree, `─>` for a step, `├─` and `└─` for a
  branch, the result on the branch. Several sources for one target go below
  it with `<─`.
- Do not use boxes or mermaid. Do not align across lines, apart from the
  indent. Do not write a file to the working tree.
- Use five to ten steps. A label is a behaviour (`validate`, `enqueue`), not
  a path. Mark what the chunk added or changed with a suffix such as `(new)`.

```
Flow:    POST /orders ─> validate ─> reserve stock (new)
         ├─ ok ────> persist ─> enqueue confirm mail
         └─ short ─> 409 + reason (new)
```

## The run log

When the human gives the decision on a chunk, add one line:

```
bash chunked-delivery/scripts/run-log.sh add plan=<path> chunk=N risk=<low|medium|high> \
  mode=<gated|long> implementer=<model> reviewer=<model|none> fix_rounds=N \
  findings=N verify=<pass|fail|none> decision=<accepted|edited|rejected|stopped> \
  static=N human_found=N
```

| Field | Value |
| --- | --- |
| `static` | the number of failures that the static gate sent back |
| `findings` | the number of findings from the review |
| `human_found` | the number of defects that a `fix` of the human named, and that the gate and the review did not find |
| `decision` | `accepted`: approved as shown. `edited`: a `fix` came first. `rejected`: `redo`. `stopped`: the human ended the run at this chunk and did not approve it |

- In long-run mode, add the line for each chunk at the final `ok`. Use
  `edited` for a chunk that got a `fix`.
- A chunk that the run did not get to has no line.
- A chunk that you build again gets a `rejected` line first. Each build that
  the human saw has one line.
- The script refuses a line outside a run and a line for a chunk that has no
  report. It adds the run and the build of the chunk to the line.
- `mark.sh` reads the decision from the run. Thus a line that is missing
  stops the next chunk in gated mode. Add the line; do not go around it.
- The script adds the version of this plugin to each line. Do not give it.
- `bash chunked-delivery/scripts/run-log.sh stats` gives the totals for each
  risk class and for each plugin version. Then it counts the paths that the runs took: the chunks that
  got to each phase, the fix rounds, and the failures of each gate step. Use them to find a gate that catches nothing and a rubric that
  needs a new rule.

## After the last chunk

The approval of the last chunk does not end the run. Each chunk review saw
only one chunk, and nothing examined the work as a whole. Read
`references/final.md` and do it.
