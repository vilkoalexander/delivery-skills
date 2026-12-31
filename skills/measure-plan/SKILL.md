---
name: measure-plan
description: Use when asked what to measure for a planned change, how to know whether a change or feature worked, to define a success metric, guardrails, a baseline or a before-and-after comparison, or which events to add before a change ships. It needs the measurement map. With no change named, use measure-questions. Not for the logs of one file (use observability-review) and not during a delivery run.
---

# Measure Plan

Turns one planned change into a way to know whether it worked: one success
metric, the guardrails, where each number comes from, the baseline to take
before the change, and how the two periods or groups are compared. It
suggests; another tool implements. It writes one file,
`.delivery-skills/measure/<change>.md`, because the plan is read again after
the release.

It never runs a query and never picks a tool: a query is handed to the
human, and a number the project cannot produce is listed as not measurable
now.

[METRICS.md](METRICS.md) says which metric fits which kind of change, how to
compare, and the traps.

## Workflow

1. **Input.** The change: a sentence, a plan file, a ticket text or a diff.
   None given: ask which change.
2. **Map.** `<root>` is the git root of the cwd.
   `bash ${CLAUDE_PLUGIN_ROOT}/skills/measurement-map/scripts/check.sh <root>`.
   `none` or problems: stop and say to run `measurement-map` first. Then
   read `.delivery-skills/measurement.json`.
3. **Intent.** What the change is meant to improve, and for whom. Take it
   from the input. When the input does not say, ask the human once: the
   code cannot answer it.
4. **Metrics.** One success metric and at most two guardrails, from
   METRICS.md. Define each exactly: what is counted, over what, the unit,
   the window. A metric that cannot be written as a count or a ratio is not
   a metric yet.
5. **Source per metric**, in this order: `facts`, `behaviour`, `errors`,
   `performance`. `facts` first because its history is already there, so the
   baseline can be read today. A metric whose source is `null` goes under
   "Not measurable now" with the kind of source that would carry it, and the
   plan goes on with the rest.
6. **Baseline.**
   - `facts`: write the query against the schema file the map names, for the
     human to run. Say which tables and time columns it relies on. When the
     entry has `"query": "none"`, nobody can run it: put the metric under
     "Not measurable now", needing a way to run a read-only query.
   - `behaviour`: read the file `events` names. List the existing events
     that serve the metric. For each missing one, write a line under "add
     before the change": the event name in the project's `convention`, its
     properties, the file and place to fire it. Never propose an event that
     exists under another name.
   - `errors` and `performance`: the number that exists and the release it
     is read at.
   - How long to collect, and why: at least one full cycle of how the
     product is used (a week for a daily tool, a month for a monthly task).
7. **Comparison.** A holdout behind a flag when the map has `flags` and the
   volume allows it; otherwise before and after around the release marker,
   broken down by segment. Low volume: counts over a longer window, no
   percentages. Ask the human once for the smallest change they call a win,
   and write the decision rule now: which result means keep, which means
   roll back.
8. **Write** `.delivery-skills/measure/<change>.md` from
   [`templates/measure-plan.md`](../../templates/measure-plan.md). `<change>`
   is the change in lower case with `-` between words. Baseline numbers stay
   as empty slots: the human fills them after running the query. Report in
   the format below and stop. Nothing is committed.

Every line under "add before the change" is a task a delivery plan can take
as it is: imperative, one file, one event. The instrumentation ships before
the change; a baseline read after the change is not a baseline.

## Output format

```
Measure plan — <the change in one line>
Success:  <metric> — source: <source>
Guard:    <metric> — source: <source>
Baseline: <n> numbers readable today · <n> events to add first · collect <how long>
Compare:  <holdout | before and after>
Decide:   keep if <...>; roll back if <...>
Not measurable now: <metric> — needs a <kind> source
Asked:    <each thing the human answered or still must answer>

Wrote: .delivery-skills/measure/<change>.md — read it: git diff
```

A line with nothing to list is left out.
