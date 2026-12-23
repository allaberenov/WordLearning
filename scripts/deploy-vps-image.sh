#!/usr/bin/env bash
set -euo pipefail
umask 077

app_dir="${1:?Missing deployment directory}"
project="${2:?Missing Compose project}"
image_repo="${3:?Missing image repository}"
health_url="${4:?Missing app health URL}"
env_file="$app_dir/.env.production"
base_args=(
  --project-directory "$app_dir"
  --project-name "$project"
  --env-file "$env_file"
  -f "$app_dir/docker-compose.prod.yml"
  -f "$app_dir/docker-compose.caddy.yml"
)

compose() {
  docker compose "${base_args[@]}" "$@"
}

applied_migrations() {
  compose exec -T postgres sh -ec '
    exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -v ON_ERROR_STOP=1 -c \
      "SELECT migration_name FROM \"_prisma_migrations\" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL"
  '
}

check_health() {
  curl -fsS --noproxy '*' --max-time 5 -o /dev/null "$health_url"
}

wait_for_health() {
  for attempt in {1..25}; do
    if check_health 2>/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

command="${SSH_ORIGINAL_COMMAND:-}"
if [[ "$command" == preflight ]]; then
  compose config --quiet
  running="$(compose ps --status running --services)"
  for service in app postgres caddy; do
    grep -Fxq "$service" <<< "$running"
  done
  applied_migrations >/dev/null
  check_health
  printf '%s\n' "Ready to deploy to Compose project $project."
  exit 0
fi

if [[ ! "$command" =~ ^deploy[[:space:]]([0-9a-f]{40})[[:space:]]([A-Za-z0-9][A-Za-z0-9-]*(\[bot\])?)$ ]]; then
  printf '%s\n' 'Unsupported deployment command.' >&2
  exit 2
fi
image="$image_repo:${BASH_REMATCH[1]}"
registry_user="${BASH_REMATCH[2]}"

exec 9>"$app_dir/.ci-deploy.lock"
flock -n 9 || { printf '%s\n' 'A deployment is already running.' >&2; exit 1; }

current_app="$(compose ps --status running -q app)"
test -n "$current_app"
previous_image="$(docker inspect --format '{{.Config.Image}}' "$current_app")"
previous_files="$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$current_app")"
IFS=, read -ra previous_files <<< "$previous_files"
rollback_args=(--project-directory "$app_dir" --project-name "$project" --env-file "$env_file")
test "${#previous_files[@]}" -gt 0
for file in "${previous_files[@]}"; do
  [[ "$file" == "$app_dir/"* && -f "$file" ]]
  rollback_args+=(-f "$file")
done

scratch="$(mktemp -d "$app_dir/.ci-release.XXXXXX")"
trap 'rm -rf -- "$scratch"' EXIT
registry_config="$scratch/docker"
mkdir "$registry_config"
docker --config "$registry_config" login ghcr.io --username "$registry_user" --password-stdin
docker --config "$registry_config" pull "$image"

export LC_ALL=C
applied_migrations | sort > "$scratch/current-migrations"
docker run --rm --network none --read-only --entrypoint sh "$image" -ec '
  find /app/prisma/migrations -mindepth 1 -maxdepth 1 -type d -printf "%f\n"
' | sort > "$scratch/release-migrations"
comm -23 "$scratch/current-migrations" "$scratch/release-migrations" > "$scratch/missing-migrations"
if [[ -s "$scratch/missing-migrations" ]]; then
  printf '%s\n' 'The release is missing migrations already applied to the production database:' >&2
  cat "$scratch/missing-migrations" >&2
  exit 1
fi

awk -v image="$image" '
  /^APP_IMAGE=/ { if (!written) print "APP_IMAGE=" image; written = 1; next }
  { print }
  END { if (!written) print "APP_IMAGE=" image }
' "$env_file" > "$scratch/environment"

if APP_IMAGE="$image" compose up -d --no-deps --pull never app && wait_for_health; then
  mv -- "$scratch/environment" "$env_file"
  printf '%s\n' "Deployed and checked $image."
else
  printf '%s\n' 'Release did not pass the health check. Restoring the previous app.' >&2
  APP_IMAGE="$previous_image" docker compose "${rollback_args[@]}" up -d --no-deps --pull never app
  wait_for_health
  exit 1
fi
