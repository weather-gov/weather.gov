# MiniStack-only additions to the linked dev configuration.
locals {
  # Public, disposable development credentials. Never use this password on AWS.
  ministack_db_password = "ministack-only-password"
  s3_origin_id          = "fake-origin"
}

resource "aws_secretsmanager_secret" "ministack_db" {
  name                    = "ministack/weathergov-${var.env}/database"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "ministack_db" {
  secret_id = aws_secretsmanager_secret.ministack_db.arn
  secret_string = jsonencode({
    username = var.database_username
    password = local.ministack_db_password
  })
}

# service secrets are populated out-of-band on AWS (see: secrets.tf).
# here, we stub them in since this is for local dev only.
resource "aws_secretsmanager_secret_version" "ministack_service" {
  for_each      = aws_secretsmanager_secret.service
  secret_id     = each.value.arn
  secret_string = "ministack-only-${lower(each.key)}"
}

# ECR repositories are created in another account. we add them here.
resource "aws_ecr_repository" "ministack" {
  for_each = toset([
    "weathergov-${var.env}-django",
    "weathergov-${var.env}-interop",
    "weathergov-${var.env}-tasks-alerts",
    "weathergov-${var.env}-tasks-ghwo",
    "weathergov-${var.env}-tasks-gridcache",
    "weathergov-${var.env}-tasks-wpcprob"
  ])
  name                 = each.value
  image_tag_mutability = "MUTABLE"
  force_delete         = true
}

resource "aws_cloudfront_origin_access_control" "default" {
  name                              = "default-oac"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_distribution" "s3_distribution" {
  origin {
    domain_name              = aws_s3_bucket.buckets["weathergov-${var.env}-static"].bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.default.id
    origin_id                = local.s3_origin_id
  }

  enabled = true

  default_cache_behavior {
    allowed_methods  = ["GET", "HEAD", "OPTIONS"]
    cached_methods   = ["GET", "HEAD", "OPTIONS"]
    target_origin_id = local.s3_origin_id

    forwarded_values {
      query_string = false
      headers      = ["Origin"]

      cookies {
        forward = "none"
      }
    }

    viewer_protocol_policy = "allow-all"
    min_ttl                = 0
    default_ttl            = 3600
    max_ttl                = 86400
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
      locations        = []
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}
