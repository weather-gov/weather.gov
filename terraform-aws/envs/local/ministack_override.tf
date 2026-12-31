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

# permit cloudfront to read s3
data "aws_iam_policy_document" "static_bucket" {
  statement {
    sid       = "AllowCloudFrontOACRead"
    actions   = ["s3:GetObject"]
    resources = ["${local.static_bucket_arn}/*"]

    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }
  }
}

# override django env vars for ministack setup.
locals {
  django_environment = [
    { name = "NEC_ADDRESS", value = var.site_url },
    { name = "INTEROP_URL", value = "http://ministack:4566/_alb/weathergov-dev-interop" },
  ]
}

# replace the shared load_balancer block so we can inject the interop alb (with django)
resource "aws_ecs_service" "services" {
  dynamic "load_balancer" {
    for_each = lookup({
      django  = [{ target_group_arn = aws_lb_target_group.django.arn, port = 8080 }]
      interop = [{ target_group_arn = aws_lb_target_group.interop.arn, port = 8082 }]
    }, each.key, [])
    content {
      target_group_arn = load_balancer.value.target_group_arn
      container_name   = each.key
      container_port   = load_balancer.value.port
    }
  }
}
