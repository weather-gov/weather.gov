# ministack is used to mirror our AWS NEC environment.
# please prefix commands with 'ministack-' for manual namespace separation.

# if we are in this directory, permit parent/root justfile access
set fallback := true

# Initializes the local stack, prepares the databases, and loads initial data.
[group("ministack")]
ministack: ministack-registry-setup ministack-images
    # Brings up the ministack container and applies the local Terraform bootstrap configuration.
    podman compose -f "{{ justfile_directory() }}/docker-compose.ministack.yml" up -d --wait ministack
    cd "{{ justfile_directory() }}/terraform-aws/bootstrap-local" && terraform init -backend=false && terraform apply -auto-approve
    # Bootstrap only the registries before starting ECS services.
    just ministack-terraform apply -auto-approve -target=aws_ecr_repository.ministack
    just ministack-push-all
    just ministack-terraform apply -auto-approve
    just ministack-sync-shapefiles
    just ministack-migrate
    just ministack-collectstatic
    just ministack-load-spatial
    # After initial terraform bootstrapping, init the rest of our containers and services.
    podman compose -f "{{ justfile_directory() }}/docker-compose.ministack.yml" up -d

# Allow the MiniStack HTTP registry for rootless Podman (macOS or Linux)
[group("ministack")]
[script]
ministack-registry-setup:
        set -eu
        # set up a local podman registry.
        setup='
            set -eu
            dir="$HOME/.config/containers/registries.conf.d"
            config="$dir/weathergov-ministack.conf"
            mkdir -p "$dir"
            # we own this file, so always override it.
            printf "[[registry]]\nlocation = \"localhost:4566\"\ninsecure = true\n" > "$config"
            # podman can be run either root or rootless, check for both
            if [ "$(id -u)" = "0" ]; then
                systemctl restart podman.service
            else
                systemctl --user restart podman.service
            fi
        '
        # double escape \{\{ due to just
        if [ "$(podman info --format '{{{{.Host.ServiceIsRemote}}')" = "true" ]; then
            podman machine ssh "$setup"
        else
            sh -c "$setup"
        fi
        # verify config.
        if ! podman info --format '{{{{json .Registries}}' | grep -q '"localhost:4566"'; then
            echo "error: podman did not load the ministack registry config."
            exit 1
        fi
        echo "ministack http registry configured."

# Assume AWS role for pulling down golden images
[group("ministack")]
[script]
ministack-pull-golden-images:
    set -eu
    if [ -z "${ECR_ACCOUNT_ID:-}" ]; then
      echo "failed to pull golden images: please set ECR_ACCOUNT_ID in your .env."
      exit 1
    fi

    if ! aws sts get-caller-identity; then
      echo "failed to pull golden images: please login via aws sso."
      exit 1
    fi

    REGISTRY="$ECR_ACCOUNT_ID".dkr.ecr.us-east-1.amazonaws.com
    CREDS=$(aws sts assume-role \
      --role-arn arn:aws:iam::"$ECR_ACCOUNT_ID":role/gitlab-golden-images-pull-role \
      --role-session-name golden-image-pull \
      --query Credentials --output json)

    AWS_ACCESS_KEY_ID=$(echo "$CREDS" | jq -r .AccessKeyId) \
    AWS_SECRET_ACCESS_KEY=$(echo "$CREDS" | jq -r .SecretAccessKey) \
    AWS_SESSION_TOKEN=$(echo "$CREDS" | jq -r .SessionToken) \
      aws ecr get-login-password --region us-east-1 | podman login --username AWS --password-stdin "$REGISTRY"

    podman pull "$REGISTRY"/golden-base-ubuntu:latest

# List all available golden images
[group("ministack")]
[script]
ministack-list-golden-images:
    set -eu
    if [ -z "${ECR_ACCOUNT_ID:-}" ]; then
      echo "failed to list golden images: please set ECR_ACCOUNT_ID in your .env."
      exit 1
    fi
    aws ecr describe-images --registry-id "$ECR_ACCOUNT_ID" --repository-name golden-base-ubuntu

