---
name: measure-questions
description: Use when asked what a product should measure, which questions its analytics or dashboards should answer, what to add to analytics or error reporting when no change is named, to set up charts or dashboards, or what the numbers the project has say. It needs the measurement map. For one planned change use measure-plan. Not during a delivery run.
---

# Measure Questions

Turns the decisions the owner has to make into the few questions worth
measuring, says where each answer comes from, and reads the answers out as
what to do. An event or a chart exists only because a kept question needs
it. It writes one file, `.delivery-skills/measure/questions.md`. It changes
no code: an event to add is a task for a plan.

[METRICS.md](../measure-plan/METRICS.md) says how a number is defined and
the traps.

## Workflow

1. **Map.** `<root>` is the git root of the cwd.
   `bash ${CLAUDE_PLUGIN_ROOT}/skills/measurement-map/scripts/check.sh <root>`.
   `none` or problems: stop and say to run `measurement-map` first. Then
   read `.delivery-skills/measurement.json`. When
   `.delivery-skills/measure/questions.md` exists, read it: asked for the
   answers, go to step 8; asked for new questions, keep what a human wrote.
2. **Reach.** For each tool the map names, find out now whether this
   session can read it, can write to it, or cannot reach it. Report it in
   the first message with how to connect what is missing. Never find it out
   when a later step fails.
3. **Scale.** Before any question: how many customers (the `group` id of the
   map), how many active users a week, how many weeks of history each source
   holds. Read them from a reachable tool, or ask the human once.
4. **Decisions.** Ask the human once, and propose no question before the
   answer:
   - which decisions about the product are open in the next quarter: what
     to build next, what to remove, what to fix first;
   - whose behaviour the owner answers for. In a product sold to
     organisations, how customers use the product is the owner's question.
     What customers do with their own data is theirs and stays out.

   When the human has no list, offer at most five decisions drawn from the
   feature map and the last releases, and let them pick.
5. **Questions.** One per decision, seven at most. Each has:
   - the decision it serves;
   - the number, defined exactly: what is counted, over what, the unit, the
     window;
   - the flip, written before the number is read: which result means one
     action and which result means the other;
   - the source, in the order `facts`, `behaviour`, `errors`, `performance`,
     and whether it is readable today or what to add first.

   Drop a question when it serves no decision, when both results lead to
   the same action, when the owner already knows the answer, or when it
   cannot differ at this scale: a split by a dimension that has one value,
   a percentage of a dozen users. A dropped question is one line with its
   reason.
6. **Write** `.delivery-skills/measure/questions.md` from
   [`templates/measure-questions.md`](../../templates/measure-questions.md),
   report in the first format below and stop. Every `add first` line is a
   task a delivery plan can take as it is: imperative, one file, one event
   in the project's `convention`. Hand those lines to a plan; do not write
   the code here.
7. **Charts**, only on a yes, and only in a tool this session can write to.
   - First list what the tool already holds: each chart and dashboard with
     its owner and last view, and the limit of the plan.
   - A chart that answers a kept question is reused. Never a second chart
     for one number.
   - No room: stop and give the exact names to remove, once, in one
     message. A chart that someone other than the human owns is on that
     list only when the human says so.
   - Each chart gets a name and one definition line: who is counted, by
     which event or query, over which window.
   - After saving, read the chart back. The thing the question asks about
     must be visible on it; a top-N cut that hides it is a defect.
8. **Read out.** Read each number from a reachable tool, read only, or hand
   the query to the human. Report in the second format and fill the `read`
   slots of the file. An answer that flips a decision, or that contradicts
   what the owner expected, goes first. A number with no `means` line is
   not reported. A question that still waits is one line at the bottom.

## Output format

After step 6:

```
Measure questions — <root>
Scale: <n> customers · <n> users a week · <n> weeks of history
Reach: <tool> — <read | read and write | not connected: how to connect>

1. <question>
   decides: <the decision>
   number:  <exact definition> — source: <source>
   flip:    <result> → <action>; <result> → <the other action>
   today:   <readable | add first: <task>>

Dropped: <question> — <reason>
Asked:   <each thing the human answered or still must answer>

Wrote: .delivery-skills/measure/questions.md — read it: git diff
Next: "charts" · "read" · "drop 2"
```

After step 8:

```
Readout — <root>   <date>

1. <what to do, in one line>
   number: <value>, <window> — <chart name or query>
   means:  <one line, against the flip>

Waiting: <question> — <what it waits for>
```

A line with nothing to list is left out.
