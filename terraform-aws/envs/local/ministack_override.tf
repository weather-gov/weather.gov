# Native Terraform overrides applied only in this local root.
# All other resource settings come from the linked dev configuration but
# MiniStack does not return the RDS-managed MasterUserSecret metadata.

# Avoid bucket.localhost DNS lookups for MiniStack S3 resources.
provider "aws" {
  s3_use_path_style = true

  # S3 Control prefixes the account ID to its endpoint even with path-style S3.
  endpoints {
    s3control = "http://localhost.localstack.cloud:4566"
  }
}

resource "aws_db_instance" "main" {
  # Null removes the shared dev value (true); explicitly setting false still
  # conflicts with the password argument in the AWS provider schema.
  manage_master_user_password = null
  password                    = local.ministack_db_password

  # ministack sets to null by default which causes conflicts when rebuilding
  max_allocated_storage = 20
}

locals {
  task_db_secrets = [
    {
      name      = "DB_USERNAME"
      valueFrom = "${aws_secretsmanager_secret_version.ministack_db.secret_id}:username::"
    },
    {
      name      = "DB_PASSWORD"
      valueFrom = "${aws_secretsmanager_secret_version.ministack_db.secret_id}:password::"
    },
  ]
}

data "aws_iam_policy_document" "ecs_execution_secrets" {
  statement {
    sid       = "ReadMiniStackDatabaseSecret"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.ministack_db.arn]
  }
}
