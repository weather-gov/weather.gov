locals {
  # every ECR task or service requires the same database settings.
  task_db_environment = [
    { name = "DB_HOST", value = aws_db_instance.main.address },
    { name = "DB_PORT", value = tostring(aws_db_instance.main.port) },
    { name = "DB_NAME", value = aws_db_instance.main.db_name },
  ]

  task_db_secrets = [
    {
      name      = "DB_USERNAME"
      valueFrom = "${aws_db_instance.main.master_user_secret[0].secret_arn}:username::"
    },
    {
      name      = "DB_PASSWORD"
      valueFrom = "${aws_db_instance.main.master_user_secret[0].secret_arn}:password::"
    },
  ]

  # some ECS services require access to cache.
  cache_environment = [
    { name = "REDIS_HOST", value = aws_elasticache_serverless_cache.valkey.endpoint[0].address },
    { name = "REDIS_PORT", value = tostring(aws_elasticache_serverless_cache.valkey.endpoint[0].port) },
  ]

  cache_secrets = [
    {
      name      = "REDIS_PASSWORD"
      valueFrom = aws_secretsmanager_secret.valkey.arn
    },
  ]

  django_environment = [
    # if we have a domain, NEC_ADDRESS is the public URL. defaults to the load balancer address.
    { name = "NEC_ADDRESS", value = coalesce(var.site_url, "http://${aws_lb.main.dns_name}") },
    # on AWS we use service discovery; on ministack we use an internal ALB
    # (ministack does not have DNS). this setup lets us override in ministack.
    { name = "INTEROP_URL", value = "http://interop.weathergov-dev.local:8082" },
  ]
}

resource "aws_ecs_cluster" "main" {
  name = "weathergov-${var.env}"

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

# for each ECR scheduled task (ghwo, gridcache, wpcprob).
resource "aws_ecs_task_definition" "tasks" {
  for_each = var.tasks

  family                   = "weathergov-${var.env}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"

  cpu    = each.value.cpu
  memory = each.value.memory

  container_definitions = jsonencode([
    {
      name           = each.key
      image          = "${var.container_registry}/weathergov-${var.env}-tasks-${each.key}:${var.image_tag}"
      essential      = true
      mountPoints    = []
      portMappings   = []
      systemControls = []
      volumesFrom    = []

      # NB: map iteration is lexically ordered so its the same order every time
      environment = concat(
        [for name, value in each.value.environment : { name = name, value = value }],
        local.task_db_environment,
      )

      secrets = local.task_db_secrets

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.workloads[each.key].name
          "awslogs-region"        = var.region
          "awslogs-stream-prefix" = each.key
        }
      }
    }
  ])

  execution_role_arn = aws_iam_role.ecs_execution.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

# for each ECR service (alerts, django, interop).
resource "aws_ecs_task_definition" "services" {
  for_each = var.services

  family                   = "weathergov-${var.env}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"

  cpu    = each.value.cpu
  memory = each.value.memory

  container_definitions = jsonencode([
    {
      name      = each.key
      image     = "${var.container_registry}/weathergov-${var.env}-${coalesce(each.value.repository, each.key)}:${var.image_tag}"
      essential = true

      # for load balancing, we must specify the mapped port
      portMappings = each.key == "django" ? [{ containerPort = 8080, protocol = "tcp" }] : []

      # NB: map iteration is lexically ordered so its the same value every time
      environment = concat(
        [for name, value in each.value.environment : { name = name, value = value }],
        local.task_db_environment,
        each.value.requires_cache ? local.cache_environment : [],
        each.key == "django" ? local.django_environment : [],
      )

      secrets = concat(
        local.task_db_secrets,
        # NB: map iteration is lexically ordered so its the same order every time
        [for name in each.value.secrets : {
          name      = name
          valueFrom = aws_secretsmanager_secret.service[name].arn
        }],
        each.value.requires_cache ? local.cache_secrets : []
      )

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.workloads[each.key].name
          "awslogs-region"        = var.region
          "awslogs-stream-prefix" = each.key
        }
      }
    }
  ])

  execution_role_arn = aws_iam_role.ecs_execution.arn
  task_role_arn      = each.key == "django" ? aws_iam_role.ecs_task_django.arn : null

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

