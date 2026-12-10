#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
scan="$here/scan.sh"

flags()   { sees "$1" "^## $1" "$out"; }
unflags() { misses "no: $1" "^## $1" "$out"; }

mkdir -p "$tmp/infra" && cd "$tmp/infra"

echo "# a module with every smell"
cat > main.tf <<'HCL'
terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
    random = { source = "hashicorp/random" }
  }
  backend "s3" {
    bucket = "state"
    region = "us-west-2"
  }
}
provider "aws" { region = "us-west-2" }

variable "db_password" {
  type    = string
  default = "supersecretvalue1"
}
variable "api_token" { type = string }
variable "admin_cidrs" {
  type    = list(string)
  default = ["0.0.0.0/0"]
}
output "db_password" { value = random_password.db.result }
output "db_password_arn" { value = "x" }

resource "aws_security_group_rule" "ssh" {
  type        = "ingress"
  from_port   = 22
  to_port     = 22
  cidr_blocks = ["0.0.0.0/0"]
}
resource "aws_security_group_rule" "https" {
  type        = "ingress"
  from_port   = 443
  to_port     = 443
  cidr_blocks = ["0.0.0.0/0"]
}
resource "aws_security_group_rule" "egress" {
  type        = "egress"
  from_port   = 0
  to_port     = 0
  cidr_blocks = ["0.0.0.0/0"]
}
resource "aws_security_group" "app" {
  name = "app"
  ingress {
    from_port   = 5432
    to_port     = 5432
    cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    from_port   = 80
    to_port     = 80
    cidr_blocks = ["0.0.0.0/0"]
  }
}
resource "aws_vpc_security_group_ingress_rule" "vpn" {
  from_port = 1194
  to_port   = 1194
  cidr_ipv4 = "0.0.0.0/0"
}
resource "aws_db_instance" "db" {
  publicly_accessible = true
  deletion_protection = false
  storage_encrypted   = false
  # password = "commentedoutsecret"
}
resource "aws_iam_policy" "deploy" {
  policy = jsonencode({
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["ecr:GetAuthorizationToken"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["ecs:UpdateService", "iam:PassRole"]
        Resource = "*"
      }
    ]
  })
}
resource "aws_iam_user" "ci" { name = "ci" }
resource "aws_iam_role" "gh" {
  assume_role_policy = jsonencode({
    Statement = [{
      Principal = { Federated = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com" }
      Condition = { StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" } }
    }]
  })
}
resource "aws_cloudwatch_log_group" "app" { name = "/app" }
resource "aws_cloudwatch_log_group" "ok" {
  name              = "/ok"
  retention_in_days = 7
}
resource "aws_ecs_task_definition" "t" {
  container_definitions = jsonencode([{
    environment = [
      { name = "DB_PASSWORD", value = "x" },
      { name = "PORT", value = "80" }
    ]
  }])
}
resource "aws_s3_bucket" "b" {
  bucket        = "b"
  force_destroy = true
}
resource "aws_subnet" "private_a" { map_public_ip_on_launch = true }
resource "null_resource" "x" {
  provisioner "local-exec" { command = "echo" }
}
HCL
out=$(bash "$scan" main.tf)
eq "exits 0" "$?" 0
flags "Credential-shaped output without sensitive"
sees  "names the output"                 '^main.tf:23: output "db_password" is not marked sensitive$' "$out"
misses "an _arn output"                  'db_password_arn' "$out"
flags "Credential variable with a literal default"
flags "Credential variable without sensitive"
flags "Ingress-shaped variable that defaults to 0.0.0.0/0"
flags "Secret-named container variable under environment"
misses "a plain PORT"                    'PORT is passed' "$out"
flags "World-open ingress"
sees  "ssh rule"                         'aws_security_group_rule ssh ingress 22-22' "$out"
sees  "inline ingress block"             'aws_security_group app ingress 5432-5432' "$out"
sees  "vpc ingress rule"                 'aws_vpc_security_group_ingress_rule vpn ingress 1194-1194' "$out"
misses "a public port"                   'ingress 443-443|ingress 80-80' "$out"
misses "egress"                          'egress.*open' "$out"
flags "Data store exposed to the internet"
flags "Encryption at rest switched off"
flags "Public IP on launch"
flags "IAM wildcard resource on a mutating action"
sees  "only the mutating statement"      '^main.tf:77: mutating action' "$out"
misses "the account-level read"          '^main.tf:7[0-3]: mutating' "$out"
flags "iam:PassRole"
flags "Long-lived IAM user"
flags "OIDC trust policy does not pin the repository"
flags "Deletion protection off"
flags "force_destroy"
flags "Provisioner"
flags "Log group without retention"
misses "a log group with retention"      'log group ok' "$out"
flags "Literal account id"
flags "Provider without a version constraint"
sees  "the unpinned provider"            'provider random has no version' "$out"
misses "the pinned provider"             'provider aws has no version' "$out"
flags "State backend not encrypted or not locked"
misses "a commented-out secret"          'commentedoutsecret' "$out"

echo "# PUBLIC_PORTS widens what may be open"
out=$(PUBLIC_PORTS='80|443|1194' bash "$scan" main.tf)
misses "the VPN port once listed"        'wg ingress' "$out"

echo "# a clean module"
mkdir -p clean && cat > clean/main.tf <<'HCL'
terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
  backend "s3" {
    bucket       = "state"
    encrypt      = true
    use_lockfile = true
  }
}
variable "db_password" {
  type      = string
  sensitive = true
}
resource "aws_cloudwatch_log_group" "app" {
  name              = "/app"
  retention_in_days = 14
}
HCL
out=$(bash "$scan" clean)
sees "a clean module says so" '^clean — no mechanical smells$' "$out"

echo "# a hardcoded literal is located, not printed"
printf 'resource "x" "y" {\n  api_key = "abcdefgh12345678"\n}\n' > leak.tf
out=$(bash "$scan" leak.tf)
flags "Possible hardcoded credential"
misses "the value never prints"          'abcdefgh12345678' "$out"

echo "# usage"
has "no argument"   1 'usage' bash "$scan"
has "missing path"  1 'not found' bash "$scan" nope.tf

finish
