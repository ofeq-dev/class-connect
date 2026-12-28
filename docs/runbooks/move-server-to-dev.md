# Runbook: move Class Connect from the `Ubuntu` distro to `dev`

Both WSL distros are on the same PC (workhorse) and share one network, so only one of them can hold port 3000. Commands run in `dev` unless marked **[Ubuntu]** (`wsl.exe -d Ubuntu --cd /home/josh --exec bash -c '…'`).

Never shut `Ubuntu` down as part of this: other things still watch it. The old copy stays there stopped, disabled and complete, as the rollback.

**Done on 28 December 2026**, at 15:28, with 3 seconds offline. Section 5 is still the way back.

## What moves

| Part | Where, in both distros |
|---|---|
| App | `class-connect.service`, `/srv/class-connect/{releases,current}`, `/usr/bin/node` 22 |
| Data | `/var/lib/class-connect/app.db` (WAL mode: never copy the file on its own) and `files/` |
| Secrets | `/etc/class-connect.env` (root:josh 0640) |
| Backups | `class-connect-backup.timer`, to `/mnt/d/class-connect-backups` |
| Hang check | `class-connect-health.timer`, `/usr/local/sbin/class-connect-health` |
| Tunnel for `cc.ofeq.dev` | **[Ubuntu]** `cloudflared.service`; `dev`: `cloudflared-class-connect.service` |
| Tunnel for `cc1.ofeq.dev` | `cloudflared-cc1.service` (josh's user unit), `~/.cloudflared/` |
| Deploys | the GitHub runner in `~/actions-runner`, label `wsl` |

`dev` also has `cloudflared.service` and `cloudflared-workhorse.service`. They belong to other projects: don't touch them.

## 1. Set up `dev` (the live site is not affected)

1. Copy the live and the previous release to `/srv/class-connect/releases` (same OS and Node, so the native modules work as they are).
2. Install `/etc/class-connect.env`, the sudoers rule, the units in `deploy/`, and the tunnel token as `/etc/cloudflared/class-connect.token` (root, 0600). Enable nothing yet.
3. Unpack the runner in `~/actions-runner` with `deploy/runner-sandbox.conf` as its drop-in. Don't register it yet: two online runners with the label `wsl` would share the deploys.

## 2. Rehearse on port 3100

Use a copy made with SQLite's backup API, throwaway secrets and `LLM_ADAPTER=fake`, so copied jobs can't call the LLM. Check: `/healthz` shows the SHA, sign-in works, uploaded PDFs match their hashes, row counts match, a restart works, and a backup runs and restores. Do it inside the unit's sandbox too, and check the app can reach `https://openrouter.ai` from there. Run `scripts/deploy.sh` once inside the runner's sandbox, with `CC_ROOT` and the other `CC_*` paths pointing at throwaway folders.

Passed on 28 December 2026.

## 3. Cutover (about a minute offline)

Agree the time first. Not during a class, and not while a deploy is running (`gh run list -L 3`). Ask other sessions not to merge to `master`.

1. **[Ubuntu]** Stop the runner, the backup timer and the health timer.
2. **[Ubuntu]** Stop `class-connect.service`. The outage starts.
3. **[Ubuntu]** Take the final copy with the backup API; record row counts and file hashes.
4. Put the database and `files/` in `/var/lib/class-connect`; compare counts and hashes. Stop here and roll back if they differ.
5. Point `current` at the same release as **[Ubuntu]**, then `systemctl enable --now class-connect.service`. The outage ends: the old tunnels already reach the new app, because the network is shared.
6. **[Ubuntu]** Disable `class-connect.service` straight away, so that a distro restart can't start it again.
7. Start `cloudflared-class-connect.service` and `cloudflared-cc1.service`, wait until they are connected, then stop and disable the old ones. A tunnel can have two connectors, so this causes no outage.

   The old `cloudflared.service` also carries `ai.ofeq.dev` (`localhost:7000`). The route is part of the tunnel, so it keeps working from the new connector.
8. Enable the backup and health timers. Register the runner as `workhorse-dev` with the label `wsl` (a new name, so the old registration stays usable for a rollback), and start it.

## 4. Check

- `https://cc.ofeq.dev/healthz` and `https://cc1.ofeq.dev/healthz` show the SHA; the login page loads.
- `class-connect.service` runs in `dev` and is inactive in `Ubuntu`.
- One backup: `sudo systemctl start class-connect-backup.service`; the new file opens and its counts match.
- One deploy: re-run the last `deploy` job on GitHub. It must run on the new runner and end with `live: <sha>`. Also check that the log has no `restart command failed` and that `systemctl show class-connect -p ActiveEnterTimestamp` changed: a re-run of the live release goes green without a restart.

## 5. Roll back

Before step 5 of the cutover nothing has been written in `dev`: **[Ubuntu]** `sudo systemctl start class-connect.service` and its timers and runner.

After it, `dev` has the newer data:

1. Stop `class-connect.service`, the timers and the runner in `dev`.
2. Make a backup-API copy of `/var/lib/class-connect/app.db`, and copy it and `files/` to `Ubuntu`. There, move the old `app.db`, `-wal` and `-shm` aside first: an old WAL next to a new database corrupts it.
3. **[Ubuntu]** `sudo systemctl enable --now class-connect.service cloudflared.service class-connect-backup.timer class-connect-health.timer`, the runner, and `systemctl --user enable --now cloudflared-cc1.service`.
4. Stop and disable the two tunnel units in `dev`.

## Notes on the sandbox

The app, the backup and the runner run as josh, but can't see josh's home, the Windows drives (except D: for backups) or other processes. Three things that broke on the way, all handled in `deploy/`:

- `/mnt/wsl` must stay visible, or there is no DNS (`/etc/resolv.conf` points into it).
- With `PrivatePIDs`, `systemctl` works only over D-Bus: `SYSTEMCTL_FORCE_BUS=1` in the runner's drop-in, kept by the sudoers rule.
- With `PrivatePIDs`, Node must not be process 1, or it ignores the stop signal and each restart takes 90 seconds.

`deploy/setup-home-server.sh` does not install the health timer, the tunnel unit or the runner's drop-in. After a rebuild with it, install those by hand.
