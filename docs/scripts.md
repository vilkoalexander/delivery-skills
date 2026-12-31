# Scripts

Anything with one right answer is a script: it gives the same answer every run
and costs no tokens. A script that cannot answer says so and fails; it never
reports "nothing found" for something it could not look at.

Paths are under `skills/`, except `hooks/` and `scripts/token-budget.sh`.

[![Inside the static gate: how each step decides](../diagrams/static-gate.svg)](../diagrams/static-gate.svg)

## Hooks

Run on tool calls, only during a run. Outside a run the hook does nothing, so other
plugins that commit keep working.

| Script | Decides | Runs |
| --- | --- | --- |
| `hooks/guard.sh` | During a run git is read-only on the command line: no commit, add, push, merge, stash or PR, except the controller's add, commit and unforced push after the human accepts a chunk, and no install of a package the registry does not vouch for. It reads the command text, so it stops mistakes, not a script written to get around it. Reviewer and verifier cannot write. An implementer report has its Proof block. A chunk task completes only after your decision is in the run log. | On every tool call |
| `delivery-pipeline/scripts/dep-vet.sh` | A package exists in the registry, is not days old and is not reported as malware; flags install scripts and known advisories | In the hook before an install or `npx` during a run |
| `hooks/layer-move.sh` | Nothing: moves the files of a project from `docs/review`, where they lived before, to `.delivery-skills`, rewrites the old path inside them and in `.gitignore`, and names the other files that still mention it | On session start, on each prompt and before a skill starts; by hand with the root as the argument |
| `hooks/first-run.sh` | Nothing: asks the agent to offer the setup skill, until setup has run one time on this machine | On session start |
| `hooks/tree-check.sh` | A reviewer or verifier seat left the working tree as it found it; a seat that wrote is refused once, then recorded | When a read-only seat starts and stops |
| `hooks/emit.sh` | Nothing: records every tool call, agent start and stop, and refusal of a run, in the background | On every tool call during a run |

## Static gate

Runs after each chunk, before any reviewer. One red step sends the chunk back.

| Script | Decides | Runs |
| --- | --- | --- |
| `delivery-pipeline/scripts/static-gate.sh check` | The commands your `.delivery-skills/delivery.json` names for typecheck, lint, format and tests pass; a step with no command is reported as skipped, and a step that could not run fails the gate | After each chunk, before any reviewer |
| `delivery-pipeline/scripts/config.mjs` | `check`: `.delivery-skills/delivery.json` is valid and each pattern compiles. `get <key>` prints one setting. `plan <path>...` lists the steps that the changed paths call for. `init` writes a first draft and never overwrites | `check` and `plan` in the gate; `init` through `static-gate.sh init`, at preflight of a project with no config; `get` when a skill or a script needs a setting |
| `test-review/scripts/test-lock.sh` | No existing test was deleted, skipped or had an assertion rewritten | In the gate |
| `test-review/scripts/revert-check.sh` | New tests pass with the change and fail when it is reverted | In the gate, when tests and source changed |
| `delivery-pipeline/scripts/drift.sh` | Two copies of one fact still agree: schema and migrations, API and generated client, native deps and SDK. You declare the pairs. | In the gate, when a matching path changed |
| `reuse-guardrails/scripts/reuse-scan.sh` | A new helper, export or dependency duplicates one the repo has | In the gate; flags, never fails |

## Run loop

Keep the order of a run and record what happened.

