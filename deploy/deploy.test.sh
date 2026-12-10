#!/usr/bin/env bash
# Tests deploy.sh without a server or Docker: fake `docker` and `curl` commands are put first
# on PATH, and FAKE_HEALTH says how the "new container" behaves. Run: bash deploy/deploy.test.sh
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/app"

OLD=1111111111111111111111111111111111111111
NEW=2222222222abcdefabcdefabcdefabcdef222222

cat >"$work/bin/docker" <<'FAKE'
#!/usr/bin/env bash
echo "docker $*" >>"$FAKE_LOG"
case "$1 $2" in
  "pull "*) [[ "$FAKE_PULL" == ok ]] ;;
  "compose ps") echo fakeid ;;
  "inspect "*)
    tag="$(sed -n 's/^SERUMAH_TAG=//p' "$SERUMAH_DIR/.env")"
    if [[ "$tag" == "$FAKE_BAD_TAG" ]]; then echo unhealthy; else echo healthy; fi ;;
  *) : ;;
esac
FAKE
printf '#!/bin/sh\nexit 0\n' >"$work/bin/curl"
chmod +x "$work/bin/docker" "$work/bin/curl"

export PATH="$work/bin:$PATH" SERUMAH_DIR="$work/app" FAKE_LOG="$work/log" SERUMAH_HEALTH_TIMEOUT=5

pass=0
fail() { echo "FAIL: $*"; exit 1; }
ok() { pass=$((pass + 1)); echo "ok - $*"; }
reset() { printf 'ACCESS_CODE=secret\nSERUMAH_TAG=%s\n' "$OLD" >"$work/app/.env"; : >"$FAKE_LOG"; }
tag() { sed -n 's/^SERUMAH_TAG=//p' "$work/app/.env"; }
run() { SSH_ORIGINAL_COMMAND="$1" bash "$here/deploy.sh" >"$work/out" 2>&1; }

# Bad input is rejected before anything is touched.
# shellcheck disable=SC2016 # '$(id)' is meant literally: an injection attempt that must be rejected
for bad in "" "$NEW"$'\n' "abc" "${NEW}x" "$NEW; rm -rf /" '$(id)' "${NEW^^}" "$NEW $NEW"; do
  reset; export FAKE_PULL=ok FAKE_BAD_TAG=none
  if run "$bad"; then fail "accepted bad input '$bad'"; fi
  [[ "$(tag)" == "$OLD" && ! -s "$FAKE_LOG" ]] || fail "touched state for bad input '$bad'"
done
ok "rejects malformed input without touching .env or docker"

# Happy path.
reset; export FAKE_PULL=ok FAKE_BAD_TAG=none
run "$NEW" || { cat "$work/out"; fail "good deploy failed"; }
[[ "$(tag)" == "$NEW" ]] || fail "tag not updated"
grep -q '^ACCESS_CODE=secret$' "$work/app/.env" || fail "other .env lines lost"
[[ "$(stat -c %a "$work/app/.env")" == 600 ]] || fail ".env is not mode 600"
ok "deploys a good build, keeps the rest of .env, keeps .env private"

# Image missing: nothing changes.
reset; export FAKE_PULL=fail FAKE_BAD_TAG=none
if run "$NEW"; then fail "succeeded without an image"; fi
[[ "$(tag)" == "$OLD" ]] || fail "tag changed although pull failed"
grep -q 'compose up' "$FAKE_LOG" && fail "recreated the container although pull failed"
ok "a failed pull leaves the running app alone"

# Unhealthy build: roll back.
reset; export FAKE_PULL=ok FAKE_BAD_TAG="$NEW"
if run "$NEW"; then fail "unhealthy deploy reported success"; fi
[[ "$(tag)" == "$OLD" ]] || fail "did not roll back"
grep -q 'rolled back' "$work/out" || fail "no rollback message"
ok "an unhealthy build is rolled back to the previous tag"

# Same SHA again: no-op.
reset; export FAKE_PULL=ok FAKE_BAD_TAG=none
run "$OLD" || fail "redeploy of running sha failed"
grep -q 'compose up' "$FAKE_LOG" && fail "recreated container for an unchanged sha"
ok "re-running the same SHA is a no-op"

echo "all $pass passed"
