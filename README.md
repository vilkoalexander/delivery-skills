# delivery-skills

Claude Code skills for building with subagents while you stay the one who
accepts the code. You bring the idea and make the decisions. Agents turn it
into a plan, build one small chunk at a time, and stop so you can read the
diff. Nothing is committed unless you say so.

| Who | Does |
| --- | --- |
| You | The idea, every decision, the final read of each diff |
| Agents | Edge cases as questions, the code, a first review, running the change |
| Scripts | Everything that has one right answer |

## Install

Paste this into Claude Code:

```
Install the Claude Code plugin from https://github.com/vilkoalexander/delivery-skills by following the "Install steps for Claude" in its docs/install.md.
```

Or install it yourself, inside Claude Code:

```
/plugin marketplace add vilkoalexander/delivery-skills
/plugin install delivery-skills@vilkoalexander
```

Then, in your project, say what the gate runs:
`bash skills/delivery-pipeline/scripts/static-gate.sh init`. The rest of the
setup is optional: [Set up your project](docs/project-setup.md).

## A run

1. **Answer the questions.** Every decision the plan made without you comes
   back numbered, with a recommended answer.
2. **Approve the cut.** Chunks you can read in one sitting, each with a risk
   class and the one request or tap that proves it.
3. **A chunk is built.** One agent writes the tests and sees them fail. A
   different agent writes the code and cannot edit those tests. Scripts check
   the result, then a reviewer reads it and a verifier runs it.
4. **Read the report and the diff.** Say `next`, `fix <thing>`, `redo`,
   `commit` or `stop`.
5. **After the last chunk** the whole tree is verified, reviewed, then read
   by a second model family.

Agent review is a filter inside the build loop. Your read is the acceptance.

[![How the delivery factory works](diagrams/delivery-factory.svg)](diagrams/delivery-factory.svg)

The picture is wide: click it for full size.

## Scripts decide what they can

A rule in a prompt is a request. A script gives the same answer every run
and costs no tokens. So anything with one right answer is a script, and a
model is asked only what is left.

After each chunk, before any reviewer, the static gate runs your typecheck,
lint, format and tests, and checks that no old test was weakened and that new
tests fail without the change. During a run a hook keeps git read-only until
you accept a chunk.

[![Inside the static gate: how each step decides](diagrams/static-gate.svg)](diagrams/static-gate.svg)

Every script and what it decides: [Scripts](docs/scripts.md).

## Risk class

Risk comes from what a change touches, not how hard it looks.

| Class | Touches | Implementer | Review | Verify | Fix rounds | Second model |
| --- | --- | --- | --- | --- | --- | --- |
| low | feature-local UI, tests, docs | Haiku | none | none | 0 | no |
| medium | services, shared helpers, data fetching | Haiku or Sonnet | Sonnet | Sonnet | 3 | no |
| high | schema, auth, money, shared contracts, CI, secrets, lint and test config | Opus | Opus | Sonnet | 5 | yes |

Low-risk chunks pass the scripts and go straight to you. The last fix round
goes to the next model up.

## What is in the box

- The run: `chunked-delivery`, with `review-routing` to pick the rubrics.
- Review rubrics for React, Angular, htmx, NestJS, Spring, Go, Prisma, JPA,
  API contracts, Terraform, tests, observability and security.
- `verify-recipe`: how an agent starts and drives your app.
- `ui-audit`: every screen of the running app, checked and ranked.
- `run-retro` and `factory-floor`: look back at a run, or watch one live.

All of them: [Skills](docs/skills.md).

## Docs

- [Install](docs/install.md)
- [Set up your project](docs/project-setup.md)
- [Scripts](docs/scripts.md)
- [Skills](docs/skills.md)
- [Project templates](templates/README.md)

## License

MIT
