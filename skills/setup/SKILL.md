---
name: setup
description: Use when the user runs /delivery-skills:setup, when a SessionStart note says delivery-skills setup has not run, or when the user asks to turn delivery-skills review skills on or off for a stack (frontend, Node backend, Java, Go, Terraform).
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
