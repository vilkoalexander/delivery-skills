# Scripts

Anything with one right answer is a script: it gives the same answer every run
and costs no tokens. A script that cannot answer says so and fails; it never
reports "nothing found" for something it could not look at.

Paths are under `skills/`, except `hooks/`.

[![Inside the static gate: how each step decides](../diagrams/static-gate.svg)](../diagrams/static-gate.svg)

## Hooks

Run on tool calls, only during a run. Outside a run the hook does nothing, so other
plugins that commit keep working.

| Script | Decides | Runs |
| --- | --- | --- |
| `hooks/guard.sh` | During a run git is read-only on the command line: no commit, add, push, merge, stash or PR, except the controller's add, commit and unforced push after the human accepts a chunk, and no install of a package the registry does not vouch for. It reads the command text, so it stops mistakes, not a script written to get around it. Reviewer and verifier cannot write. An implementer report has its Proof block. A chunk task completes only after your decision is in the run log. | On every tool call |
| `delivery-pipeline/scripts/dep-vet.sh` | A package exists in the registry, is not days old and is not reported as malware; flags install scripts and known advisories | In the hook before an install or `npx` during a run |
| `hooks/layer-move.sh` | Nothing: moves the files of a project from `docs/review`, where they lived before, to `.delivery-skills`, rewrites the old path inside them and in `.gitignore`, and names the other files that still mention it | On session start, on each prompt and before a skill starts; by hand with the root as the argument |
| `hooks/tree-check.sh` | A reviewer or verifier seat left the working tree as it found it; a seat that wrote is refused once, then recorded | When a read-only seat starts and stops |
| `hooks/emit.sh` | Nothing: records every tool call, agent start and stop, and refusal of a run, in the background | On every tool call during a run |

## Static gate

Runs after each chunk, before any reviewer. One red step sends the chunk back.

| Script | Decides | Runs |
| --- | --- | --- |
| `delivery-pipeline/scripts/static-gate.sh check` | The commands your `.delivery-skills/delivery.json` names for typecheck, lint, format and tests pass; a step with no command is reported as skipped, and a step that could not run fails the gate | After each chunk, before any reviewer |
| `test-review/scripts/test-lock.sh` | No existing test was deleted, skipped or had an assertion rewritten | In the gate |
| `test-review/scripts/revert-check.sh` | New tests pass with the change and fail when it is reverted | In the gate, when tests and source changed |
| `delivery-pipeline/scripts/drift.sh` | Two copies of one fact still agree: schema and migrations, API and generated client, native deps and SDK. You declare the pairs. | In the gate, when a matching path changed |
| `reuse-guardrails/scripts/reuse-scan.sh` | A new helper, export or dependency duplicates one the repo has | In the gate; flags, never fails |

## Run loop

Keep the order of a run and record what happened.

| Script | Decides | Runs |
| --- | --- | --- |
| `delivery-pipeline/scripts/risk.sh` | Risk class of a change, from its paths; says when a dependency change shares the chunk with other work | At the cut and in each report |
| `chunked-delivery/scripts/mark.sh` | Whether the next step of the loop is permitted: the order of phases, the fix-round limit of the risk class, a verify before the report, your answer before the next chunk. `lifecycle.mjs` holds the rules, and the floor page, the log and the retro read the same file | At each step of the loop |
| `chunked-delivery/scripts/snapshot.sh` | Nothing: records the working tree before a chunk and writes the diff of that chunk alone, without touching the index | Before and after each chunk |
| `chunked-delivery/scripts/redo.sh` | Returns the tree to before a chunk, keeps what it discards as a patch | On `redo` |
| `chunked-delivery/scripts/test-first.sh` | A test author changed a file that is not a test; an implementer changed a test | After the test authors, and after the implementers |
| `chunked-delivery/scripts/run-log.sh` | One line per chunk; `stats` totals what each gate caught and counts the paths the runs took | At each decision |
| `run-retro/scripts/sources.sh` | What one run left behind: chunks, decisions, what you typed, refusals, gate failures, transcript paths | At the start of a retro |
| `delivery-pipeline/scripts/stamp.sh` | Which project-layer documents name code that changed since the commit on their `As of:` line; `set` writes the commit | After the recipe is proved, and at the cut; flags, never fails |

## Review rubrics

Each rubric skill has the same two.

| Script | Decides | Runs |
| --- | --- | --- |
| `<rubric>/scripts/scan.sh` | Mechanical smells in one file | Before a reviewer reads it |
| `<rubric>/scripts/inventory.sh` | What the repo already has to reuse | Before an implementer writes |