| Script | Decides | Runs |
| --- | --- | --- |
| `chunked-delivery/scripts/run.sh` | `start`: no run is active on this checkout, and jq and node are on PATH. It then marks the checkout, and the hooks act only while the mark exists. `mode gated\|long` records whether the loop stops after each chunk. `status` prints the run and where each chunk is. `stop` removes the mark | At preflight, after the human approves the cut, and at handoff; `status` before a skill that must not work during a run |
| `delivery-pipeline/scripts/risk.sh` | Risk class of a change, from its paths; says when a dependency change shares the chunk with other work | At the cut and in each report |
| `delivery-pipeline/scripts/secret-scan.sh` | No line that the change adds holds a credential. It prints path, line and rule, never the matched text. Vendor key formats are examined everywhere; the generic rules skip tests, fixtures, docs and example files | In `risk.sh`, before hunks leave the machine; not a gate step |
| `delivery-pipeline/scripts/risk-content.sh` | Whether the hunks raise the risk class of a file. An outside model answers five yes or no questions for each changed file, and the script raises the class from the probabilities. It never lowers a class. Without the API key it prints `skipped` | In `risk.sh`, only with the API key set and `RISK_CONTENT=on`; off by default |
| `chunked-delivery/scripts/mark.sh` | Whether the next step of the loop is permitted: the order of phases, the fix-round limit of the risk class, a verify before the report unless you typed the words that drop it, your answer before the next chunk. `lifecycle.mjs` holds the rules, and the floor page, the log and the retro read the same file | At each step of the loop |
| `chunked-delivery/scripts/event.sh` | Nothing: appends one line to the event file of the active run; `file` prints the path of that file. Outside a run it does nothing | When `run.sh`, `mark.sh`, `run-log.sh`, the gate or `tree-check.sh` records something |
| `chunked-delivery/scripts/snapshot.sh` | Nothing: records the working tree before a chunk and writes the diff of that chunk alone, without touching the index | Before and after each chunk |
| `chunked-delivery/scripts/waves.mjs` | Which chunks of a plan can be built at the same time. A chunk starts the next wave when it shares a file with a chunk of the wave, when its `after` names one, when a task line names a file of one, or when the wave is full. A chunk with no files, with `alone`, or with a dependency file is a wave by itself. `files N` prints the files of one chunk | At the cut, when the plan names the files of each chunk |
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
| `ui-audit/scripts/layer.mjs` | `check`: the layer file `.delivery-skills/ui-audit.json` is valid; `--env` also wants each env var that an account names to be set. `json` prints the layer with defaults applied. It exits 1 when the verify recipe is missing. `signIn.steps` are the screens after `submit`, such as a one-time code, and `signIn.before` is a command that runs before each sign-in. `--app <name>` reads `ui-audit.<name>.json` and `ui-map.<name>.json`, for a project with more than one app; each script of the skill takes it | After the layer is written and before a browser starts; the other scripts of the skill read `json` |
| `ui-audit/scripts/surface.mjs` | The routes, dialogs, tabs, forms, tables, filters and menus that the code has, as candidates for the UI map; `--diff` lists what the map does not have and the components that are gone. It needs ast-grep and says it is not a proof of completeness | When the UI map is written or used again |
| `ui-audit/scripts/map.mjs` | The UI map is whole: no route param without a value, no state without its steps, no unknown role; `summary` names each area with no feature file; `drift` lists the screens whose code changed since the map was stamped | After the map is written, and at the start of each audit |
| `ui-audit/scripts/out.sh` | The directory of one audit, `.delivery-skills/ui-audit/<name>`, and that git ignores it: it adds the line to `.gitignore` when it does not. | Before the capture, and to continue an audit |
| `delivery-pipeline/scripts/browser.sh` | `ensure`: Playwright and axe pass dep-vet and are installed in the plugin data directory, never in the project. `path`: where | Before a capture, a crawl or a shot of stories |
| `ui-audit/scripts/capture.mjs` | For each screen, state, role and width: a screenshot, a copy of the screen as one file with no script (first width only), console errors, failed requests, overflow, raw i18n keys, stand-in text, axe serious and critical rules, broken images, a census of the look of each control and measured layout faults: crowded rows, text flush under a list, cut text, small controls at phone width, text under 11 px, a heading nearer to the block before it. Then the Tab key and a forced hover: no focus style, focus under a fixed element, a layout that moves under the pointer. A state it cannot reach is `UNREACHED` with the reason, and a write on a shared instance is `SKIPPED`; nothing is dropped | Before the agent walks an area |
| `ui-audit/scripts/crawl.mjs` | For each control of each state, role and width: what it changed when operated, on a fresh page. A control that changed nothing is `nothing`; a shared instance is refused; `status` gives the counts of a run in progress | After the capture, on an instance that is not shared |
| `ui-audit/scripts/consistency.mjs` | For each element type, each look that the captured states show, its count and its screens; `NO STANDARD` marks a type with more than one look and no chosen one. No browser. | After the capture, and after the standards are chosen |
| `ui-audit/scripts/components.mjs` | Each raw element in the templates that a base component of the layer replaces, with file and line, and the count of uses of each base component. No browser. | After the capture |
| `ui-audit/scripts/packet.mjs` | What the judge of one screen reads: the clean screenshots that exist, what was measured, the looks few screens share, the raw controls and the dead controls. Screenshots of the crawl are refused. | Before each screen is judged |
| `ui-audit/scripts/findings.mjs` | One finding per root cause and symptom, with its occurrences; groups ranked by severity and count; the coverage numbers per role, where a walked state counts only with a screenshot on disk; `NOT COVERED` lists the widths with no walk and a missing crawl. A 🔴 finding that was only judged from a screenshot is refused; a design finding needs a named principle and a proposal. `--before` compares with an older audit: fixed, still there, new | After each area, and for the report |
| `ui-audit/scripts/render.mjs` | Nothing: writes `report.html` for a person, one card for each finding with the element marked on its screenshot, and `report.md` for an agent that plans the fixes. `EXTRA:` names each entry of the audit directory that no script wrote | After the findings are built |