# Use symlinked dev resources with the ministack-only override file to spin up local environment.
[group("ministack")]
[script]
ministack-terraform *args="plan":
    set -eu
    cd "{{ justfile_directory() }}/terraform-aws/envs/local"
    export AWS_ENDPOINT_URL="http://localhost:4566"
    export AWS_ACCESS_KEY_ID="mock_key"
    export AWS_SECRET_ACCESS_KEY="mock_secret"
    unset AWS_PROFILE AWS_DEFAULT_PROFILE
    export TF_DATA_DIR="$PWD/.terraform"
    terraform init -reconfigure -input=false -backend-config=backend-ministack.hcl
    terraform {{ args }}

# Load shapefiles after the full Terraform apply creates the data bucket.
[group("ministack")]
[script]
ministack-sync-shapefiles:
    set -eu
    cd "{{ justfile_directory() }}/terraform-aws/envs/local"
    export AWS_ENDPOINT_URL="http://localhost:4566"
    export AWS_ACCESS_KEY_ID="mock_key"
    export AWS_SECRET_ACCESS_KEY="mock_secret"
    unset AWS_PROFILE AWS_DEFAULT_PROFILE
    export TF_DATA_DIR="$PWD/.terraform"
    DATA_BUCKET_NAME="$(terraform output -raw data_bucket_name)"
    # you need the spatial cache pre-filled via regular loadspatial commands, otherwise syncing won't work
    aws s3 sync "{{ justfile_directory() }}/forecast/spatial/management/commands/__cache/" "s3://${DATA_BUCKET_NAME}/shapefiles/" \
        --endpoint-url http://localhost:4566 --exclude "*" --include "*.zip"

# Optionally load griddata into the data bucket.
[group("ministack")]
[script]
ministack-sync-griddata:
    set -eu
    cd "{{ justfile_directory() }}/terraform-aws/envs/local"
    export AWS_ENDPOINT_URL="http://localhost:4566"
    export AWS_ACCESS_KEY_ID="mock_key"
    export AWS_SECRET_ACCESS_KEY="mock_secret"
    unset AWS_PROFILE AWS_DEFAULT_PROFILE
    export TF_DATA_DIR="$PWD/.terraform"
    DATA_BUCKET_NAME="$(terraform output -raw data_bucket_name)"
    # you need the spatial cache pre-filled via regular loadspatial commands, otherwise syncing won't work
    aws s3 sync "{{ justfile_directory() }}/" "s3://${DATA_BUCKET_NAME}/" \
        --endpoint-url http://localhost:4566 --exclude "*" --include "gridpoints-bldr-20260508.csv.gz"

# Replace ministack default images for postgis support
[group("ministack")]
ministack-images:
    # we need to override the ministack images because ministack does not
    # support postgis. to do this, we use the MINISTACK_IMAGE_PREFIX and swap in
    # postgis for postgres (see the overlay). valkey also needs to have the
    # libjson module enabled so use the overlay.
    podman build --platform linux/amd64 --pull=newer -t weathergov-ministack/postgres:17-alpine - <"{{ justfile_directory() }}/terraform-aws/envs/local/Dockerfile.overlay.postgres"
    podman build -t weathergov-ministack/valkey/valkey:9.0-alpine - <"{{ justfile_directory() }}/terraform-aws/envs/local/Dockerfile.overlay.valkey"

# Run django migrations
[group("ministack")]
ministack-migrate:
    env -u AWS_PROFILE \
      AWS_ENDPOINT_URL=http://localhost:4566 \
      AWS_ACCESS_KEY_ID=mock_key \
      AWS_SECRET_ACCESS_KEY=mock_secret \
      AWS_DEFAULT_REGION=us-east-1 \
      ./.gitlab/nec/scripts/django-task.sh migrate

# Run collectstatic
[group("ministack")]
ministack-collectstatic:
    env -u AWS_PROFILE \
      AWS_ENDPOINT_URL=http://localhost:4566 \
      AWS_ACCESS_KEY_ID=mock_key \
      AWS_SECRET_ACCESS_KEY=mock_secret \
      AWS_DEFAULT_REGION=us-east-1 \
      STATIC_BUCKET=weathergov-dev-static \
      ./.gitlab/nec/scripts/django-task.sh --ministack collectstatic

