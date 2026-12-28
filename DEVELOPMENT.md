# Development

Node 22.12 or newer.

```sh
npm install
npm run dev                   # Hono on :3000, Vite on :5173 (proxies /api and /healthz)
                              # First run: creates .env (LECTURER_ID_NUMBER 123456789) and fills
                              # in the secrets, printing the Lecturer password once. To choose one:
                              # npm run hash-password -- <pw> → LECTURER_PASSWORD_HASH
```

Open `http://localhost:5173/lecturer` and sign in with the Lecturer ID and password.

| Command | What it does |
|---|---|
| `npm run check` | Type check, lint (including the module-boundary and test-SQL rules), migration snapshot check, every test. |
| `npm run check:ci` | `check`, the production build, then `test:e2e`. CI runs it on each PR and push; run it before merging into `dev`. |
| `npm run test:e2e` | The Playwright suite against the built app (`npm run build` first; `npx playwright install chromium` once): axe (WCAG 2.2 A/AA), horizontal overflow and the page frame on every route at 1440px and 390px, plus the shared components' keyboard behaviour. It seeds its own throwaway database. Screens not yet redesigned are listed in `e2e/routes.spec.ts` with the issue that fixes them. |
| `npm test` | Vitest in watch mode. |
| `npm run build` | Front end to `dist/client`, server bundle to `dist/server`. |
| `npm start` | Runs the built server (migrations apply at startup, then it listens on `127.0.0.1`). |
| `npm run backup -- --kind nightly\|pre-deploy` | Consistent copy of `DATABASE_PATH` into `BACKUP_DIR` (default `/mnt/d/class-connect-backups`), pruned to 14 nightly and 5 pre-deploy. Needs `npm run build` first. |
| `npm run deploy -- <sha>` | Runs `scripts/deploy.sh <sha>` on the home server over `ssh wsl` (the manual fallback). |
| `npm run seed:demo -- --date <YYYY-MM-DD> --start <HH:MM> --end <HH:MM> [--replace]` | Builds the demo Courses in `DATABASE_PATH` through module operations, with the canned fake LLM (see Rehearsing the demo below). |
| `npm run db:generate -- --name <name>` | Generates a migration from the module schema files. Migrations are additive only. |
| `npm run db:rebase [-- <base>]` | After merging `dev` (or `<base>`) in: keeps its migrations, regenerates this branch's on top with the next free number, refuses if the SQL changed, and checks fresh and upgrade migration. Use it whenever two branches took the same migration number. |

## Where things go

