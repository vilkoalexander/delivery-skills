---
name: terraform-review
description: Use when asked to review a single Terraform file or module (*.tf, a module directory) or a `terraform plan` output, check whether a Terraform change is safe to apply, or sanity-check AI-generated HCL. For a whole diff or PR, go through review-routing instead. Not for running Terraform, deploying or operating the infrastructure.
---

# Terraform Review

Structured review of ONE Terraform change: a module directory, one `.tf`
file, or a `terraform plan` output. Report and suggest — never edit the
file, never run `apply`, never run `plan` against a real account unless
asked.

Infrastructure changes are **one-way doors** in a different way from code:
the review is of what an `apply` will do, so the why of every finding names
the blast radius — who can reach what, and what the apply destroys.

[CHECKLIST.md](CHECKLIST.md) is the rubric: version baseline, tooling
coverage, severity floor, the seven categories, and what not to report.
[INVARIANTS.md](INVARIANTS.md) is the generic one-way doors. A diff review
reaches both through `review-routing` and never loads this file.

The rules are written for the AWS provider. On another cloud the categories
hold (secrets, exposure, identity, state, destroy risk, cost, structure); map
each rule to that provider's resource and say so in one line.

## Workflow

1. **Target.** A module directory, one `.tf` file, or a plan. None given —
   ask which. A module is not reviewable from `main.tf` alone: read its
   `variables.tf` and `outputs.tf` too.
2. **Project layer.** INVARIANTS.md, then `.delivery-skills/terraform-review.md`
   if the repository has one: the topology, the deliberate gaps (cost
   decisions read as missing features), the house secret pattern, the deploy
   identity, the ceilings. If it is absent, derive the same from `CLAUDE.md`
   / `AGENTS.md` and the infrastructure docs, and say so in one line. In a
   small stack, many apparent gaps are cost decisions made on purpose.
3. **`scripts/inventory.sh [terraform-dir]`** — provider pins, lock file,
   backend, modules, every ingress rule with its source, IAM wildcards,
   secret plumbing, lifecycle guards, tracked `.tfvars`. Read it before
   claiming something is exposed or missing.
4. **`scripts/scan.sh <module-dir | file.tf>`** — mechanical pre-scan.
   Flags, not a verdict.
5. **Walk CHECKLIST.md** top to bottom.
6. **Report** in the format below.

Scripts live next to this file; installed as a plugin, under
`${CLAUDE_PLUGIN_ROOT}/skills/terraform-review/scripts/`. `scan.sh` reads
`PUBLIC_PORTS` (ports that may take `0.0.0.0/0` ingress, `|`-separated,
default `80|443`); the project layer says what to set.

## Effort

Default **medium**: 🔴 and 🟡 only, and **zero findings is a valid outcome**
— say so and stop. **high** adds ⚪ nits, still ranked.

## Output format

```
### <module or file> review

🔴 <file:line> — <one-sentence defect>
   why: <what an attacker or an apply can do with this>
   ```diff
   - <before>
   + <after>
   ```

🟡 <file:line> — ...
⚪ <file:line> — ...

Verdict: <SAFE TO APPLY | FIX FIRST> — <one line>
```

Most-severe first. One finding per defect. A clean category gets one line.
