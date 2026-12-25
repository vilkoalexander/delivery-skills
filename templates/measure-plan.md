# Measure plan — <the change in one line>

Written: <date>. Map: `.delivery-skills/measurement.json`.

## Intent

<what should improve, in one sentence, and for whom>

## Success

<metric> = <what is counted> / <over what>, <unit>, <window>
source: <facts | behaviour | errors | performance> — <the query or the events>

## Guard

<metric> = <exact definition>, <unit>, <window>
source: <source> — <the query or the events>

## Baseline

have:
- <what can be read today, and how>

add before the change:
- Add event `<event name>` with `<properties>` at `<path>`: <the metric it serves>

collect: <how long, and why that long>

numbers:
- <metric>: ____ (<date read>)

## Compare

<holdout | before and after> — <segments to break it down by>

## Decide

keep if <metric> <direction> by at least <the smallest change the owner calls a win>
roll back if <guard metric> <direction> by more than <limit>

## Not measurable now

- <metric> — needs a <kind> source
