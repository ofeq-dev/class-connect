<img src="assets/icon.svg" width="64" height="64" alt="">

# Class Connect

**Simple, phone-first, LLM-ready teaching tools for a live class.**

Students scan a QR code with their phone's camera and they're checked in: no app to install, no account, no password. The Lecturer watches attendance fill in live and downloads it as a spreadsheet. During class, Students send Comments and answer quick Polls from the same phone. After class, an LLM turns the Session's Zoom Transcript into a summary, and reviews homework against the Assignment's Criteria, comparing it with the rest of the class.

Live instance: [`cc.ofeq.dev`](https://cc.ofeq.dev) · Built for *Ex2: Vibe Coding & Deep Designing: Web-based Teaching Tool*.

- [The problem](#the-problem)
- [What Class Connect does](#what-class-connect-does)
- [Assignment deliverables](#assignment-deliverables)
- [Run it locally in five minutes](#run-it-locally-in-five-minutes)
- [Run your own classroom demo](#run-your-own-classroom-demo)
- [Deploy it on your own server](#deploy-it-on-your-own-server)
- [How to use it](#how-to-use-it)
- [Configuration](#configuration)
- [Tech stack and repository layout](#tech-stack-and-repository-layout)
- [License](#license)

## The problem

The online teaching tools in use today aren't "doing it". They are heavy, split one course across several products, and aren't built for LLMs. A Lecturer who wants to know who came, what the room didn't follow, what a lecture covered and how an assignment went has to piece the answers together by hand.

The brief asks for **better, simpler, LLM-ready** tools that work in a real classroom, with a **simple web app on the Students' phones**:

1. **Attendance** that Students mark automatically or as simply as possible, that the Lecturer can check efficiently, and that comes out as an online and offline spreadsheet. *This is the main feature.*
2. **Comments and suggestions** from Students, in real time or afterwards.
3. **On-the-spot (KISS) Polls** on the current material.
4. An **ML summary** of the recorded lecture.
5. A **deep LLM review of homework**, including comparison with other Students' work.

Out of scope by the brief: integration with Moodle, Zoom or Google Classroom, and personal data beyond what the class needs.

The full problem statement and scope are in [`docs/README.md`](docs/README.md).

## What Class Connect does

| Brief feature | How Class Connect does it |
|---|---|
| **Attendance + spreadsheet** | The Projector shows a QR code. Scanning it **is** the Check-in: the first scan Claims the Student's name on the Roster and binds the phone; every scan after that counts at once. A network check (same IPv4 `/24` as the Lecturer) tells a Student in the room from one who got a forwarded link; those wait as Pending until the Lecturer approves their network with one tap. The console shows attendance live, the Lecturer can mark anyone by hand, and **Download attendance sheet** gives an `.xlsx` of every Student against every Session. |
| **Comments** | Named or anonymous Comments on General, a Session or a named Topic ("Assignment 2"), any time; one-tap reactions during class ("Too fast", "I'm lost"…). The Lecturer pins, addresses or ignores them. |
| **Polls** | Two to six options, opened in one tap, shown on the Projector with its own QR code. Results go to the phones when the Poll closes, or stay private. |
| **Lecture summary** | Upload the Zoom `.vtt` Transcript; an LLM drafts an overview, timestamped outline, key points and review questions. The Lecturer edits, publishes and translates it (en, he, ar, ru). |
| **Homework review** | Each Submission (text or PDF) gets a Review against the Assignment's 3–5 Criteria. The Lecturer sees similar Submissions; Students see anonymised class results, and can ask for a **Help match** with a classmate who got a Criterion they missed. |

Two deliberate departures from the brief's examples, each with a decision record: **no photo head count** (a count gives a number, not names; [ADR 0001](docs/adr/0001-qr-and-network-check-in-instead-of-photo-count.md)) and **no Student accounts** ([ADR 0002](docs/adr/0002-no-student-accounts-roster-claim-and-device-binding.md)).

## Assignment deliverables

Every item on the assignment's to-do list, and where to find it:

| # | To do | Where |
|---|---|---|
| 1 | Repository, problem and scope in the README | This README, [problem and scope](docs/README.md) |
| 2 | Submit via the form | Submitted with this repository's link |
| 3 | Technical tools report, tested in real life | [Tools report](docs/tools-report.md), with the [research](docs/research/) behind it and the [classroom Wi-Fi measurement](https://github.com/ofeq-dev/class-connect/issues/12) |
| 4 | Statement of Work | [SoW](docs/statement-of-work.md) |
| 5 | Software Requirements Specification | [SRS](docs/srs.md) |
| 6 | Main use cases (client stories) | [Use cases](docs/use-cases.md) |
| 7 | Main software components | [Components](docs/components.md) |
| 8 | Low-level class and sequence diagrams | [Class diagram](docs/diagrams/class-diagram.md), [sequence diagrams](docs/diagrams/sequence-diagrams.md) |
| 9 | Testing strategy, addressing the classes in 8 | [Testing strategy](docs/testing-strategy.md) |
| 10 | Implement a demo (KISS) web application | This repository: [`src/`](src/), deployed at [`cc.ofeq.dev`](https://cc.ofeq.dev) |
| 11 | Demo in class | Rehearsed successfully on production; the live demo is still to come. [Demo script](#the-demo-script), [rehearsal plan](docs/testing-strategy.md#rehearsing-the-live-demo) |
| 12 | Conclusion and short description of the results | [Results and conclusion](docs/results.md) |

Also: the project vocabulary in [`GLOSSARY.md`](GLOSSARY.md) (every capitalised term in the app and the docs means exactly what it says there), decision records in [`docs/adr/`](docs/adr/), and every design decision traceable to a ticket on the [wayfinder map](https://github.com/ofeq-dev/class-connect/issues/1).

## Run it locally in five minutes

You need **Node 22.12 or newer** and git. Nothing else: the database is a SQLite file, and the fake LLM answers from canned replies, so no API key is needed.

```sh
git clone https://github.com/ofeq-dev/class-connect.git
cd class-connect
npm install
```

The first `npm run dev` creates `.env` from `.env.example` and fills in the two secrets, printing a generated Lecturer password once (`npm run setup` does just that step; set your own with `npm run hash-password -- '<password>'` into `LECTURER_PASSWORD_HASH`).

Seed the demo Courses for today, starting now (times are 24-hour, in `APP_TIME_ZONE`):

```sh
npm run seed:demo -- --date $(date +%F) --start $(date +%H:%M) --end 23:59
```

The seed prints the Lecturer ID to sign in with (`123456789` from `.env.example`), the demo Session's QR link, and the Student IDs that have homework to review.

Then either run the development servers:

```sh
npm run dev        # API on :3000, Vite on :5173
```

and open <http://localhost:5173/lecturer>, or build and run it the way production does:

```sh
npm run build
npm start          # serves everything on http://127.0.0.1:3000
```

and open <http://localhost:3000/lecturer>. Sign in with the Lecturer ID and the password `.env` was set up with.

To try the Student side on the same computer, open the Session's QR link (or `/` and type the three-word Word link) in a private window and claim one of the seeded Student IDs (1001–1040). To use real phones, read on.

> If `npm install` fails building `better-sqlite3`, install a C++ toolchain (`build-essential` and `python3` on Debian/Ubuntu, Xcode command line tools on macOS) and try again.

## Run your own classroom demo

Phones need to reach the app over **HTTPS** (for the camera-based scanner), and the server needs each phone's real public IP (for the network check). The app reads that IP from Cloudflare's `CF-Connecting-IP` header and only listens on `127.0.0.1`, so the supported way in is a **Cloudflare Tunnel**. A free *quick tunnel* needs no Cloudflare account and no domain:

1. Build and start the app as above (`npm run build && npm start`).
2. Install [`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) and run:

   ```sh
   cloudflared tunnel --url http://localhost:3000
   ```

   It prints a public address such as `https://some-random-words.trycloudflare.com`. Use that address for everything from now on, on the laptop too, so the QR codes point to it.
3. Seed for the time of your demo (rerun with `--replace` to start fresh; it only ever deletes the demo Courses):

   ```sh
   npm run seed:demo -- --date 2026-12-07 --start 10:00 --end 11:30 --replace
   ```

4. Before class, while the app is running in rehearsal mode (`LLM_ADAPTER=fake`), walk the [demo script](#the-demo-script) once on your own phone.
5. For real LLM output, set `LLM_ADAPTER=openrouter` and `OPENROUTER_API_KEY` (a free [OpenRouter](https://openrouter.ai/keys) key; buying 10 credits raises the free models' limit from 50 to 1000 requests a day) and restart. The seeded Courses still work: only new summaries and reviews call the LLM.

**In the room, open the Check-in window from the laptop while it is on the classroom Wi-Fi, not a phone hotspot.** The network the Lecturer is on when the window opens becomes the Classroom network; phones on mobile data then show up as Pending, which is a good thing to demo (approve their network with one tap).

A quick tunnel's address changes every time `cloudflared` starts, so keep it running for the whole demo. For a fixed address, use a named tunnel on your own domain (next section).

### The demo script

About ten minutes, with the Lecturer laptop on the projector and the audience's phones:

1. **Sign in** at `/lecturer`, open **Software Engineering (demo)** and click **Start Session** on today's card. It opens the Check-in window and the Projector window; drag that to the projector.
2. **Check in**: the audience scans the QR code with their camera app and picks their name (any unclaimed demo Student). The count on the Projector and the console's attendance list update live. Anyone on mobile data appears as Pending: **Approve network**.
3. **Comment**: a Student taps a quick reaction or sends a Comment; it lands in the console's inbox at once.
4. **Poll**: **Open now** on the "How is the pace so far?" Poll; it replaces the QR code on the Projector and phones vote. **Close poll**, then **Share results** to put them on the phones.
5. **Summary**: on a past Session, open its summary, generate a draft from the Transcript, edit a line, **Publish version**, then switch the language.
6. **Homework**: open Assignment 2, **Start review run**, mark a Review checked, **Share reviews**. On a phone claimed as one of the Students with a Submission (the seed lists them), open the Review and **Ask for help** on a Criterion; back in the console, **Match now**.
7. **Attendance sheet**: **End Session**, then **Download attendance sheet** from the Course menu and open it.

The full rehearsal checklist, including what to check the day before, is in the [testing strategy](docs/testing-strategy.md#rehearsing-the-live-demo).

## Deploy it on your own server

Any always-on Linux machine with Node 22.12+ works: a home server, a VPS or a spare laptop. The production setup at `cc.ofeq.dev` is one Node process, one SQLite file and a named Cloudflare Tunnel ([ADR 0003](docs/adr/0003-home-server-behind-cloudflare-tunnel.md)).

1. **Build a release.**

   ```sh
   sudo mkdir -p /srv/class-connect /var/lib/class-connect && sudo chown "$USER" /srv/class-connect /var/lib/class-connect
   git clone https://github.com/ofeq-dev/class-connect.git /srv/class-connect/current
   cd /srv/class-connect/current && npm ci && npm run build
   ```

2. **Write the settings** to `/etc/class-connect.env` (readable by the service user only; see [Configuration](#configuration)):

   ```sh
   LECTURER_ID_NUMBER=123456789
   LECTURER_NAME=Dr. Your Name
   LECTURER_PASSWORD_HASH=...      # npm run hash-password -- '<password>'
   COOKIE_SECRET=...               # openssl rand -hex 32
   LLM_ADAPTER=openrouter
   OPENROUTER_API_KEY=sk-or-...
   APP_TIME_ZONE=Europe/London     # your class's time zone
   ```

3. **Run it as a service.** Copy [`deploy/class-connect.service`](deploy/class-connect.service) to `/etc/systemd/system/`, change `User=` to your user (and the node path if it isn't `/usr/bin/node`), then:

   ```sh
   sudo systemctl daemon-reload && sudo systemctl enable --now class-connect.service
   curl http://127.0.0.1:3000/healthz      # {"sha":"…","migration":"…"}
   ```

   Migrations apply at startup. The unit keeps the database and uploads in `/var/lib/class-connect`.

4. **Put it on the internet with a named Cloudflare Tunnel** (free; needs a domain on Cloudflare). Follow Cloudflare's [create a tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/get-started/create-remote-tunnel/) guide and route a hostname such as `class.example.com` to `http://localhost:3000`. Don't expose port 3000 any other way: the network check trusts `CF-Connecting-IP`, which is only safe when Cloudflare is the only way in.

5. **Back up** nightly with [`deploy/class-connect-backup.timer`](deploy/class-connect-backup.timer) and its `.service`: change `User=`, `BACKUP_DIR` and `RequiresMountsFor=` in the `.service` to suit your machine. Backups cover the database, not the uploaded files in `FILES_DIR`.

6. **Update** with `git pull && npm ci && npm run build && sudo systemctl restart class-connect`. Migrations are additive, so the previous release still runs against a newer database if you roll back.

The repository's own pipeline goes further: every merge to `master` is built and checked on the server by a self-hosted GitHub Actions runner, switched in atomically and rolled back if `/healthz` doesn't report the new commit. [`DEVELOPMENT.md`](DEVELOPMENT.md#deploy) describes it, and [`deploy/setup-home-server.sh`](deploy/setup-home-server.sh) is the interactive wizard that installed it on the author's machine (it assumes `ssh wsl` reaches the server; read it before adapting it).

## How to use it

### As the Lecturer (laptop)

1. **Create a Course** at `/lecturer`, add its Sessions (date, start, end), and **import the Roster** from a CSV of names and student IDs (either column order; a header row is optional). Students can also be added by hand.
2. **In class**, click **Start Session** on today's card. It opens the Check-in window and the Projector window, which follows what you do: the QR code during Check-in, the current Poll, or a blank screen. (**Prepare** opens the Session without starting it.)
3. Watch **attendance** fill in. **Approve network** for Pending Students who are in the room, mark anyone present or absent by hand, or reset a Claim if a Student changed phones.
4. Read **Comments** as they arrive; pin, address or ignore them.
5. Run a **Poll**: write the question and options, **Open now**, **Close poll**, and **Share results** if the phones should see them.
6. **End Session** closes Check-in and any open Poll and clears the Projector.
7. **After class**: upload the Zoom Transcript to get a draft **Session summary**, edit and publish it. Create an **Assignment** with its Criteria, collect Submissions, **Start review run**, check the Reviews, **Share reviews**, and **Match now** to pair Help requests.
8. **Download attendance sheet** from the Course menu at any time: one `.xlsx` with every Student against every Session.

### As a Student (phone)

1. Scan the QR code on the screen with the camera app (or open the site and type the three words under the code).
2. The first time, pick your name from the list. That's your account: the phone remembers you, and there's no password.
3. You're checked in. From the same page you can send a Comment (anonymously if you like), tap a quick reaction ("Too fast", "I'm lost"…), and vote in the open Poll.
4. Later, read the Session's published summary in your language, see your homework Review, and **Ask for help** on a Criterion you missed.

## Configuration

All settings are environment variables, read from `.env` in development and from `/etc/class-connect.env` by the systemd unit. [`.env.example`](.env.example) has the defaults.

| Variable | Required | Default | What it does |
|---|---|---|---|
| `LECTURER_ID_NUMBER` | yes | | The ID the Lecturer signs in with. |
| `LECTURER_PASSWORD_HASH` | yes | | The Admin's starting password, from `npm run hash-password -- '<password>'`. Once it's changed in the app this one no longer works; put a new hash here to get back in. |
| `COOKIE_SECRET` | yes | | Any long random string; signs the sign-in cookie. |
| `LECTURER_NAME` | | `Lecturer` | Shown in the console and to Students. |
| `PORT` | | `3000` | The server listens on `127.0.0.1:PORT`. |
| `DATABASE_PATH` | | `./class-connect.db` | The SQLite file. |
| `FILES_DIR` | | `./files` | Uploaded Transcripts and Submissions. |
| `APP_TIME_ZONE` | | `Asia/Jerusalem` | The class's time zone, for Session times and midnight closes. |
| `LLM_ADAPTER` | | `openrouter` | `openrouter`, or `fake` for canned replies (rehearsal, no key needed). `.env.example` sets `fake`. |
| `OPENROUTER_API_KEY` | for `openrouter` | | Your OpenRouter key. Without it, LLM jobs fail with a retryable error. |
| `LLM_MODELS` | | free fallback list | Comma-separated model IDs for summaries and translations, tried in order. |
| `LLM_REVIEW_MODEL` | | `nvidia/nemotron-3.5-super-vl:free` | The structured-output model tried first for Reviews. |
| `LLM_EMBEDDING_MODEL` | | `nvidia/nemotron-3.5-embed-1b:free` | The embedding model for homework similarity. |
| `FAKE_LLM_DELAY_MS` | | `1500` | How long the fake LLM pretends to think. |
| `BACKUP_DIR` | | `/mnt/d/class-connect-backups` | Where `npm run backup` writes. |

## Tech stack and repository layout

Node 22 · [Hono](https://hono.dev/) · SQLite with [Drizzle](https://orm.drizzle.team/) · Server-Sent Events · React 19 + Vite · [OpenRouter](https://openrouter.ai/) free models · Vitest · Playwright + axe · Cloudflare Tunnel. Why each was chosen, and what was tried and rejected, is in the [tools report](docs/tools-report.md).

```
src/server/      one folder per module (course, attendance, feedback, summaries, homework, …),
                 each with an index.ts interface and its own schema; http/ holds the routes
src/client/      the React app: student/, lecturer/, projector/, and the design system
src/shared/      types both sides use
drizzle/         additive SQL migrations, applied at startup
fixtures/        demo Transcripts, Submissions and the fake LLM's canned replies
scripts/         seed-demo, hash-password, deploy, backup helpers
deploy/          systemd units and the home-server setup wizard
e2e/             Playwright suites (accessibility, layout, keyboard)
docs/            the assignment's documents, research, ADRs and diagrams
```

Contributing, the test commands and the deploy pipeline are in [`DEVELOPMENT.md`](DEVELOPMENT.md). Run `npm run check` (types, lint, migrations, tests) before opening a pull request.

## License

[MIT](LICENSE).
