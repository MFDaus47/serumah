#!/usr/bin/env bash
# Server-side deploy for serumah. CI never gets a shell: its SSH key is locked to this script.
#
# Installed ONCE, by hand, as /opt/serumah/deploy.sh (root-owned, not the git checkout's copy),
# and wired to the CI key in ~/.ssh/authorized_keys like this:
#   restrict,command="/opt/serumah/deploy.sh" ssh-ed25519 AAAA... serumah-ci-deploy
#
# Why a copy and not deploy/deploy.sh from the checkout: this runs as root. If CI could update
# the file it runs, anyone who can push to main could run anything on the server as root.
# Changing this script is therefore a deliberate, manual step.
#
# Input: exactly one full 40-char commit SHA.
#   - over SSH it arrives in $SSH_ORIGINAL_COMMAND (whatever the client asked to run; sshd
#     runs THIS script instead and only tells us what was asked)
#   - by hand (manual deploy or rollback):  sudo /opt/serumah/deploy.sh <sha>
#
# What it does: pull the image -> pin SERUMAH_TAG in .env -> recreate the container ->
# wait for Docker's healthcheck -> if it never gets healthy, put the previous tag back.
set -euo pipefail
umask 077

readonly APP_DIR="${SERUMAH_DIR:-/opt/serumah}" # override exists only for the test script
readonly IMAGE="ghcr.io/mfdaus47/serumah"
readonly SERVICE="serumah"
readonly HEALTH_TIMEOUT="${SERUMAH_HEALTH_TIMEOUT:-150}" # seconds; healthcheck interval is 30s
readonly KEEP_IMAGES=3 # besides current + previous, keep 2 more old builds for instant rollbacks

log() { printf '%s [deploy] %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "ERROR: $*"; exit 1; }

# If GitHub's runner disconnects mid-deploy, finish the job instead of dying halfway
# (a half-done deploy is worse than a finished one, and rollback still applies).
trap '' HUP

# 1. Validate input. Allow-list, not block-list: exactly 40 lowercase hex chars, nothing else.
#    The value is only ever used as data (a tag), never passed to eval or a shell.
sha="${SSH_ORIGINAL_COMMAND:-${1:-}}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || die "expected a 40-character commit SHA, got '${sha:0:60}'"

cd "$APP_DIR" || die "cannot cd to $APP_DIR"
[[ -f .env ]] || die "$APP_DIR/.env is missing"

# 2. One deploy at a time. Two pushes close together would otherwise race on .env.
exec 9>"$APP_DIR/.deploy.lock"
flock -w 600 9 || die "another deploy is still running"

current_tag() { sed -n 's/^SERUMAH_TAG=//p' .env | tail -n 1; }

# Rewrite .env with a new tag atomically: write a temp file next to it, then rename.
# A crash leaves the old file or the new one, never half of each. mktemp + umask 077 = mode 600.
set_tag() {
  local tag="$1" tmp
  tmp="$(mktemp "$APP_DIR/.env.XXXXXX")"
  if grep -q '^SERUMAH_TAG=' .env; then
    sed "s/^SERUMAH_TAG=.*/SERUMAH_TAG=$tag/" .env >"$tmp"
  else
    cat .env >"$tmp"
    printf 'SERUMAH_TAG=%s\n' "$tag" >>"$tmp"
  fi
  mv -f "$tmp" .env
}

# Docker's own healthcheck (Dockerfile HEALTHCHECK) decides. Also proves the port answers on the host.
wait_healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT)) id status
  while ((SECONDS < deadline)); do
    id="$(docker compose ps -q "$SERVICE")"
    status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$id" 2>/dev/null || echo missing)"
    case "$status" in
      healthy)
        curl -fsS --max-time 5 http://127.0.0.1:3000/api/health >/dev/null && return 0 ;;
      unhealthy) return 1 ;;
    esac
    sleep 3
  done
  return 1
}

previous="$(current_tag)"
log "requested $sha (running: ${previous:-unset})"

if [[ "$sha" == "$previous" ]] && wait_healthy; then
  log "already running and healthy; nothing to do"
  exit 0
fi

# 3. Pull BEFORE touching anything. If the image doesn't exist (yet), the live app is untouched.
docker pull --quiet "$IMAGE:$sha" >/dev/null || die "could not pull $IMAGE:$sha; nothing changed"

# 4. Switch and recreate. --no-build: the server never builds (that's CI's job, and it's heavy).
# If `up` itself fails (bad config, port taken), that goes to the rollback path too.
set_tag "$sha"
if docker compose up -d --no-build "$SERVICE" && wait_healthy; then
  log "healthy on $sha"
  # Tidy only OUR old images; keep a few for fast rollbacks. Never `docker image prune` here:
  # it would delete other projects' images on this shared server too.
  # `docker images` lists newest first; skip the newest few, remove the rest. Cleanup failing
  # must not fail a deploy that worked, hence the `|| true`.
  { docker images "$IMAGE" --format '{{.Tag}}' \
      | grep -Ev "^($sha|${previous:-none}|latest)$" \
      | tail -n +"$KEEP_IMAGES" \
      | while read -r old; do docker rmi "$IMAGE:$old" >/dev/null 2>&1 || true; done; } || true
  exit 0
fi

# 5. Roll back. The new build failed its healthcheck; the old one was fine a minute ago.
log "NOT healthy on $sha after ${HEALTH_TIMEOUT}s. Last container logs:"
docker compose logs --tail 30 "$SERVICE" || true
if [[ -n "$previous" ]]; then
  log "rolling back to $previous"
  set_tag "$previous"
  docker compose up -d --no-build "$SERVICE"
  if wait_healthy; then
    log "rolled back; $previous is healthy"
  else
    log "rollback ALSO unhealthy; check by hand"
  fi
else
  log "no previous tag recorded; cannot roll back automatically"
fi
exit 1
