#!/usr/bin/env bash
#
# runs a django management command (`./manage.py ...). requires the appropriate NEC permissions.

set -euo pipefail

die() {
	echo "error: $*" >&2
	exit 1
}

# due to how ministack works, we have to re-inject mock credentials to the task
# itself so that the task can hit ministack resources.
MINISTACK=false
if [ "${1:-}" = "--ministack" ]; then
	MINISTACK=true
	shift
fi

[ "$#" -gt 0 ] || die "usage: $0 [--ministack] <./manage.py args>"
DESCRIPTION="manage.py $*"

# split apart the django management command into quoted strings.
COMMAND_STRINGS='"python3", "manage.py"'
for arg in "$@"; do
	COMMAND_STRINGS="${COMMAND_STRINGS}, \"${arg}\""
done

# environment variables for the task itself.
ENVIRONMENT_VARS=""

# inject STATIC_BUCKET if extant.
if [ -n "${STATIC_BUCKET:-}" ]; then
	ENVIRONMENT_VARS="{\"name\": \"STATIC_BUCKET\", \"value\": \"${STATIC_BUCKET}\"}"
fi

# inject ministack mock credentials if needed.
if [ "$MINISTACK" = true ]; then
	[ -z "$ENVIRONMENT_VARS" ] || ENVIRONMENT_VARS="${ENVIRONMENT_VARS}, "
	ENVIRONMENT_VARS="${ENVIRONMENT_VARS}{\"name\": \"AWS_ENDPOINT_URL\", \"value\": \"http://ministack:4566\"}"
	ENVIRONMENT_VARS="${ENVIRONMENT_VARS}, {\"name\": \"AWS_ACCESS_KEY_ID\", \"value\": \"mock_key\"}"
	ENVIRONMENT_VARS="${ENVIRONMENT_VARS}, {\"name\": \"AWS_SECRET_ACCESS_KEY\", \"value\": \"mock_secret\"}"
fi

if [ -n "$ENVIRONMENT_VARS" ]; then
	ENVIRONMENT_VARS=", \"environment\": [${ENVIRONMENT_VARS}]"
fi

CONTAINER="{\"containerOverrides\": [{\"name\": \"django\", \"command\": [${COMMAND_STRINGS}]${ENVIRONMENT_VARS}}]}"

# to invoke an ecs run-task, first we need the VPC, subnets, and security group.
# the filters mirror terraform (see: network.tf).

# grab VPC.
VPC_ID=$(aws ec2 describe-vpcs \
	--filters 'Name=tag:Name,Values=*-dev-vpc-*' \
	--query 'Vpcs[0].VpcId' \
	--output text)
[ "$VPC_ID" != "None" ] || die "could not find the VPC"

# grab subnets.
SUBNET_IDS=$(aws ec2 describe-subnets \
	--filters "Name=vpc-id,Values=${VPC_ID}" "Name=tag:Name,Values=*-private-subnet-*" \
	--query 'Subnets[].SubnetId' \
	--output text | tr '\t' ',')
[ -n "$SUBNET_IDS" ] || die "could not find subnets in ${VPC_ID}"

# grab security group for the ecs tasks.
SECURITY_GROUP=$(aws ec2 describe-security-groups \
	--filters "Name=vpc-id,Values=${VPC_ID}" "Name=group-name,Values=weathergov-dev-ecs-tasks" \
	--query 'SecurityGroups[0].GroupId' \
	--output text)
[ "$SECURITY_GROUP" != "None" ] || die "could not find the security group"

NETWORK_CONFIG="awsvpcConfiguration={subnets=[${SUBNET_IDS}],securityGroups=[${SECURITY_GROUP}],assignPublicIp=DISABLED}"

# we want both the task arn and failure reason (if applicable).
RUN_OUTPUT=$(aws ecs run-task \
	--cluster "weathergov-dev" \
	--task-definition "weathergov-dev-django" \
	--launch-type "FARGATE" \
	--network-configuration "$NETWORK_CONFIG" \
	--overrides "$CONTAINER" \
	--query '[tasks[0].taskArn, failures[0].reason]' \
	--output text)
TASK_ARN=$(printf '%s' "$RUN_OUTPUT" | cut -f1)
FAILURE_REASON=$(printf '%s' "$RUN_OUTPUT" | cut -f2)
[ "$TASK_ARN" != "None" ] || die "ECS did not start task: ${FAILURE_REASON}"

TASK_ID="${TASK_ARN##*/}"
echo "${DESCRIPTION}: task ${TASK_ID} started"

aws ecs wait tasks-stopped \
	--cluster "weathergov-dev" \
	--tasks "$TASK_ARN" ||
	die "task ${TASK_ID} did not stop within 10 minutes"
echo "${DESCRIPTION}: task ${TASK_ID} stopped"

# disabled because we do not have perms for logs:FilterLogEvents
# echo "=== ${DESCRIPTION}: task output"
# aws logs tail /ecs/weathergov-dev-django \
#	--log-stream-names "django/django/${TASK_ID}" || echo "(not available)"
# echo "=== end ${DESCRIPTION}: task output"

# now that the task has stopped, we need to check the container's exit code (if
# extant) to see if we actually succeeded or not. note that if the exit code is
# not present that means the container never ran. in that case, we need the
# stopped reason as well.
RESULT=$(aws ecs describe-tasks \
	--cluster "weathergov-dev" \
	--tasks "$TASK_ARN" \
	--query '[tasks[0].containers[0].exitCode, tasks[0].stoppedReason]' \
	--output text)
EXIT_CODE=$(printf '%s' "$RESULT" | cut -f1)
STOPPED_REASON=$(printf '%s' "$RESULT" | cut -f2)
[ "$EXIT_CODE" != "None" ] || die "container never started: ${STOPPED_REASON}"
[ "$EXIT_CODE" = "0" ] || die "${DESCRIPTION}: task exited ${EXIT_CODE} (${STOPPED_REASON})"

echo "${DESCRIPTION}: task completed successfully"
