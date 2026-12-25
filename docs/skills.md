# Skills

## The run

| Skill | Does |
| --- | --- |
| `chunked-delivery` | The run, in one file in run order: preflight, the loop, the model for each role, what each risk class gets, the reports. One reference file for each phase and for each thing only some runs need. |
| `review-routing` | Maps changed files to rubrics; merges findings into one list. |
| `verify-recipe` | Writes how an agent starts the app, drives it and shows what happened, and a feature map with one file per feature. The verifier reads both and does not rediscover the project each chunk. |
| `run-retro` | Looks back at one run: what you had to fix or decide late, and the check, rubric line or glossary term that prevents it next time. |
| `factory-floor` | Local page that shows a run live: stations, gate steps, agents, tokens, refusals. |

## Review rubrics

One kind of file each: a checklist, a list of things not to report, a scan
script and an inventory script.

| Stack | Skills |
| --- | --- |
| Frontend | `react-review`, `angular-review`, `htmx-review` |
| Backend | `nestjs-service-review`, `spring-service-review`, `go-service-review` |
| Data | `prisma-schema-review`, `jpa-schema-review` |
| Any stack | `api-contract-review`, `terraform-review`, `test-review`, `observability-review`, `security-review` |

`react-screen-authoring` is read before a new screen is written.

## Outside a run

| Skill | Does |
| --- | --- |
| `ui-audit` | Opens every screen, tab, dialog, form and table of the running app, checks each against a checklist, reviews the design of each screen against named principles and gives a ranked list of findings with screenshots and coverage numbers. It also lists each look of each control and each raw element that a base component should replace. It finds defects and changes no code. It needs the verify recipe. |
| `comment-cleanup` | Removes comments a reader does not need. |
| `measurement-map` | Says what the project can count today in four sources (database facts, product-analytics events, error reports, latency), what to add or change so that a change can be compared before and after, and writes which tool the project uses for each. It suggests and changes no code. |
| `measure-plan` | For one planned change: the success metric and its guardrails, where each number comes from, the baseline to take first, the events to add before the change, and how to compare. It needs the measurement map. |
| `reuse-guardrails` | Audits whether the project stops agents rewriting what already exists. |
| `memory-dash` | Dashboard and audit of Claude Code auto-memory across projects. |
| `setup` | Turns the review skills for stacks you do not use on or off for this machine. The first session after install offers it. |

## Agents

Three agents come along: `reviewer` and `verifier` (read-only) and
`oneway-implementer`. The run dispatches them.

## How a skill is laid out

A `SKILL.md` holds what every use of the skill needs. What only some uses
need is in a file next to it (`references/`, `CHECKLIST.md`) and
is read when its condition is true. `bash scripts/token-budget.sh` shows the
cost of each. `skills/delivery-pipeline/` holds the scripts of the gate and
has no skill of its own.
