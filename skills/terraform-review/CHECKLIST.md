# Terraform Review Checklist

Seven categories. Walk them in order. Each rule is tagged **[hard]** (always
report), **[prefer]** (report unless the file gives a reason not to) or
**[context]** (report only with a concrete consequence in this file). For
infrastructure the consequence is the blast radius: who reaches what, and
what an `apply` destroys.

## Before you start

### Version baseline

```bash
grep -rhE 'required_version|source *=|version *=' --include='*.tf' . | grep -v '^ *#' | sort -u | head -20
git ls-files '*.terraform.lock.hcl'
```

Three things move the rules: the **Terraform version** (`moved` blocks need
1.1+, `import` blocks 1.5+, S3 `use_lockfile` 1.10+, ephemeral values and
write-only attributes 1.10–1.11+), the **AWS provider major** (v4 split the S3
bucket into separate resources, v5 and v6 renamed and removed arguments), and
whether `.terraform.lock.hcl` is tracked.

### Tooling coverage

Do not assume a scanner runs. Check CI and pre-commit once:

```bash
grep -rlE 'terraform (fmt|validate)|tflint|trivy|checkov|tfsec' .github .gitlab-ci.yml .pre-commit-config.yaml 2>/dev/null
```

`terraform validate` catches syntax and references, not exposure. Trivy
(which absorbed tfsec) or Checkov in CI covers most of §1–§3 mechanically;
when neither runs, every rule here is enforced by a human reading the diff,
and a finding that would be better as a permanent gate says so once. A
secret-scan on commit blocks `*.tfvars` and key files, not a literal inside a
tracked `.tf`.

## Severity floor

Always 🔴, regardless of effort:

- a plaintext secret in a `.tf` file, a variable `default`, or any tracked
  file
- `0.0.0.0/0` or `::/0` ingress on a port the project layer does not list as
  public
- a database or cache made publicly accessible, or a subnet that holds one
  gaining a route to an internet gateway
- an IAM grant of `*` actions, `iam:*`, or `AdministratorAccess`; a mutating
  action on `Resource = "*"`
- a plan that destroys or replaces a database, the state bucket, the lock
  table, or anything holding data
- an OIDC trust policy that does not pin the repository in its `sub` claim

## 1. Secrets

- **[hard] No secret literal in a `.tf` file.** Passwords, API keys,
  tokens, connection strings. Generate it (`random_password`, or the
  service's managed password), store it in a secret store (Secrets Manager,
  SSM `SecureString`), inject it at runtime.
- **[hard] No secret in a variable `default`.** A default is committed; a
  `.tfvars` value is not. A credential variable carries `sensitive = true`.
- **[hard] Secrets reach a container through the secret mechanism**
  (`secrets` + `valueFrom` in an ECS task definition, a secret reference in
  Kubernetes or Lambda), never through `environment`. An environment entry
  is readable by anyone who can describe the task definition.
- **[hard] An output carrying a credential is `sensitive = true`** —
  otherwise it prints in plan output and lands in CI logs.
- **[hard] State is a secret.** Generated passwords and secret versions sit in
  state in plaintext. Anything that copies state locally, prints it, or
  relaxes access to the state bucket is a 🔴.
- **[context] `ignore_changes = [password]`** on a database is usually
  deliberate: it keeps drift from rotating the master password under a live
  service. Removing it is a finding; adding it is not.

## 2. Network exposure

- **[hard] World-open ingress only on the public ports** the project layer
  lists (an ALB or ingress on 80/443, a VPN endpoint). SSH, a database, an
  admin port open to the world is a 🔴.
- **[hard] A database is never publicly accessible** — `publicly_accessible
  = false`, private subnets, ingress only from named security groups.
- **[prefer] Ingress inside the VPC cites a source security group, not a
  CIDR.** A security-group reference survives IP changes; a CIDR does not.
- **[hard] A variable that feeds an ingress CIDR does not default to the
  world.** A caller that forgets to pass it fails open.
- **[hard] A subnet that gains an internet gateway route** turns private into
  public. Trace any route-table change against which subnets hold data.
- **[hard] Storage stays non-public**: S3 public-access block stays on, no
  `public-read` ACL, no bucket policy with `Principal = "*"` without a
  condition.
- **[prefer] Encryption at rest stays on** (`storage_encrypted`,
  `encrypted`, bucket encryption). Turning it off on an existing resource is
  a replace on most services.
- **[context] Open egress** is a normal default; narrowing it is not a
  finding unless the project layer says egress is restricted.

## 3. Identity and access

- **[hard] `Resource = "*"` on a mutating action is a 🔴** — anything
  `Create*`, `Delete*`, `Put*`, `Update*`, `Attach*`, `Run*`, `Pass*`, or a
  service wildcard like `s3:*`. Scope it to an ARN.
- **[context] `Resource = "*"` is correct** for the account-level actions AWS
  accepts only that way: `ecr:GetAuthorizationToken`, `ec2:Describe*`,
  `sts:GetCallerIdentity`, `logs:DescribeLogGroups` and the like. Check the
  action, not the wildcard.
- **[hard] No `*:*`, no `iam:*`, no `AdministratorAccess`** on anything an
  application or a pipeline assumes.
