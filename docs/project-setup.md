# Set up your project

Only the first step is required. Everything a run reads about your project
lives in `.delivery-skills/` of that project.

A project set up when these files lived in `docs/review/` is moved the first
time a session starts there: `hooks/layer-move.sh` does it and says so. Read
the result with `git status`.

## Required: say what the gate runs

`bash skills/delivery-pipeline/scripts/static-gate.sh init` drafts
`.delivery-skills/delivery.json` from your `package.json` files and your Gradle or
Maven build: the stack, one command per static step per workspace, and your
own risk, secret, dependency and shared-layer patterns. Correct it and commit
it. The gate runs what it names and refuses to run without it. Example in
[`templates/delivery.json`](../templates/delivery.json).

`bash skills/delivery-pipeline/scripts/static-gate.sh coverage` lists which
analyzers you enforce and which you lack. What lint enforces never reaches a
reviewer.

## Verify recipe

Ask for one and the `verify-recipe` skill writes `.delivery-skills/verify.md`
(launch, doctor, drive, evidence, cleanup) and `.delivery-skills/features/`, then
proves them by running one feature. Starting points in
[`templates/verify.md`](../templates/verify.md) and
[`templates/verify-feature.md`](../templates/verify-feature.md).

## Rubrics that know your codebase

One file per rubric at `.delivery-skills/<rubric>.md`. Starting points in
[`templates/`](../templates/README.md).

## Drift checks

Declare them in `.delivery-skills/drift.checks`, one line each; start from
[`templates/drift.checks`](../templates/drift.checks). `coverage` names the
pairs you have and do not check.

## Your team's skills in a run

`/delivery-skills:setup skills` reads such a skill with you, keeps the files
that add knowledge (checklists, test rules, a browser driver) and drops what
the run already does (its own review, fix loop or agents). The picks go to
`skills` in `.delivery-skills/delivery.json`, and a seat reads only those files.
When the skill changes, the cut of the next run lists it as `DRIFT`.

## UI audit

Ask for one and the `ui-audit` skill drafts `.delivery-skills/ui-audit.json`
(viewports, instances, the env var names of each account, base components,
exceptions), `.delivery-skills/ui-audit.md` (the brand and the reasons, in words)
and `.delivery-skills/ui-map.json` (every screen and the states to reach), and
stops for you to read them. Starting points in
[`templates/ui-audit.json`](../templates/ui-audit.json) and
[`templates/ui-audit.md`](../templates/ui-audit.md). Credentials stay in env
vars, Playwright installs in the plugin data directory and not in your
project, and a shared instance gets no writes.

The audit writes to `.delivery-skills/ui-audit/<name>/`, which git ignores:

| File | For |
| --- | --- |
| `report.html` | You: one card for each finding, the element marked on its screenshot |
| `report.md` | An agent that plans the fixes: the same findings as text |
| the rest | Screenshots and measurements. Keep them to continue the audit, or to compare a later audit with `--before` |

Commit `ui-audit.json`, `ui-audit.md` and `ui-map.json`: the next audit
reads them.

## Design system

Ask for an evaluation and the `design-system` skill drafts
`.delivery-skills/design-system.json`: which directory is which layer, which
imports are product code, which component replaces which raw element, and
the story states that a component must show. Starting point in
[`templates/design-system.json`](../templates/design-system.json). Read it
in `git diff` and commit it: the next run reads it. The results are in
`.delivery-skills/design-system/`.

To hold the line in each delivery chunk, add the meter as a step of a
workspace in `.delivery-skills/delivery.json`. This prints the step, with
the path of the plugin on your computer:

    node "${CLAUDE_PLUGIN_ROOT}/skills/design-system/scripts/chunks.mjs" gate

The step fails when a changed file has more raw values, raw elements, imports
against the direction or missing story states than at the base commit.
[More](design-system.md).

## Measurement

Ask what the project can measure and the `measurement-map` skill writes
`.delivery-skills/measurement.json`: for each of four sources (database
facts, product-analytics events, error reports, latency) the tool you use
and where it is wired, or `null` when you have none. It asks you once for
the tools that no dependency file names. Starting point in
[`templates/measurement.json`](../templates/measurement.json). Commit it.

Ask what the product should measure and the `measure-questions` skill asks
you which decisions are open, then writes
`.delivery-skills/measure/questions.md`: one question per decision, the
number, the result that flips the decision, and the events to add first.
Ask it again for the answers once the numbers exist.

Before a change, ask what to measure for it and the `measure-plan` skill
writes `.delivery-skills/measure/<change>.md`: the metric, the baseline query
or the events to add first, and the rule that decides keep or roll back. You
run the query and fill in the baseline numbers. `measurement-map`
and `measure-plan` run no query, and none of the three changes your code.

## How a run writes to you

A run writes in ASD-STE100 Simplified Technical English: short sentences, one
instruction each, active voice, one word for one thing. Code and tool output
stay as they are. `"writing": "free"` in `delivery.json` sets it off.

A page a run makes, such as a review map, is published as a private claude.ai
artifact and the run gives its link. `"pages": "file"` in `delivery.json`
writes it to a local file instead; `"none"` makes no page. The artifact lands
in the claude.ai account Claude Code is logged in with, so on a company
account it stays with the company. Claude Code itself may still offer to
publish finished work; to block that outright, add
`"permissions": { "deny": ["Artifact", "mcp__claude-artifacts"] }` to
`~/.claude/settings.json`.

## See what a run did

- `node skills/factory-floor/scripts/serve.ts --open` shows runs live on a
  local page. It reads event files and transcripts; nothing leaves the machine.
- `bash skills/chunked-delivery/scripts/run-log.sh stats` shows what the
  static gate, review and you each caught, per risk class. Below that it
  counts, from the event files, the chunks that got to each phase, the fix
  rounds of each chunk, and the runs and failures of each gate step. Each log
  line carries the plugin version, and the last table of the log counts by
  version: defects that you found and chunks that you rejected should fall
  after a change to a gate or a rubric.
- `bash skills/reuse-guardrails/scripts/audit.sh <repo>` lists which of the
  thirteen reuse guardrails you have.
- `bash scripts/token-budget.sh` shows what each dispatch loads.

## Environment variables

| Variable | Effect |
| --- | --- |
| `CLAUDE_CODE_ENABLE_TODO_TOOLS=1` | The chunks of a run show in the task list of Claude Code. Without it the run works the same. |
| `TYPESAFE_API_KEY` with `RISK_CONTENT=on` | `risk.sh` classifies from the diff content, not only from paths. This sends diff hunks to TypeSafe, so it is off by default. Classes are only ever raised. |

More settings in [`templates/README.md`](../templates/README.md).