## UI audit

Scripts measure, the agent judges what they captured.

| Script | Decides | Runs |
| --- | --- | --- |
| `ui-audit/scripts/surface.mjs` | The routes, dialogs, tabs, forms, tables, filters and menus that the code has, as candidates for the UI map; `--diff` lists what the map does not have and the components that are gone. It needs ast-grep and says it is not a proof of completeness | When the UI map is written or used again |
| `ui-audit/scripts/map.mjs` | The UI map is whole: no route param without a value, no state without its steps, no unknown role; `summary` names each area with no feature file; `drift` lists the screens whose code changed since the map was stamped | After the map is written, and at the start of each audit |
| `ui-audit/scripts/out.sh` | The directory of one audit, `.delivery-skills/ui-audit/<name>`, and that git ignores it: it adds the line to `.gitignore` when it does not. | Before the capture, and to continue an audit |
| `ui-audit/scripts/capture.mjs` | For each screen, state, role and width: a screenshot, console errors, failed requests, overflow, raw i18n keys, axe serious and critical rules, broken images, a census of the look of each control and measured layout faults: crowded rows, text flush under a list, cut text, small controls at phone width. A state it cannot reach is `UNREACHED` with the reason, and a write on a shared instance is `SKIPPED`; nothing is dropped | Before the agent walks an area |
| `ui-audit/scripts/crawl.mjs` | For each control of each state, role and width: what it changed when operated, on a fresh page. A control that changed nothing is `nothing`; a shared instance is refused; `status` gives the counts of a run in progress | After the capture, on an instance that is not shared |
| `ui-audit/scripts/consistency.mjs` | For each element type, each look that the captured states show, its count and its screens; `NO STANDARD` marks a type with more than one look and no chosen one. No browser. | After the capture, and after the standards are chosen |
| `ui-audit/scripts/components.mjs` | Each raw element in the templates that a base component of the layer replaces, with file and line, and the count of uses of each base component. No browser. | After the capture |
| `ui-audit/scripts/packet.mjs` | What the judge of one screen reads: the clean screenshots that exist, what was measured, the looks few screens share, the raw controls and the dead controls. Screenshots of the crawl are refused. | Before each screen is judged |
| `ui-audit/scripts/findings.mjs` | One finding per root cause and symptom, with its occurrences; groups ranked by severity and count; the coverage numbers per role, where a walked state counts only with a screenshot on disk; `NOT COVERED` lists the widths with no walk and a missing crawl. A 🔴 finding that was only judged from a screenshot is refused; a design finding needs a named principle and a proposal. `--before` compares with an older audit: fixed, still there, new | After each area, and for the report |
| `ui-audit/scripts/render.mjs` | Nothing: writes `report.html` for a person, one card for each finding with the element marked on its screenshot, and `report.md` for an agent that plans the fixes. `EXTRA:` names each entry of the audit directory that no script wrote | After the findings are built |

## Other skills

| Script | Decides | Runs |
| --- | --- | --- |
| `measurement-map/scripts/inventory.sh` | Nothing: lists the measurement tools by source that the dependency files name, the files that import an analytics SDK, event call sites, identity and opt-out calls, the schema and its time columns, flags and release markers. `tools.json` beside it maps a dependency name to a source | When a measurement map is written or updated |
| `measurement-map/scripts/check.sh` | The measurement map is whole: each source a list or null, every entry names its app, closed fields hold a known value, no placeholder, no path that is gone | After the map is written, and before a measure plan |
| `verify-recipe/scripts/check.sh` | The verify recipe and the feature map are whole: every section filled, every feature in the index, no placeholder, no path that is gone | After the recipe is written, and at the cut |
| `comment-cleanup/scripts/verify.sh` | A cleanup changed comment lines only | After a comment cleanup |

## What the scripts do not do

The gate has no scan for credentials, suppressions or complexity: CI owns
credentials, and the project's ESLint config owns the other two
([`STATIC-SETUP.md`](../skills/delivery-pipeline/STATIC-SETUP.md) has the rules).

The hook reads commands through `hooks/command.mjs`, a tokenizer and not a
shell: pip, pipx and uvx installs are not vetted, and a seat writes only
under a temp directory or `DELIVERY_EVIDENCE_DIR`.

No script decides whether the design is right or the code will age well. That
is the reviewer's first pass and then yours, which is why chunks are small.

## Tests

Every script has tests. `bash scripts/test.sh` runs them all, as CI does, and
`bash scripts/test.sh risk` runs the ones whose path contains a word.
