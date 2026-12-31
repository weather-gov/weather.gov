output "account_id" {
  value       = data.aws_caller_identity.current.account_id
  description = "AWS account for this env."
}

output "caller_arn" {
  value       = data.aws_caller_identity.current.arn
  description = "NEC runner role for this env."
}

output "region" {
  value       = data.aws_region.current.region
  description = "Region for this env."
}

output "rds_database_name" {
  value       = aws_db_instance.main.db_name
  description = "Name of the database."
}

output "rds_address" {
  value       = aws_db_instance.main.address
  description = "Hostname of the database instance."
}

output "rds_port" {
  value       = aws_db_instance.main.port
  description = "Port the database listens on."
}

output "private_subnet_ids" {
  value       = data.aws_subnets.private.ids
  description = "Subnet IDs."
}

output "alb_dns_name" {
  value       = aws_lb.main.dns_name
  description = "Django ALB hostname."
}

output "site_url" {
  value       = coalesce(var.site_url, "http://${aws_lb.main.dns_name}")
  description = "Public site URL."
}

output "data_bucket_name" {
  value       = aws_s3_bucket.buckets["weathergov-${var.env}-data-sources"].bucket
  description = "Data sources bucket for shapefiles and other data sources."
}

output "data_bucket_arn" {
  value       = aws_s3_bucket.buckets["weathergov-${var.env}-data-sources"].arn
  description = "Data sources bucket arn."
}

output "static_bucket_name" {
  value       = aws_s3_bucket.buckets["weathergov-${var.env}-static"].bucket
  description = "Static assets bucket for Django assets."
}

output "static_bucket_regional_domain_name" {
  value       = aws_s3_bucket.buckets["weathergov-${var.env}-static"].bucket_regional_domain_name
  description = "Static assets bucket origin domain."
}

output "static_bucket_arn" {
  value       = aws_s3_bucket.buckets["weathergov-${var.env}-static"].arn
  description = "Static assets bucket arn."
}
