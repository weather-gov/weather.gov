cf_space_name   = "prod"
env             = "prod"
allow_space_ssh = true
host_name       = "weathergov-prod"
space_deployers = [
  "4423d1b0-39f4-4670-9aba-75becd4b7e4e"
]
web_memory                  = "3072M"
web_instances               = 6
web_db_max_connections      = 395
api_interop_memory          = "2048M"
api_interop_instances       = 3
api_db_max_connections      = 395
api_timings_metadata        = false
tasks_memory                = "2048M"
custom_domain_name          = "beta.weather.gov"
redis_plan_name             = "redis-3node"
rds_plan_name               = "large-gp-psql-redundant"
internal_gridpoint_lookup   = true
marine_coastal_experimental = false
aws_rum_app_id              = "43e31d84-e535-442f-a822-ec499fd2ffc5"
aws_rum_app_alias           = "beta.weather.gov"
point_forecast_htmx         = true