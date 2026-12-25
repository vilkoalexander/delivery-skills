# Terraform Invariants

The generic one-way doors. The project layer
(`.delivery-skills/terraform-review.md`) adds this stack's topology and the gaps
that are deliberate; `scripts/inventory.sh` says what exists now.

## What the project layer must supply

Without these, half the findings are noise:

1. **Topology** — what is public, what is private, and which path reaches
   each data store (a load balancer, a CDN in front of a task, a VPN or
   bastion for admin).
2. **Public ports** — which ports may take world ingress. Feeds
   `PUBLIC_PORTS` for `scan.sh`.
3. **Deliberate gaps** — the cost and scope decisions. These are not
   findings.
4. **The house secret pattern** — where a secret is generated, where it is
   stored, how a workload reads it.
5. **Deploy identity** — which role a pipeline assumes, and any legacy user
   still attached.
6. **Disposable environments** — which ones may run without deletion
   protection.

## One-way doors

- **Data lives in state.** A generated password, a secret version, a private
  key: all plaintext in state. The state bucket is as sensitive as the
  production database.
- **A replace is a delete.** Changing an argument that forces replacement on
  a database, a bucket, a volume or a key destroys what it holds. The plan
  says `-/+`; a review of HCL has to predict it.
- **A KMS key deleted is data gone.** Everything encrypted under it becomes
  unreadable after the waiting period.
- **An address is identity.** Terraform knows a resource by its address; a
  rename without a `moved` block is a destroy and a create.
- **Ingress is the perimeter.** Where compute sits in a public subnet, the
  security group is the only thing keeping it private.
- **Trust policies are the outer door.** A role's trust policy decides who
  can become it; its permission policy only decides what it can do after.

## Where to hand off

Running Terraform, deploying, rotating credentials, reading logs: a runbook
the project keeps, not this rubric. Secrets in application code:
`security-review`. CI workflow files: out of scope here.