- **[hard] `iam:PassRole` is scoped** to the role ARNs it must pass. A
  wildcard `PassRole` is a privilege escalation.
- **[hard] An OIDC trust policy pins the repository** in its `sub` condition
  (`repo:<org>/<repo>:ref:refs/heads/main` or an environment). `repo:*` or a
  missing `sub` lets any repository on the platform assume the role.
- **[prefer] Automation assumes a role through OIDC**, not a long-lived IAM
  user with an access key. When both exist, new permissions go on the role;
  widening the user path is a finding. Retiring the user is a suggestion
  made once.
- **[prefer] Execution role and task role stay separate** — the execution
  role pulls images and reads secrets; the task role is what the application
  may do. Merging them hands the application the secret-reading permission.
- **[prefer] An AWS managed policy where one fits exactly**
  (`AmazonECSTaskExecutionRolePolicy`); a hand-rolled copy drifts.

## 4. State and provider safety

- **[hard] The remote backend stays encrypted and locked** — `encrypt =
  true`, and `use_lockfile = true` or a DynamoDB lock table. Without a lock,
  two concurrent applies corrupt state.
- **[hard] Never propose `terraform state rm`, `-target`, `-replace` or manual
  state surgery as a review fix.** Those are incident tools.
- **[hard] Every provider has a version constraint** in
  `required_providers`. An unconstrained provider floats to the latest major
  on the next `init`.
- **[hard] `required_version` is not lowered** to suit an older local binary.
- **[prefer] `.terraform.lock.hcl` is tracked.** When it is ignored,
  provider builds differ between machines and CI. Raise it once, not per
  review.
- **[context] Bootstrap resources** (the state bucket and lock table) are
  often created outside the state they hold. Do not propose importing them.

## 5. Destroy risk

Read the change as a plan. A resource that must be *replaced* is a delete
plus a create.

- **[hard] Name every replace of a stateful resource.** For a database: a
  change to `identifier`, `db_name`, `username`, engine (or engine major
  version without `allow_major_version_upgrade`), subnet group,
  `storage_encrypted`, or `kms_key_id`. For a bucket: its name. Do not let it
  read as an edit.
- **[hard] Guards stay on for data**: `deletion_protection = true`,
  `skip_final_snapshot = false` with a `final_snapshot_identifier`, and
  `lifecycle { prevent_destroy = true }` where the project uses it. A change
  that flips any of them is a 🔴 unless the project layer names the
  environment as disposable.
- **[hard] Removing a `lifecycle` block** (`prevent_destroy`,
  `ignore_changes`, `create_before_destroy`) changes the blast radius; it is
  not a cleanup.
- **[prefer] A renamed resource address or module key comes with a `moved`
  block**, or the apply destroys and recreates. Same for changing `count`
  to `for_each`, or the keys of a `for_each`.
- **[prefer] `force_destroy = true` on a bucket or registry** says why in a
  comment.
- **[context] `apply_immediately = true`** restarts the database at apply
  time. Fine where the project layer says the environment takes it; an
  unscheduled outage elsewhere.

## 6. Cost and operability

- **[context] Cost decisions are not gaps.** A trimmed-down environment the
  project layer documents is a choice: report only a change that *raises*
  cost without saying so.
- **[prefer] A new always-on resource states its monthly cost** in a comment
  or the change description — NAT gateways, load balancers, database
  instances, KMS keys, interface endpoints.
- **[hard] Log groups set `retention_in_days`.** The default never expires
  and bills forever.
- **[prefer] Backups exist and the retention is deliberate** —
  `backup_retention_period`, point-in-time recovery, a final snapshot.
- **[prefer] Resources are tagged**, through provider `default_tags` where
  the project uses them; then a resource needs only its own `Name`.

## 7. Structure and consistency

- **[prefer] A module takes variables and returns outputs** — no hardcoded
  environment names, account ids or ARNs in a module body.
- **[hard] No literal account id** in an ARN where
  `data.aws_caller_identity` is available; **[prefer]** no region literal in
  a resource where `data.aws_region` or a variable is.
- **[prefer] Names follow the project's scheme.** A resource that breaks it
  drops out of every console filter and cost report.
- **[prefer] Environment branching uses the mechanism the modules already
  use** (a variable and `count`/conditionals, workspaces, or separate roots)
  — not a second one.
- **[hard] No `provisioner "local-exec"` / `"remote-exec"`** for what belongs
  in user data, an image build, or a pipeline step. Provisioners run once,
  are not tracked in state, and diverge silently.
- **[prefer] `terraform fmt` clean.** Alignment noise hides the real change.

## Do NOT report

- A cost decision the project layer documents, proposed as an improvement.
- Missing production-grade features the project layer says are not built yet
  (multi-account, WAF, autoscaling, threat detection).
- Deployment mechanics, VPN clients, DNS, log reading — that is a runbook,
  not a review.
- A wildcard resource on an action AWS accepts only with `*`.
- Churn from data sources read at plan time (the latest image, a provider's
  published ranges) as drift — unless the change replaces a resource because of it.
- Anything named after a sprint, wave or ticket — name it by what it does.
