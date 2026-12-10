# Sources

References behind `CHECKLIST.md`. Not loaded during a review.

- [Terraform — Sensitive data in state](https://developer.hashicorp.com/terraform/language/state/sensitive-data) — state holds generated secrets in plaintext; treat it as a secret
- [Terraform — `moved` blocks](https://developer.hashicorp.com/terraform/language/modules/develop/refactoring) — renaming an address without one destroys and recreates
- [Terraform — Dependency lock file](https://developer.hashicorp.com/terraform/language/files/dependency-lock) — commit `.terraform.lock.hcl` so provider builds are reproducible
- [Terraform — S3 backend](https://developer.hashicorp.com/terraform/language/backend/s3) — `encrypt`, and locking through `use_lockfile` (1.10+) or a DynamoDB table
- [Terraform — Provisioners](https://developer.hashicorp.com/terraform/language/resources/provisioners/syntax) — a last resort; not tracked in state
- [AWS — Actions that support only `Resource: "*"`](https://docs.aws.amazon.com/service-authorization/latest/reference/reference_policies_actions-resources-contextkeys.html) — account-level reads such as `ecr:GetAuthorizationToken`
- [GitHub — OIDC in AWS](https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services) — pin the `sub` claim to a repository and ref
- [AWS — ECS secrets](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/specifying-sensitive-data.html) — `secrets` + `valueFrom`, not `environment`
- [Trivy — misconfiguration scanning](https://trivy.dev/latest/docs/scanner/misconfiguration/) — absorbed the tfsec rule library; Checkov is the other maintained option
