#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
inventory="$here/inventory.sh"

new_repo app
mkdir -p infra/modules/net
cat > infra/main.tf <<'HCL'
terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
  backend "s3" {
    bucket  = "state"
    encrypt = true
  }
}
resource "aws_security_group" "app" {
  ingress {
    from_port   = 443
    to_port     = 443
    cidr_blocks = ["0.0.0.0/0"]
  }
}
resource "aws_iam_policy" "p" {
  policy = jsonencode({ Statement = [{ Action = ["ecr:GetAuthorizationToken"], Resource = "*" }] })
}
resource "random_password" "db" { length = 32 }
resource "aws_db_instance" "db" {
  deletion_protection = true
  lifecycle { prevent_destroy = true }
}
HCL
cat > infra/modules/net/main.tf <<'HCL'
resource "aws_security_group_rule" "db" {
  type                     = "ingress"
  from_port                = 5432
  to_port                  = 5432
  source_security_group_id = aws_security_group.app.id
}
HCL
echo 'x = 1' > infra/prod.tfvars
commit_all

out=$(bash "$inventory")
eq "exits 0" "$?" 0
sees "finds the root"               '^=== root: infra$' "$out"
sees "the provider pin"             'hashicorp/aws", version = "~> 6.0"' "$out"
sees "an untracked lock file"       'lock file: NOT tracked' "$out"
sees "the backend encryption"       'encrypt = true' "$out"
sees "both module dirs"             'infra/modules/net +resources:1' "$out"
sees "an inline ingress block"      'aws_security_group.app 443-443 from cidr' "$out"
sees "a security-group source"      'aws_security_group_rule.db 5432-5432 from sg aws_security_group.app.id' "$out"
sees "the IAM wildcard"             'infra/main.tf:19: .*Resource = "\*"' "$out"
sees "the secret plumbing"          'random_password' "$out"
sees "the lifecycle guard"          'prevent_destroy = true' "$out"
sees "a tracked tfvars"             '^  infra/prod.tfvars$' "$out"

git add -f infra/.terraform.lock.hcl 2>/dev/null; touch infra/.terraform.lock.hcl && git add infra/.terraform.lock.hcl && commit_all
out=$(bash "$inventory" infra)
sees "a tracked lock file"          'lock file: tracked' "$out"

cd "$tmp" && mkdir empty && cd empty && git init -q
has "no terraform" 1 'no terraform root found' bash "$inventory"

finish
