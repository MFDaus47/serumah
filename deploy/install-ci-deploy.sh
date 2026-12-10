#!/usr/bin/env bash
# ONE-TIME server setup for deploys from GitHub Actions. Run as root on the server, by hand:
#   bash /opt/serumah/deploy/install-ci-deploy.sh '<contents of serumah_ci_deploy.pub>' <server ip>
#
# It only touches serumah's own files and root's authorized_keys. Safe to run again (idempotent):
# re-running it is also how you install a newer deploy.sh after reviewing the change.
set -euo pipefail

pub="${1:-}"
host="${2:-}"
readonly APP_DIR=/opt/serumah
readonly AUTH_KEYS=/root/.ssh/authorized_keys

# Only an ed25519 public key, nothing that could smuggle extra authorized_keys options in.
[[ "$pub" =~ ^ssh-ed25519\ [A-Za-z0-9+/]+=*(\ [A-Za-z0-9._@-]+)?$ ]] \
  || { echo "first argument must be the ssh-ed25519 public key line" >&2; exit 1; }
[[ -n "$host" ]] || { echo "second argument must be the server's public IP" >&2; exit 1; }
[[ -f "$APP_DIR/.env" ]] || { echo "$APP_DIR/.env missing; is serumah installed?" >&2; exit 1; }

# 1. Install a root-owned COPY of the deploy script. The forced command runs this copy,
#    so a later `git pull` (or a push to main) can't change what CI is allowed to run as root.
install -o root -g root -m 0700 "$APP_DIR/deploy/deploy.sh" "$APP_DIR/deploy.sh"
echo "installed $APP_DIR/deploy.sh"

# 2. Authorize the CI key, locked to that script.
#    restrict = no shell/pty, no port/agent/X11 forwarding, plus anything newer OpenSSH adds later.
#    command= = whatever the client asks to run, sshd runs deploy.sh instead.
line="restrict,command=\"$APP_DIR/deploy.sh\" $pub"
key_body="$(cut -d' ' -f2 <<<"$pub")"
install -d -m 0700 /root/.ssh
touch "$AUTH_KEYS" && chmod 600 "$AUTH_KEYS"
if grep -qF "$key_body" "$AUTH_KEYS"; then
  echo "CI key already in $AUTH_KEYS (left as is)"
else
  printf '%s\n' "$line" >>"$AUTH_KEYS"
  echo "added CI key to $AUTH_KEYS"
fi

# 3. Print the line for the DEPLOY_KNOWN_HOSTS secret. It comes from the server's own file,
#    over the SSH session you already trust, rather than ssh-keyscan over the internet (which
#    would believe whoever answered).
echo
echo "----- DEPLOY_KNOWN_HOSTS (copy the line below) -----"
printf '%s %s\n' "$host" "$(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)"