# Run loadgridpoints
[group("spatial data loading")]
ministack-load-gridpoints:
    env -u AWS_PROFILE \
      AWS_ENDPOINT_URL=http://localhost:4566 \
      AWS_ACCESS_KEY_ID=mock_key \
      AWS_SECRET_ACCESS_KEY=mock_secret \
      AWS_DEFAULT_REGION=us-east-1 \
      STATIC_BUCKET=weathergov-dev-static \
    podman compose -f "{{ justfile_directory() }}/docker-compose.ministack.dev.yml" run \
      --rm --no-deps --user root \
      -e AWS_ENDPOINT_URL=http://ministack:4566 \
      -e AWS_SECRET_ACCESS_KEY=mock_secret \
      -e AWS_ACCESS_KEY_ID=mock_key \
      web python manage.py loadgridpoints --s3

# Run spatial data migrations
[group("ministack")]
ministack-load-spatial:
    just ministack-env django >"{{ justfile_directory() }}/.env.django.dev"
    # note that we need to pass in http://ministack so it resolves inside podman
    podman compose -f "{{ justfile_directory() }}/docker-compose.ministack.dev.yml" run \
      --rm --no-deps --user root \
      -e AWS_ENDPOINT_URL=http://ministack:4566 \
      -e AWS_SECRET_ACCESS_KEY=mock_secret \
      -e AWS_ACCESS_KEY_ID=mock_key \
      web python manage.py loadspatial --s3

# Push all prod images to the ministack ECR repositories.
# Before you run this, make sure you've set Podman to use http for the local registry
# by running just ministack-registry-setup
[group("ministack")]
ministack-push-all: ministack-push-django ministack-push-interop ministack-push-alerts ministack-push-ghwo ministack-push-gridcache ministack-push-wpcprob

# Push the django prod image to the corresponding ministack ECR repository.
[group("ministack")]
ministack-push-django:
    podman build -f forecast/Dockerfile.prod -t localhost:4566/weathergov-dev-django:dev forecast/
    podman push localhost:4566/weathergov-dev-django:dev

# Push the interop prod image to the corresponding ministack ECR repository.
[group("ministack")]
[script("bash")]
ministack-push-interop:
    set -euo pipefail
    cd "{{ justfile_directory() }}"
    # we must override our interop prod image to inject ministack CA certs. but,
    # first, build the production image itself:
    podman build -f api-interop-layer/Dockerfile.prod -t weathergov-ministack/interop:prod api-interop-layer/
    # setup a temp dir to stash ministack certs.
    ca_dir=$(mktemp -d)
    trap 'rm -rf "$ca_dir"' EXIT
    # grab ministack certs. these certs must be retrieved at _run time_ as these
    # are dynamically generated. if ministack is not up then this will fail.
    curl -fsS http://localhost:4566/_ministack/rds/ca.pem http://localhost:4566/_ministack/elasticache/ca.pem >"$ca_dir/ca.pem"
    # re-build the overlay image with the ministack certs
    podman build -f terraform-aws/envs/local/Dockerfile.overlay.interop -t localhost:4566/weathergov-dev-interop:dev "$ca_dir"
    podman push localhost:4566/weathergov-dev-interop:dev

# Push the alerts task prod image to the corresponding ministack ECR repository.
[group("ministack")]
ministack-push-alerts:
    podman build -f tasks/Dockerfile.prod -t localhost:4566/weathergov-dev-tasks-alerts:dev --build-arg TASK=alerts tasks/
    podman push localhost:4566/weathergov-dev-tasks-alerts:dev

# Push the ghwo task prod image to the corresponding ministack ECR repository.
[group("ministack")]
ministack-push-ghwo:
    podman build -f tasks/Dockerfile.prod -t localhost:4566/weathergov-dev-tasks-ghwo:dev --build-arg TASK=ghwo tasks/
    podman push localhost:4566/weathergov-dev-tasks-ghwo:dev

