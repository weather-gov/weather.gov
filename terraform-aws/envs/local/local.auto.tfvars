# Placeholders for local MiniStack Terraform.
container_registry = "localhost:4566"
image_tag          = "dev"
gitlab_repo        = "mock"
# Allow loopback in addition to the automatically included local VPC CIDR.
ingress_cidrs  = "127.0.0.1/32"
cloudfront_arn = "fake.arn"
site_url       = "http://weathergov.cloudfront.localhost:4566"
