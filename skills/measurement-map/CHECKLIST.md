# Measurement map — checklist

The target state: what a repository must have so that a change can be
compared before and after. Each line is a property, the comparison it makes
possible, and what to suggest when it is absent.

## Severity

- 🔴 The source exists and its numbers cannot be trusted or compared: two
  periods would differ for a reason that is not the change.
- 🟡 A property is missing and one kind of metric is out of reach.
- A source with no tool is not a finding. It goes under `Suggest`, by kind.

## behaviour

1. **One wrapper.** One file imports the SDK and every call goes through
   it. Lets an event gain a property, or the tool change, in one place.
   More than one importing file: 🟡, suggest moving the calls behind the
   wrapper that has the most callers.
2. **One list of event names.** Names come from a typed list or constants,
   not from strings at the call site. Lets `measure-plan` see what exists.
   Free strings: 🟡.
3. **One naming convention.** Two conventions in one list split one metric
   into two events. Mixed: 🟡, name the minority spelling.
4. **A stable user id** is set after sign-in and cleared on sign-out. Without
   it, repeat use and funnels count devices, not people: 🔴.
5. **A group id** in a system where an organisation, tenant or team is the
   customer. Without it, a per-customer metric is out of reach: 🟡.
6. **Development traffic stays out** of the production project: a key per
   environment, or tracking off outside production. One key everywhere: 🔴,
   every baseline includes the team's own clicks.
7. **An opt-out** that the wrapper honours, where the product must offer one.
   Absent where consent is required: 🔴. Not required: skip.
8. **No personal data in properties**: no email, name, phone or free text
   the user typed. Present: 🔴, suggest the id in its place.
9. **Each mapped feature has an end-state event.** When
   `.delivery-skills/features/` exists: a feature whose completion fires no
   event cannot have a completion rate. One 🟡 line that lists such
   features, not one line each.

## facts

1. **Creation and update times** on the records a metric would count. No
   creation time: 🔴 for that table, nothing can be split by period.
2. **A state change keeps its moment**: a timestamp per state, or a history
   table. A single `status` column that is overwritten: 🟡, "time between
   states" cannot be computed.
3. **A counted row survives a delete**: soft delete or an archive. Hard
   deletes of a counted record: 🟡, the baseline shrinks afterwards.
4. **A way to run a read-only query**: a BI tool, a replica or a read role.
   None: goes under `Suggest`, since the numbers exist and nobody can read
   them.

Judge the tables an outcome lives in, not every table. Name three to five.

## errors

1. **Release on every report.** Lets errors be split before and after a
   release. Absent: 🔴.
2. **Environment on every report.** Absent: 🔴, production counts include
   staging.
3. **A user or group id** on a report where policy allows it. Absent: 🟡,
   "how many customers hit it" cannot be answered.

## performance

1. **Latency per endpoint or screen**, not one number for the whole app.
   Absent: 🟡.
2. **Release and environment** on the numbers. Absent: 🔴.

## comparison

1. **A release marker**: a git tag, a version field or a deploy log with the
   moment of each release. `none`: 🟡, before and after has no line to
   split at.
2. **Flags.** With a flag tool a holdout is possible. Without one, every
   comparison is before and after: goes under `Suggest`.

## Do not report

- A missing source as a defect, or a vendor by name.
- An event to add when no metric needs it. Coverage for its own sake is
  `measure-plan`'s decision, per change.
- Log shape, correlation ids, redaction, tracing of one file:
  `observability-review` owns them.
- Dashboards that do not exist.
- The style of the wrapper's code.
