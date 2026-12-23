
locals {
  bucket_names = toset([
    "weathergov-${var.env}-data-sources",
    "weathergov-${var.env}-static",
  ])
}

resource "aws_s3_bucket" "buckets" {
  for_each = local.bucket_names
  bucket   = each.value

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "encryption" {
  for_each = aws_s3_bucket.buckets
  bucket   = each.value.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "public_access" {
  for_each = aws_s3_bucket.buckets
  bucket   = each.value.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "ownership_control" {
  for_each = aws_s3_bucket.buckets
  bucket   = each.value.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_policy" "static" {
  bucket     = aws_s3_bucket.buckets["weathergov-${var.env}-static"].id
  policy     = data.aws_iam_policy_document.static_bucket.json
  depends_on = [aws_s3_bucket_public_access_block.public_access]
}
