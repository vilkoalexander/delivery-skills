---
name: measurement-map
description: Use when asked what a project can measure today, to set up or audit measurement, analytics or event coverage, which events or numbers are missing before a change, or which tool a project uses for product analytics, database facts, error reports and latency. Run it before measure-questions and measure-plan. Not during a delivery run, and not for the logs of one file (use observability-review).
---

# Measurement Map

Finds what a repository can already count, compares it with what a
before-and-after comparison needs, and says what to add or change. It
reports and suggests; another tool implements. It writes one file,
`.delivery-skills/measurement.json`, which names the project's tool for each
source so that `measure-plan` never guesses.

Four sources, and each can be absent:

| Source | Answers | Usual carrier |
| --- | --- | --- |
| `facts` | what happened to business objects | database rows, read by SQL or a BI tool |
| `behaviour` | what users did in the UI | product-analytics events |
| `errors` | does it break | error reporting |
| `performance` | is it fast | latency numbers per endpoint or screen |

`flags` and `release` are not sources: they decide how two periods or two
groups can be compared. A source with no tool is a suggestion, named by
kind, never a defect and never a vendor.

[CHECKLIST.md](CHECKLIST.md) is the target state.

## Workflow

1. **Root.** The repository to map. Default: the git root of the cwd. Never
   while a delivery run is marked there (`run.sh status`): this skill writes
   a project file.
2. **Have one already?** `bash ${CLAUDE_PLUGIN_ROOT}/skills/measurement-map/scripts/check.sh <root>`.
   When the file exists, read it first. A rerun merges: keep every value a
   human gave, update what the inventory detects, and report each difference
   between the file and the detection as one line. Never erase an answer.
3. **`scripts/inventory.sh <root>`** — tools by source, the files that
   import a product-analytics SDK, event call sites, identity and opt-out
   calls, the schema and its time columns, flags, release markers, the
   feature map. Its numbers are counts of matching lines, not a verdict.
4. **Ask once.** A manifest does not name a log platform fed by a collector,
   a hosted BI or flag service, or how a release is marked. For every source
   and helper the inventory left empty, ask the human in one message: which
   tool, or none. "None" is a valid answer: a source or `flags` becomes
   `null`, and `release` becomes the string `"none"`.
5. **Read a fixed set**, nothing more: the wrapper, the file that lists the
   event names, the schema files, and the call sites the inventory printed.
   Say how many call sites were read out of how many. A finding that came
   from reading has `path:line`.
6. **Walk CHECKLIST.md** top to bottom, one section per source the project
   has. Skip the section of a source that is `null`.
7. **Write `.delivery-skills/measurement.json`** from
   [`templates/measurement.json`](../../templates/measurement.json); a
   filled one is in [`examples/measurement.json`](examples/measurement.json).
   One entry per app in each source. An `errors` or `performance` entry
   holds `app`, `tool` and `release` (true when every report or number
   carries the release). A path or an id field that does not exist yet is
   `null`, never an invented name. Then `check.sh <root>` until it ends
   with `ok`.
8. **Report** in the format below and stop. Nothing is committed; the human
   reads `git diff`.

## Effort

Default **medium**: 🔴 and 🟡 only. Zero findings is a valid outcome: say so
and stop. Every `suggest:` line is written as a task a plan can take as it
is: the file, the event name and properties in the project's own
convention, or the column.

## Output format

```
Measurement map — <root>
Behaviour:   <tool> — <wrapper path>, <n> call sites, <n> read
Facts:       <store> — <how a query is run>
Errors:      <tool> — release on reports <yes|no>
Performance: <tool|none>
Compare:     flags <tool|none> · release marker <value>

🔴 <path:line> — <defect>
   why: <the comparison it breaks>
   suggest: <the change, as a plan task>
🟡 <path:line> — ...

Suggest (no tool for the source):
  <source> — <what cannot be answered until there is one>

Changed since the last map: <field: was → is, or "nothing">
Wrote: .delivery-skills/measurement.json — read it: git diff
Check: <the last line of check.sh>
```

Most-severe first. A source with nothing to report gets no finding lines.

Scripts live next to this file; installed as a plugin, under
`${CLAUDE_PLUGIN_ROOT}/skills/measurement-map/scripts/`.
