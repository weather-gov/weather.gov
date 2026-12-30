locals {
  static_bucket_arn       = aws_s3_bucket.buckets["weathergov-${var.env}-static"].arn
  data_sources_bucket_arn = aws_s3_bucket.buckets["weathergov-${var.env}-data-sources"].arn
}

data "aws_iam_policy_document" "ecs_tasks_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = ["arn:aws:ecs:${var.region}:${data.aws_caller_identity.current.account_id}:*"]
    }
  }
}

resource "aws_iam_role" "ecs_execution" {
  name        = "weathergov-${var.env}-ecs-execution"
  description = "ECS task execution role for weathergov-${var.env}"

  permissions_boundary = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:policy/weathergov-boundary"

  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

resource "aws_iam_role_policy_attachment" "ecs_execution" {
  role       = aws_iam_role.ecs_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

data "aws_iam_policy_document" "ecs_execution_secrets" {
  statement {
    sid     = "ReadRdsManagedMasterSecret"
    actions = ["secretsmanager:GetSecretValue"]
    resources = [
      "arn:aws:secretsmanager:${var.region}:${data.aws_caller_identity.current.account_id}:secret:rds!db-*",
    ]
  }

  statement {
    sid     = "ReadServiceSecrets"
    actions = ["secretsmanager:GetSecretValue"]
    resources = [
      "arn:aws:secretsmanager:${var.region}:${data.aws_caller_identity.current.account_id}:secret:weathergov-${var.env}-*",
    ]
  }

  statement {
    sid       = "DecryptViaSecretsManager"
    actions   = ["kms:Decrypt"]
    resources = ["arn:aws:kms:${var.region}:${data.aws_caller_identity.current.account_id}:key/*"]
  }
}

resource "aws_iam_role_policy" "ecs_execution_secrets" {
  name   = "weathergov-${var.env}-ecs-execution-secrets"
  role   = aws_iam_role.ecs_execution.id
  policy = data.aws_iam_policy_document.ecs_execution_secrets.json
}

data "aws_iam_policy_document" "ecs_scheduler_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_iam_role" "ecs_scheduler" {
  name        = "weathergov-${var.env}-ecs-scheduler"
  description = "EventBridge scheduler role for weathergov-${var.env}"

  permissions_boundary = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:policy/weathergov-boundary"

  assume_role_policy = data.aws_iam_policy_document.ecs_scheduler_assume.json

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

data "aws_iam_policy_document" "ecs_scheduler_run_tasks" {
  statement {
    sid     = "RunScheduledTasks"
    actions = ["ecs:RunTask"]
    resources = [
      "arn:aws:ecs:${var.region}:${data.aws_caller_identity.current.account_id}:task-definition/weathergov-${var.env}-*:*",
    ]

    condition {
      test     = "ArnEquals"
      variable = "ecs:cluster"
      values   = [aws_ecs_cluster.main.arn]
    }
  }

  statement {
    sid       = "PassTaskExecutionRole"
    actions   = ["iam:PassRole"]
    resources = [aws_iam_role.ecs_execution.arn]

    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "ecs_scheduler_run_tasks" {
  name   = "weathergov-${var.env}-ecs-scheduler-run-tasks"
  role   = aws_iam_role.ecs_scheduler.id
  policy = data.aws_iam_policy_document.ecs_scheduler_run_tasks.json
}

data "aws_iam_policy_document" "static_bucket" {
  statement {
    sid       = "AllowCloudFrontOACRead"
    actions   = ["s3:GetObject"]
    resources = ["${local.static_bucket_arn}/*"]

    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceArn"
      values   = [var.cloudfront_arn]
    }
  }
}

resource "aws_iam_role" "ecs_task_django" {
  name        = "weathergov-${var.env}-ecs-task-django"
  description = "ECS task role for weathergov-${var.env}-django"

  permissions_boundary = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:policy/weathergov-boundary"

  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

data "aws_iam_policy_document" "ecs_task_django_static" {
  statement {
    sid       = "ListBuckets"
    actions   = ["s3:ListBucket"]
    resources = [local.static_bucket_arn, local.data_sources_bucket_arn]
  }

  statement {
    sid = "ReadWriteDeleteObjects"
    actions = [
      "s3:GetObject",
      "s3:PutObject",
      "s3:DeleteObject",
    ]
    resources = ["${local.static_bucket_arn}/*", "${local.data_sources_bucket_arn}/*"]
  }
}

resource "aws_iam_role_policy" "ecs_task_django_static" {
  name   = "weathergov-${var.env}-ecs-task-django-static"
  role   = aws_iam_role.ecs_task_django.id
  policy = data.aws_iam_policy_document.ecs_task_django_static.json
}