## Design system

| Script | Decides | Runs |
| --- | --- | --- |
| `design-system/scripts/layer.mjs` | The layer file `.delivery-skills/design-system.json` is whole: known keys, valid patterns, each exception with a reason | Before each other script of the skill |
| `design-system/scripts/detect.mjs` | Nothing: names the framework, styling, component library, workshop and lint from the dependency files | At the start of an evaluation |
| `design-system/scripts/values.mjs` | Which style values are raw: a literal outside the token files, or a look property in a page | In an evaluation |
| `design-system/scripts/inventory.mjs` | The layer of each component, by its path or by signals; which elements are raw; which imports go against the direction | In an evaluation |
| `design-system/scripts/scorecard.mjs` | The status of each rubric line, which components are stable, and whether each row that the agent judged is acceptable | In an evaluation, before and after the agent judges |
| `design-system/scripts/proposal.mjs` | `build`: each answer of the agent is one of the choices of its question and has a reason. `check`: each line of the proposal comes from a value or a component that the repository still has | In the stage `design`; `check` before a later stage reads the proposal |
| `design-system/scripts/page.mjs` | Nothing: writes `proposal.html` from the proposal | After each build of the proposal |
| `design-system/scripts/workshop.mjs` | `build`: Storybook builds. `running`: the dev workshop at `workshop.url` of the layer has a whole index with each built story; with no `url` it prints `NOT CHECKED` | In the stage `build`, and in an evaluation of a project that has a workshop |
| `design-system/scripts/stories.mjs` | `check`: each required state has a story. `shoot`: overflow at 320 px, axe, keyboard and focus of each story; a story that throws or moves. `compare`: no story outside the named components changed against the baseline; `--wave` names the components of the other chunks of a wave. `shots`: nothing, lists each picture of the named components for the reader | As the checks of each chunk of the stage `build` |
| `design-system/scripts/chunks.mjs` | The proposal is approved and still true of the repository. `gate`: a workspace of `delivery.json` runs the meter | At the start of the stage `build` |
| `design-system/scripts/screens.mjs` | `compare --named <screens>`: no screen outside the named ones changed against the baseline, no named screen changed in a way that no approved merge explains, and no state became unreachable; `--wave` names the screens of the other chunks of a wave. `--app <name>` reads the map and the layer of that app of `ui-audit` | As a check of each chunk of the stage `migrate` |
| `design-system/scripts/areas.mjs` | Each component of `build` is stable. `rows <chunk>`: the meter has no finding left in the files of the chunk | At the start of the stage `migrate`, and as a check of each chunk |
| `design-system/scripts/guide.mjs` | Nothing: writes `guide.html`, the principles with pictures from the values of the repository | When the owner wants the guide, after an evaluation |
| `design-system/scripts/story.mjs` | Nothing: writes `story.html`, real screens from the capture of `ui-audit` with a mark on each element that shows a principle | When the owner wants the guide, after the draft of `design` |
| `design-system/scripts/state.mjs` | `require`: the owner approved the proposal, and it did not change after that | Before a stage that needs the approval |
| `design-system/scripts/measure.mjs` | `check`: no changed file has more raw values, raw elements, bad imports or missing story states than at the base commit | By hand, or as a step of the static gate |
| `delivery-pipeline/scripts/artifacts.mjs` | Nothing: keeps the index of what each skill made, and says how many commits are newer than a result | When a skill writes a result, and when another skill wants it |