resource "aws_service_discovery_private_dns_namespace" "main" {
  name        = "weathergov-${var.env}.local"
  description = "weathergov-${var.env} private DNS namespace for ECS services"
  vpc         = data.aws_vpc.main.id

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

resource "aws_service_discovery_service" "interop" {
  name = "interop"
  # required for ministack (this is a dup of dns_config.namespace_id)
  namespace_id = aws_service_discovery_private_dns_namespace.main.id

  dns_config {
    namespace_id   = aws_service_discovery_private_dns_namespace.main.id
    routing_policy = "MULTIVALUE"

    dns_records {
      ttl  = 10
      type = "A"
    }
  }

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

resource "aws_ecs_service" "services" {
  for_each = var.services

  name            = "weathergov-${var.env}-${each.key}"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.services[each.key].arn
  desired_count   = each.value.desired_count
  launch_type     = "FARGATE"

  health_check_grace_period_seconds = each.key == "django" ? 120 : null

  # special case: we only want a service discovery map for the interop
  dynamic "service_registries" {
    for_each = each.key == "interop" ? [1] : []
    content {
      registry_arn = aws_service_discovery_service.interop.arn
    }
  }

  # special case: only django sits behind the ALB.
  dynamic "load_balancer" {
    for_each = each.key == "django" ? [1] : []
    content {
      target_group_arn = aws_lb_target_group.django.arn
      container_name   = "django"
      container_port   = 8080
    }
  }

  # SG tasks grants egress while per-service SG grants ingress.
  network_configuration {
    subnets          = data.aws_subnets.private.ids
    security_groups  = [aws_security_group.tasks.id, aws_security_group.service[each.key].id]
    assign_public_ip = false
  }

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

resource "aws_scheduler_schedule_group" "tasks" {
  name = "weathergov-${var.env}-tasks"

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

resource "aws_scheduler_schedule" "schedules" {
  for_each = var.tasks

  name       = "weathergov-${var.env}-${each.key}-ecs-scheduler"
  group_name = aws_scheduler_schedule_group.tasks.name

  flexible_time_window {
    mode = "OFF"
  }

  schedule_expression          = each.value.scheduler
  schedule_expression_timezone = "America/New_York"

  target {
    arn      = aws_ecs_cluster.main.arn
    role_arn = aws_iam_role.ecs_scheduler.arn

    ecs_parameters {
      task_definition_arn = aws_ecs_task_definition.tasks[each.key].arn
      launch_type         = "FARGATE"

      # NB for tasks, we use aws_ecs_service.services.network_configuration,
      # minus its per-service SG since tasks do not allow inbound traffic.
      network_configuration {
        subnets          = data.aws_subnets.private.ids
        security_groups  = [aws_security_group.tasks.id]
        assign_public_ip = false
      }
    }
  }
}

resource "aws_security_group" "tasks" {
  name        = "weathergov-${var.env}-ecs-tasks"
  description = "Egress for weathergov-${var.env} ECS tasks"
  vpc_id      = data.aws_vpc.main.id

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

# create one SG per ECS service so we can scope ingress to another service.
resource "aws_security_group" "service" {
  for_each = var.services

  name        = "weathergov-${var.env}-ecs-${each.key}"
  description = "Ingress for the weathergov-${var.env} ${each.key} ECS service"
  vpc_id      = data.aws_vpc.main.id

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

# only django may connect to the interop (via service discovery).
resource "aws_vpc_security_group_ingress_rule" "interop_from_django" {
  security_group_id            = aws_security_group.service["interop"].id
  description                  = "Interop from django"
  referenced_security_group_id = aws_security_group.service["django"].id
  from_port                    = 8082
  to_port                      = 8082
  ip_protocol                  = "tcp"

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}

resource "aws_vpc_security_group_egress_rule" "tasks_all" {
  security_group_id = aws_security_group.tasks.id
  description       = "All outbound"
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"

  tags = {
    "noaa:subcomponent" = "applicationserver"
  }
}
