# set up an internal ALB in front of django.

data "aws_subnet" "private" {
  for_each = toset(data.aws_subnets.private.ids)
  id       = each.value
}

# we want only one subnet per AZ for the ALB
locals {
  lb_subnet_ids = [
    for az, ids in { for s in data.aws_subnet.private : s.availability_zone => s.id... } : sort(ids)[0]
  ]
}

resource "aws_lb" "main" {
  name               = "weathergov-${var.env}-lb"
  internal           = true
  load_balancer_type = "application"
  security_groups    = [aws_security_group.lb.id]
  subnets            = local.lb_subnet_ids

  enable_deletion_protection = true
  drop_invalid_header_fields = true

  tags = {
    "noaa:subcomponent" = "network"
  }
}

resource "aws_lb_target_group" "django" {
  name        = "weathergov-${var.env}-django"
  port        = 8080
  protocol    = "HTTP"
  target_type = "ip"
  vpc_id      = data.aws_vpc.main.id

  health_check {
    path     = "/health/"
    matcher  = "200"
    interval = 30
    timeout  = 5
  }

  tags = {
    "noaa:subcomponent" = "network"
  }
}

# HTTP only until we have a certificate.
resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.django.arn
  }

  tags = {
    "noaa:subcomponent" = "network"
  }
}

resource "aws_security_group" "lb" {
  name        = "weathergov-${var.env}-lb"
  description = "Ingress for the weathergov-${var.env} ALB"
  vpc_id      = data.aws_vpc.main.id

  tags = {
    "noaa:subcomponent" = "network"
  }
}

resource "aws_vpc_security_group_ingress_rule" "lb_http" {
  for_each = toset(concat(
    [data.aws_vpc.main.cidr_block],
    compact(split(",", var.ingress_cidrs)),
  ))

  security_group_id = aws_security_group.lb.id
  description       = "HTTP from ${each.value}"
  cidr_ipv4         = each.value
  from_port         = 80
  to_port           = 80
  ip_protocol       = "tcp"

  tags = {
    "noaa:subcomponent" = "network"
  }
}

resource "aws_vpc_security_group_egress_rule" "lb_django" {
  security_group_id            = aws_security_group.lb.id
  description                  = "To django"
  referenced_security_group_id = aws_security_group.service["django"].id
  from_port                    = 8080
  to_port                      = 8080
  ip_protocol                  = "tcp"

  tags = {
    "noaa:subcomponent" = "network"
  }
}

resource "aws_vpc_security_group_ingress_rule" "django_from_lb" {
  security_group_id            = aws_security_group.service["django"].id
  description                  = "Django from the ALB"
  referenced_security_group_id = aws_security_group.lb.id
  from_port                    = 8080
  to_port                      = 8080
  ip_protocol                  = "tcp"

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}
