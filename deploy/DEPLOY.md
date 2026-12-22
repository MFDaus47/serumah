# Automatic deploys from GitHub Actions

Every push to `main` runs: **test → build and push image `ghcr.io/mfdaus47/serumah:<sha>` → deploy that sha**.

```
GitHub Actions (deploy job)                         server
  ssh -i <deploy key> root@server "<sha>"  ───────▶  sshd sees the CI key, ignores the requested
                                                     command and runs /opt/serumah/deploy.sh,
                                                     which reads the sha from $SSH_ORIGINAL_COMMAND
                                                       1. sha must be exactly 40 hex chars
                                                       2. docker pull image:<sha>   (fail = no change)
                                                       3. SERUMAH_TAG=<sha> in .env, compose up -d
                                                       4. wait for Docker healthcheck "healthy"
                                                       5. not healthy? put the old sha back
```

## Why it is built this way

| Decision | Reason |
|---|---|
| Forced command (`command="..."` in `authorized_keys`) | If the CI key leaks, the thief can only ask to deploy an image that is already on ghcr.io. No shell, no file access. |
| `restrict` option | Turns off pty, port/agent/X11 forwarding, and any feature newer OpenSSH versions add. Safer than listing `no-pty,no-port-forwarding,...` by hand. |
| A root-owned copy at `/opt/serumah/deploy.sh` | CI can't change the script it runs. Updating it is a reviewed, manual step. |
| Pinned host key (`DEPLOY_KNOWN_HOSTS`) | `StrictHostKeyChecking=yes` refuses any server whose key isn't the one we saved, so a hijacked IP can't collect the deploy. |
| `production` environment limited to `main` | Its secrets aren't given to jobs from other branches or PRs. |
| `DEPLOY_ENABLED` variable | Kill switch: pause auto-deploys from the settings page, no code change. |
| Pull first, then switch, then health check, then rollback | The live app is only touched once the new image is on disk, and a bad build undoes itself. |
| `flock` | Two deploys can't edit `.env` at the same time. |

What it does **not** update: `docker-compose.yml` and the nginx site on the server. Those change rarely and
on purpose: `git -C /opt/serumah pull --ff-only`, then `docker compose up -d`.

## One-time setup

Order matters: the server must accept the key before GitHub tries to use it, and the
`DEPLOY_ENABLED` switch stays off until both sides are ready.

**1. Make the deploy key (your PC, PowerShell).** Press Enter twice for no passphrase: a CI job
can't type one. The forced command is what limits this key.

```powershell
ssh-keygen -t ed25519 -C serumah-ci-deploy -f "$HOME\.ssh\serumah_ci_deploy"
```

**2. Set up the server, from PowerShell on your PC (not from an SSH session).** `ssh root@<server ip> "..."` runs
the quoted part on the server: it pulls the new files, installs the script, adds the key and prints the known_hosts line.
If your prompt shows `root@...`, you are already on the server: type `exit` first.

```powershell
$pub = (Get-Content "$HOME\.ssh\serumah_ci_deploy.pub" -Raw).Trim()
ssh root@<server ip> "git -C /opt/serumah pull --ff-only && bash /opt/serumah/deploy/install-ci-deploy.sh '$pub' <server ip>"
```

**3. GitHub.** Repo **Settings > Environments > New environment** `production`.
Under *Deployment branches and tags* choose **Selected branches and tags** and add `main`.
Then add these **environment secrets**:

| Secret | Value |
|---|---|
| `DEPLOY_SSH_KEY` | the whole private key file: `Get-Content "$HOME\.ssh\serumah_ci_deploy" -Raw \| Set-Clipboard` |
| `DEPLOY_HOST` | the server IP (a secret so it's masked in this public repo's logs; Cloudflare hides it otherwise) |
| `DEPLOY_KNOWN_HOSTS` | the line printed by step 2 |

Then **Settings > Secrets and variables > Actions > Variables > New repository variable**: `DEPLOY_ENABLED` = `true`.

**4. Test.** **Actions > Docker image > Run workflow** on `main`. The deploy job log should end with `healthy on <sha>`.

**5. Delete the private key from your PC** (`Remove-Item "$HOME\.ssh\serumah_ci_deploy"`). GitHub has it; fewer copies, fewer leaks.
To rotate later: new key, re-run step 2, replace the secret, delete the old line from `/root/.ssh/authorized_keys`.

## By hand

```bash
sudo /opt/serumah/deploy.sh <full sha>      # deploy or roll back to any build on ghcr.io
grep SERUMAH_TAG /opt/serumah/.env          # what is running
```