# Push the gridcache task prod image to the corresponding ministack ECR repository.
[group("ministack")]
ministack-push-gridcache:
    podman build -f tasks/Dockerfile.prod -t localhost:4566/weathergov-dev-tasks-gridcache:dev --build-arg TASK=gridcache tasks/
    podman push localhost:4566/weathergov-dev-tasks-gridcache:dev

# Push the wpcprob task prod image to the corresponding ministack ECR repository.
[group("ministack")]
ministack-push-wpcprob:
    podman build -f tasks/Dockerfile.wpcprob.prod -t localhost:4566/weathergov-dev-tasks-wpcprob:dev tasks/
    podman push localhost:4566/weathergov-dev-tasks-wpcprob:dev

# Destroys all containers, databases, and volumes and starts over fresh and clean with ministack
[group("ministack")]
ministack-zap: ministack-down && ministack

alias ministack-cb := ministack-controlled-burn
# Removes ministack fully, including its images and terraform state.
[group("ministack")]
ministack-controlled-burn: ministack-down && ministack
    podman compose -f "{{ justfile_directory() }}/docker-compose.ministack.yml" down --rmi all --remove-orphans
    # filter for postgres and valkey/valkey and our own prod ministack images
    podman images -q --filter 'reference=weathergov-ministack/*' --filter 'reference=weathergov-ministack/*/*' --filter 'reference=localhost:4566/*' | xargs -r podman rmi -f
    # Also go ahead and remove all the terraform state and cache and lock files, so it's truly a clean slate
    rm -rf "{{ justfile_directory() }}/terraform-aws/bootstrap-local/.terraform" "{{ justfile_directory() }}/terraform-aws/envs/local/.terraform"
    rm -f "{{ justfile_directory() }}/terraform-aws/bootstrap-local/terraform.tfstate" "{{ justfile_directory() }}/terraform-aws/bootstrap-local/terraform.tfstate.backup"
    rm -f "{{ justfile_directory() }}/terraform-aws/envs/local/.terraform.lock.hcl" "{{ justfile_directory() }}/terraform-aws/bootstrap-local/.terraform.lock.hcl"

# Shut down ministack cleanly.
[group("ministack")]
ministack-down:
    podman compose -f "{{ justfile_directory() }}/docker-compose.ministack.dev.yml" down -v --remove-orphans
    podman compose -f "{{ justfile_directory() }}/docker-compose.ministack.yml" down -v --remove-orphans
    # make sure we remove only ministack-related containers.
    podman ps -aq --filter label=ministack | xargs -r podman rm -f
    # ministack-data/ is written as root, so clear it from inside a container.
    # delete only the contents: the bind-mount points themselves can't be removed.
    podman compose -f "{{ justfile_directory() }}/docker-compose.ministack.yml" run --rm --no-deps --entrypoint sh ministack -c 'rm -rf /tmp/ministack-state/* /tmp/ministack-data/s3/* /tmp/ministack-data/rds/*'

# Dump the service environment variables for local dev purposes
[group("ministack")]
ministack-env service:
    "{{ justfile_directory() }}"/terraform-aws/envs/local/scripts/ministack-env.sh {{service}}

# Start up the interop service in ministack for dev.
[group("ministack")]
ministack-dev-interop:
    just ministack-env interop >"{{ justfile_directory() }}/.env.interop.dev"
    podman compose -f "{{ justfile_directory() }}/docker-compose.ministack.dev.yml" up interop

# Start up the django service in ministack for dev.
[group("ministack")]
ministack-dev-django:
    just ministack-env django >"{{ justfile_directory() }}/.env.django.dev"
    # for dev, override static files, since these are otherwise baked in the prod image.
    podman compose -f "{{ justfile_directory() }}/docker-compose.ministack.dev.yml" run --rm --no-deps --user root web python manage.py collectstatic --noinput
    podman compose -f "{{ justfile_directory() }}/docker-compose.ministack.dev.yml" up web
