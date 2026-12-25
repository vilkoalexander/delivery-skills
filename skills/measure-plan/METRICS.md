# Metrics, comparison, traps

## Which metric fits which change

| The change | Success metric | Usual guardrail |
| --- | --- | --- |
| A new feature | adoption: people who used it once / people who could, per week | the flow it sits in still completes at the same rate |
| A changed flow | completion: finished / started | time to finish; errors in the flow |
| A removed or merged step | time to outcome: from start to the end state | completion rate; a correction or undo right after |
| A feature meant to be used again | repeat use: people who used it in two different weeks / people who used it once | support contacts about it |
| Performance work | latency of the named endpoint or screen, at p50 and p95 | error rate of the same path |
| Reliability work | error rate: failed / attempted, for the named path | latency of the same path |
| A limit, price or permission change | the outcome the limit protects | completion of the flow the limit now interrupts |

Rules for any of them:

- A ratio names both halves. "Completion" with no "started" is a count.
- The denominator is the people or attempts that could have done it, not
  everybody.
- One success metric. A second one is a guardrail or a different change.
- A guardrail is the thing most likely to get worse because of this change.
- Prefer an outcome in `facts` (a record reached a state) over a click in
  `behaviour`: it is closer to what the owner wants and its history exists.

## Comparison

- **Holdout behind a flag.** A small group keeps the old behaviour. Needs a
  flag tool, and enough volume that the small group produces more than a
  handful of outcomes in the window. It must be set up before the release.
- **Before and after.** Two equal windows around the release marker. It is
  directional evidence, not proof. Break it down by the segments that
  differ most in behaviour (role, customer size, platform) and report each.
- **Low volume.** With tens of users or outcomes, report counts over a
  longer window and name them as counts. A percentage of twelve is noise.

Write the decision rule before the change ships: the direction, and the
smallest change the owner calls a win. A rule written after the numbers
arrive fits the numbers.

## Traps

- **A total that reverses by segment.** The whole improves while every
  segment gets worse, because the mix of segments moved. Always read the
  segments.
- **A novelty spike.** The first days after a visible change are not the
  steady state. Leave them out, or collect long enough to see the level.
- **A seasonal window.** A holiday week against a working week. Compare the
  same days of the week, and say when the two windows are not alike.
- **A definition that moved.** The event fires in a new place, or the query
  counts a new state. Then the metric changed, not the product. Freeze the
  definition in the plan.
- **A baseline read after the change.** Events are not retroactive. If the
  instrumentation ships with the change, there is nothing to compare with.
- **A second change in the window.** Name every other release in both
  windows; one of them may be the cause.