- `src/server/<module>/`: one folder per module. Feature modules (Course, Attendance, Feedback, Summaries, Homework, Word links, Projector) and infrastructure (`clock`, `live-events`, `llm`, `jobs`, `files`, `db`). Each module's `index.ts` is its interface; a lint rule stops code outside a module importing anything else from it. A module's tables live in its `schema.ts`.
- `src/server/demo/`: the rehearsal fixtures behind `LLM_ADAPTER=fake` and `seed:demo`. The fixture files themselves (invented Transcripts, seeded Submissions, one canned-reply file per LLM task, each checked against its task's schema at load) are in `fixtures/`.
- `src/server/http/`: thin Hono routes that call module interfaces.
- `src/server/testing/`: `makeTestApp`, the fakes and the builders (`docs/testing-strategy.md`).
- `src/client/`: the React app. `styles.css` is the design system (tokens, pen marks, components) ported from `docs/design/reference.html`; `ui/` holds the shared components (dialog and confirm, fields and validation, time and date fields, menu, toast, page frame). Logical CSS properties only; a test enforces it. `live.ts` maps each Live events notice type to the queries it refetches; add an entry when the server gains a notice type (the type check enforces it).
- `src/shared/`: types both sides use.

Agents branch from `dev` and open PRs into `dev`.

Put `Closes #<ticket>` in the PR body. A merge into `dev` closes that ticket (the `close tickets on dev merge` workflow), which unblocks the tickets waiting on it.

## Deploy

Every push to `master` deploys (#19, ADR 0003). The `check` workflow runs `check` on a GitHub-hosted runner, then the `deploy` job runs on the self-hosted runner labelled `wsl` on the home server and calls `scripts/deploy.sh <sha>`:

1. clone the commit into `/srv/class-connect/releases/<sha>` (under a temporary name until it builds);
2. `npm ci`, `npm run check`, `npm run build` there;
3. pre-deploy backup (`dist/server/backup.js --kind pre-deploy`);
4. repoint `/srv/class-connect/current`, restart `class-connect.service`;
5. poll `https://cc.ofeq.dev/healthz` for ~30 s until it reports the SHA, else point back to the previous release, restart and fail the run.

A failure in steps 1–3 leaves the running release alone. The last 5 releases are kept. The database is never restored automatically; to restore one, run `scripts/deploy.sh --restore /mnt/d/class-connect-backups/<file>.db` on the box (or `npm run deploy -- --restore <file>` from the laptop). It stops the service, moves the current database aside as `app.db.before-restore-<time>`, copies the backup in and starts the service.

Paths, the service name, the health URL and the commands are overridable with `CC_*` variables (listed at the top of the script); `scripts/deploy.test.ts` uses them to run the script on a temp directory with fakes.

`deploy/` holds the systemd units: `class-connect.service`, the nightly `class-connect-backup.timer` + `.service`, the every-minute hang check `class-connect-health.*`, the tunnel `cloudflared-class-connect.service`, and `runner-sandbox.conf`, which limits what a deploy job can see. The server is the `dev` WSL distro on workhorse; the move there from `Ubuntu`, with the rollback, is in [the runbook](docs/runbooks/move-server-to-dev.md). Installing them, the runner, `/etc/class-connect.env` and the sudoers rule for `systemctl` is #23.

## Operating `cc.ofeq.dev`

The production instance runs on the author's home server. The generic self-hosting guide is in the [README](README.md#deploy-it-on-your-own-server); these are the specifics for this machine.

### Setting up the home server (`cc.ofeq.dev`)

The app runs on the home server behind the Cloudflare Tunnel at `cc.ofeq.dev` ([ADR 0003](docs/adr/0003-home-server-behind-cloudflare-tunnel.md)); every merge to `master` deploys there. To install it, or rebuild it later, run the wizard from a laptop checkout with `ssh wsl` and `gh` working:

```sh
deploy/setup-home-server.sh
```

It walks through each step: directories, the sudoers rule for restarts, `/etc/class-connect.env`, the systemd units, the GitHub runner and the tunnel route. It finishes with the acceptance checks from #23: a deploy, a rollback drill and a backup. It is safe to rerun. The values you enter include the Lecturer ID (`LECTURER_ID_NUMBER`), which the server requires and asks for at sign-in. An install from before it must add `LECTURER_ID_NUMBER` to `/etc/class-connect.env` (or rerun the wizard) before deploying this version, or the service won't start. The values are kept outside the repo in `~/.local/state/class-connect/server.env`. Backups cover the database only, not the uploaded files under `FILES_DIR`.

### Pausing and resuming the live site

The site was paused on 28 December 2026, until testing teachers get a link. While it is paused, `cc.ofeq.dev` answers with a Cloudflare error, and merges to `master` run the checks but don't deploy. The data, the settings and the releases stay where they are.

`cloudflared-class-connect.service` keeps running: `ai.ofeq.dev` uses the same tunnel.

To pause, in the `dev` distro:

```sh
gh variable set DEPLOY_PAUSED --body true -R ofeq-dev/class-connect
sudo systemctl disable --now actions.runner.ofeq-dev-class-connect.workhorse-dev.service class-connect-health.timer class-connect-backup.timer
sudo systemctl start class-connect-backup.service      # one last backup
sudo systemctl disable --now class-connect.service
systemctl --user disable --now cloudflared-cc1.service # cc1.ofeq.dev
```

To resume:

```sh
sudo systemctl enable --now class-connect.service class-connect-health.timer class-connect-backup.timer
sudo systemctl enable --now actions.runner.ofeq-dev-class-connect.workhorse-dev.service
systemctl --user enable --now cloudflared-cc1.service
gh variable delete DEPLOY_PAUSED -R ofeq-dev/class-connect
curl https://cc.ofeq.dev/healthz
```

Then deploy what was merged in the meantime: `bash scripts/deploy.sh <sha of master>`.

GitHub removes a self-hosted runner that has been offline for 14 days. If the runner doesn't come online, register it again in `~/actions-runner`: `./config.sh remove --local`, then `./config.sh --url https://github.com/ofeq-dev/class-connect --name workhorse-dev --labels wsl --token <token>`, with a token from the repo's Settings → Actions → Runners → New runner, and restart its service.

### Rehearsing the demo on `cc.ofeq.dev`

The full plan is [Rehearsing the live demo](docs/testing-strategy.md#rehearsing-the-live-demo). In short, on the home server, from `/srv/class-connect/current`:

1. Set `LLM_ADAPTER=fake` in `/etc/class-connect.env` and restart the service. Every LLM task now answers from the canned replies in [`fixtures/`](fixtures/) after `FAKE_LLM_DELAY_MS` (1500 ms), still counting in `llm_usage`.
2. Seed the demo Courses for the day you rehearse (re-enacted history never runs ahead of now, so Assignment 2 is only due, and the review run only possible, once its date has passed):
   `DATABASE_PATH=/var/lib/class-connect/app.db FILES_DIR=/var/lib/class-connect/files npx tsx --env-file=/etc/class-connect.env scripts/seed-demo.ts --date <YYYY-MM-DD> --start <HH:MM> --end <HH:MM> --replace`
   There is no `.env` on the server: the two paths are the service's own (`deploy/class-connect.service`), and the env file supplies the Lecturer settings. Without the paths the seed writes a new `./class-connect.db` in the release folder that the app never reads; it ends by printing the database it used, so check that line says `/var/lib/class-connect/app.db`.
   It builds "Software Engineering (demo)", where the demo runs (the demo Session and a lab after it today, so the Course page shows two today cards, plus two upcoming Sessions), and two lighter demo Courses with a Session each today; all translate summaries into en, he, ar and ru. It prints the Lecturer ID to sign in with (`LECTURER_ID_NUMBER`; set it to `123456789` for the demo), the demo Session's QR link and the demo IDs that have a Submission. `--replace` deletes the old demo Courses and everything they own (their Rosters and Claims, Sessions, attendance, Comments, Polls, summaries, Assignments, Submissions, their jobs and their files in `FILES_DIR`), including any copies an older seed renamed "… (replaced …)"; other Courses are never touched. The old ones are deleted before the new ones are built, so if the seed then fails there are no demo Courses until it is run again. Without `--replace` the seed refuses to run over any of them.
3. Walk the demo script on an iPhone, an Android phone and the laptop (testing strategy, step 2): claim and check in, a Pending check-in and Network approval, a quick reaction, the "How is the pace so far?" Poll, generate and publish the clip's summary and switch language, a review run, Share reviews, a Help request and Match now, the Attendance sheet, and a phone left idle for two minutes.
4. The day before class: one real-LLM dry run (`LLM_ADAPTER=openrouter`) on the 5-minute clip and a small review run.
5. On the day: reseed with the demo's date and times and `--replace`, switch back to `LLM_ADAPTER=openrouter`, check the `llm_usage` count in the console and that the nightly backup ran.