## Other skills

| Script | Decides | Runs |
| --- | --- | --- |
| `measurement-map/scripts/inventory.sh` | Nothing: lists the measurement tools by source that the dependency files name, the files that import an analytics SDK, event call sites, identity and opt-out calls, the schema and its time columns, flags and release markers. `tools.json` beside it maps a dependency name to a source | When a measurement map is written or updated |
| `measurement-map/scripts/check.sh` | The measurement map is whole: each source a list or null, every entry names its app, closed fields hold a known value, no placeholder, no path that is gone | After the map is written, and before a measure plan |
| `verify-recipe/scripts/check.sh` | The verify recipe and the feature map are whole: every section filled, every feature in the index, no placeholder, no path that is gone | After the recipe is written, and at the cut |
| `comment-cleanup/scripts/scan.sh` | Nothing: counts comment lines per file, densest first, and flags as `file:line` the comments that the rules delete on sight. A flag is not a verdict. Line 2 says whether it used ast-grep or line patterns | Before a comment cleanup, and after it for the count |
| `comment-cleanup/scripts/verify.sh` | A cleanup changed comment lines only | After a comment cleanup |
| `comment-cleanup/scripts/strip.mjs` | Nothing: prints a source file with no comments and no whitespace outside strings. A comment that a tool reads stays | In `verify.sh`, on the committed version and the working version of each file |
| `reuse-guardrails/scripts/audit.sh` | Which guardrails of the checklist a repository has: one PASS, MISS or MANUAL line per id, then the list of the misses. It reads config, not code | At the start of a guardrails audit, and at the cut of a run; by hand with the root as the argument |
| `setup/scripts/setup.mjs` | Nothing: `status` shows which stack groups are on. `apply <group>...` writes a deny rule in `~/.claude/settings.json` for each review skill of the other groups, after a backup. `skip` records that setup was offered | In the setup skill |
| `delivery-pipeline/scripts/skill-parts.mjs` | `set`: each named file of another installed skill exists. It then pins the files and the hash of that skill for one delivery step in `delivery.json`. `check`: no pinned skill changed after that. `find` lists the files of a skill; `paths <step>` prints the files that a step reads | `find`, `set` and `unset` in the setup skill, mode `skills`; `check` one time at the cut; `paths` before the seat of a step starts |
| `factory-floor/scripts/serve.ts` | Nothing: serves a local page that shows runs live, from the event files and the transcripts. It binds to loopback and only reads files | When someone wants to watch a run |
| `factory-floor/scripts/state.ts` | Nothing: prints the JSON that the page reads, for all runs or for one run id | For a question that the page does not answer |
| `memory-dash/scripts/collect.py` | Nothing: writes `inventory.json`: each memory file with its name, description, type and flags, the files that the index does not have, and the index lines with no file | At the start of a memory audit, and after each apply |
| `memory-dash/scripts/render.py` | Nothing: writes `index.html` and `score.json` from the inventory and the audit, keeps the score of the run before, and opens the page | After the agent writes the audit; in `stats` mode, after the scan |
| `memory-dash/scripts/apply.py` | The file of an action is a plain `*.md` name inside the memory directory. It prints the old and the new content; with `--yes` it makes a backup and writes. A `resolve` action exits 2, because a human must answer | On `apply`, two times per action: a dry run, then `--yes` |
| `scripts/token-budget.sh` | Nothing: estimates, at four bytes a token, what each dispatch of the plugin loads | By hand, after an edit to a skill |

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
