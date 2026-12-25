---
name: setup
description: Use when the user runs /delivery-skills:setup, when a SessionStart note says delivery-skills setup has not run, when the user asks to turn delivery-skills review skills on or off for a stack (frontend, Node backend, Java, Go, Terraform), or when the user runs /delivery-skills:setup skills or asks to use parts of another skill (a team's review or QA skill) in the delivery steps.
---

# Setup

Picks which stacks' review skills stay on for this machine. A skipped stack's
skills get a `Skill(delivery-skills:<name>)` deny rule in
`~/.claude/settings.json`, so Claude cannot load them. They still show in the
skill list. Run it again any time to change the answer.

The script is `${CLAUDE_PLUGIN_ROOT}/skills/setup/scripts/setup.mjs`.

1. Run `node setup.mjs status` and show what is on now.
2. Ask one question, several answers allowed: which stacks does the user
   work in?
   - `frontend`: React, React screen authoring, Angular, htmx
   - `node`: NestJS, Prisma, shared API contracts
   - `java`: Spring, JPA and Flyway
   - `go`: Go services
   - `infra`: Terraform

   Always on, not asked: the delivery pipeline, review routing, and the
   security, observability, test, comment-cleanup, reuse-guardrails and
   memory-dash skills.
3. Run `node setup.mjs apply <stack>...` with the stacks they picked. It
   backs up `settings.json` to `settings.json.delivery-skills.bak` first and
   only adds or removes the deny rules it wrote itself.
4. Run `ast-grep --version`. If it is missing, offer `brew install ast-grep`
   (or `npm i -g @ast-grep/cli`). Without it the review scans fall back to
   text matching and say `mode: text`.
5. Show the `on:` and `off:` lines the script printed, and say that
   `/delivery-skills:setup` changes them later. A rule change takes effect in
   the next session.

If the user declines setup when offered, run `node setup.mjs skip`: it
records that setup was offered so the offer does not come back.

## External skills: `/delivery-skills:setup skills`

A project can have its own review or test skill. Such a skill is often a full
pipeline: it reviews, fixes, tests and asks questions. Inside a delivery run,
that pipeline is a second loop beside the loop of the run. Thus a delivery step
never runs the other skill. Its seat reads only the files of that skill that
add knowledge the step lacks. This mode finds those files with the human.

Do not edit the other skill and do not copy its text into the project or into
this plugin. Its owner releases it again, and a copy or an edit is then wrong
or lost. The config holds only the file names and a hash.

The steps, and the seat that reads the files of each:

| Step | Seat | The files serve as |
| --- | --- | --- |
| `plan` | the controller, at the cut | rules that expand the `tests:` and `exercise:` lines |
| `tests` | the test author | what to assert beyond the criteria |
| `implement` | the implementer | how to write this kind of file |
| `review` | the chunk and whole-tree reviewers | the rubric, in place of `review-routing` |
| `verify` | the verifier | how to drive and check the app |

The script is `${CLAUDE_PLUGIN_ROOT}/skills/delivery-pipeline/scripts/skill-parts.mjs`.
Run it from the project root. The project must have `.delivery-skills/delivery.json`.

1. Ask one question: which skills, and which step each one serves. One skill
   can serve two steps.
2. Run `node skill-parts.mjs find <skill>` for each. It gives the directory,
   the hash, and each file with its line count. If two plugins have the skill,
   use the `plugin:skill` name that it prints.
3. Read each file of the skill in full, scripts included. Then put each file in
   one group:
   - **drop: the run has it.** Code review of its own, edits or fixes of
     code, a test or gate run, a commit, push or PR, a call to another skill,
     the start of other agents, questions to the user. The run already does
     each of these once.
   - **use: knowledge.** Rules, checklists, domain and product facts, routes,
     data set-up, test-design rules. This is the reason to use the skill.
   - **use: tool.** A script that a seat can run: it changes no project file,
     and it writes only under `$TMPDIR` or the evidence directory. Say what it
     writes and where. A script that writes elsewhere is **drop**, with that
     reason.
   - **needs an environment.** It needs an external system, an account or a
     deployed environment that a run does not have. Show it. Do not use it.

   A part is a file. `SKILL.md` that holds a pipeline is **drop**: a seat that
   reads it starts to run it. If knowledge is only in its prose, say so in the
   table, and recommend that the owner of the skill move it to a file of its
   own.
4. Show one table for each skill: file, lines, group, step, and a reason of one
   line. Wait for the human to approve or change it.
5. For each approved step, run
   `node skill-parts.mjs set <step> <skill> <file>...`. It checks that each
   file exists, writes the files and the hash into `skills` of
   `.delivery-skills/delivery.json`, and validates the file.
   `node skill-parts.mjs unset <step> [skill]` removes a step or one skill
   of it.
6. Run `node skill-parts.mjs check` and show its lines.

When `check` says `DRIFT`, the skill changed after its files were picked. Do
this mode again for that skill only: read the new version, show what changed
in the groups, and `set` again.
