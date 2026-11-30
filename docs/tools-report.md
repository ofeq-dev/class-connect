# Technical tools report

Which tools Class Connect uses, which alternatives were considered, and how each one was checked. The brief asks that every suggested tool be tested in real life, so each row says **how** it was checked:

- **Production**: it runs in the deployed app at `cc.ofeq.dev`, where the full demo was rehearsed successfully on real phones.
- **Measured**: checked by hand in the real setting (the classroom, a phone, the home server).
- **Tests**: exercised by the automated suite on every pull request (`npm run check:ci`).
- **Desk research**: read about in primary sources only, and then rejected or deferred. Nothing in the app depends on it.

The three research write-ups behind these choices, with their sources, are in [`research/`](research/):

| Research | Question | Ticket |
|---|---|---|
| [One-week stack](research/one-week-stack.md) | Hosting, real time, database and a trustworthy client IP for one developer in one week | [#3](https://github.com/ofeq-dev/class-connect/issues/3) |
| [Video summarisation](research/video-summarisation.md) | Turning a 90-minute recording into a summary with free tools only | [#2](https://github.com/ofeq-dev/class-connect/issues/2) |
| [Homework review](research/homework-review.md) | Deep review and comparison of Submissions with free models | [#4](https://github.com/ofeq-dev/class-connect/issues/4) |

## Attendance (the main feature)

| Tool | Role | Checked by | Result |
|---|---|---|---|
| QR code + the phone's camera app | A Student scans the projected code; opening the link is the Check-in, with no tap | Production, demo rehearsal on phones | Kept. |
| [`qrcode-generator`](https://www.npmjs.com/package/qrcode-generator) | Draws the QR code on the Projector and the Poll page | Production | Kept. |
| [`jsQR`](https://www.npmjs.com/package/jsqr) | In-app scanner on the Student landing page, for phones whose camera app doesn't open links | Production (added after the rehearsal) | Kept. Word links (three words such as `amber-otter-lamp`) are the fallback when no camera works. |
| Classroom-network check (IPv4 `/24`, IPv6 `/64`) | Tells a Student in the room from a forwarded link ([ADR 0001](adr/0001-qr-and-network-check-in-instead-of-photo-count.md)) | **Measured** in the classroom on 2026-11-25 ([#12](https://github.com/ofeq-dev/class-connect/issues/12)) | The campus Wi-Fi sends traffic out through several addresses in one `/24` (a phone got `.14`, a laptop `.15`), so an exact-IP match would fail and the `/24` match holds. No IPv6 on campus. Mobile data lands in a carrier `/16`, so it is correctly refused, and the Lecturer must open the window on the Wi-Fi ([#16](https://github.com/ofeq-dev/class-connect/issues/16)). |
| [ipify](https://www.ipify.org/) (`api4` / `api6`) | The Lecturer's browser reports its public IPv4 and IPv6 when the Check-in window opens | Production | Needed because Cloudflare serves every hostname over both families ([ADR 0003](adr/0003-home-server-behind-cloudflare-tunnel.md)). Kept. |
| [ExcelJS](https://github.com/exceljs/exceljs) | Builds the per-Course Attendance sheet (`.xlsx`) | Tests, rehearsal download | Kept. The live table in the console is the "online" sheet; the xlsx is the "offline" one. |
| Photo head count (any vision model) | The brief's example | Desk research | **Rejected** ([ADR 0001](adr/0001-qr-and-network-check-in-instead-of-photo-count.md)): a count gives a number, not names, and means processing photos of Students. |

## LLM features

| Tool | Role | Checked by | Result |
|---|---|---|---|
| [OpenRouter](https://openrouter.ai/) free models | Every LLM call goes through one gateway with a fallback list: `google/gemma-4-31b-it:free` → `nvidia/nemotron-3-ultra-550b-a55b:free` → `openrouter/free` | Production (the deployed app's default adapter); a real-LLM dry run on the 5-minute clip before class | Kept. Free models allow 50 requests a day, or 1000 after buying 10 credits (bought). Every call is counted in `llm_usage`, shown in the console. |
| `nvidia/nemotron-3.5-super-vl:free` with `structured_outputs` | One Review per Submission against 3–5 Criteria, as JSON | Production | Kept as the pinned Review model, tried before the fallback list. |
| `nvidia/nemotron-3.5-embed-1b:free` | Embeddings for Submission similarity, in one batched call | Production | Kept. Combined with winnowing fingerprints computed in the app. Pairwise LLM judging was rejected: 435 calls for 30 Students. |
| [`unpdf`](https://github.com/unjs/unpdf) | Extracts text from PDF Submissions in the app | Tests, seeded PDF Submission | Kept; avoids OpenRouter's billed PDF OCR. |
| Zoom VTT Transcript upload | Input to the Session summary | Production (fixtures in [`fixtures/transcripts/`](../fixtures/transcripts/)) | Kept. A 90-minute Transcript is about 16–26k tokens, so it is summarised in one call with no chunking. |
| Groq `whisper-large-v3-turbo` (free tier) | Speech-to-text for a recording with no Transcript | Desk research | **Deferred to v2.** Recommended path if added: ffmpeg.wasm to 16 kHz mono Opus (~13 MB for 90 minutes), then Groq. |
| In-browser Whisper (transformers.js, whisper.cpp WASM) | The same, on the Lecturer's laptop | Desk research | **Rejected**: 2–3× real time on CPU and 77–564 MB model downloads. |
| A scripted fake LLM (`LLM_ADAPTER=fake`) | Canned replies from [`fixtures/llm/`](../fixtures/llm/) so the demo can be rehearsed without spending requests | Tests, every rehearsal | Kept. Each fixture is validated against its task's schema at load. |

## Platform

| Tool | Role | Checked by | Result |
|---|---|---|---|
| Node 22 + [Hono](https://hono.dev/) | HTTP server and API | Production, tests | Kept. |
| SQLite ([`better-sqlite3`](https://github.com/WiseLibs/better-sqlite3)) + [Drizzle](https://orm.drizzle.team/) | One database file, additive migrations applied at startup | Production, tests (in-memory SQLite) | Kept. Backups use `db.backup()`, nightly and before every deploy. |
| Server-Sent Events | Live updates to the console, Projector and phones | Production; a phone left idle for two minutes in rehearsal | Kept. A heartbeat every ~25 s keeps Cloudflare from closing idle streams after ~100 s. |
| React 19 + Vite + TanStack Query | Student app, Lecturer console, Projector | Production, tests | Kept. |
| [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) on a home server | Public HTTPS at `cc.ofeq.dev`, trusted client IP from `CF-Connecting-IP` | Production ([ADR 0003](adr/0003-home-server-behind-cloudflare-tunnel.md)) | Kept. The app binds to `127.0.0.1`, so the tunnel is the only way in and the header can't be forged. |
| GitHub Actions + a self-hosted runner | CI on every PR; every merge to `master` deploys to the home server, with automatic rollback | Production | Kept. |
| Fly.io (one machine + volume) | The research's first choice of host | Desk research | **Rejected** for the home server: needs a card and a new pipeline, for no gain. |
| Cloudflare Workers + Durable Objects | Runner-up host | Desk research | **Rejected**: a less familiar model that splits the in-process job worker and event bus. |
| Supabase, Firebase, Convex, PocketBase | Hosted backends | Desk research | **Rejected**: each fails one requirement on its free tier (50 MB file cap and a spoofable IP recipe; Functions need a paid plan; undocumented client IP; pre-1.0). |

## Quality and process

| Tool | Role | Checked by | Result |
|---|---|---|---|
| [Vitest](https://vitest.dev/) | Module, infrastructure and end-to-end-through-HTTP tests | CI | Kept. See the [testing strategy](testing-strategy.md). |
| [Playwright](https://playwright.dev/) + [axe-core](https://github.com/dequelabs/axe-core) | Every route at 1440 px and 390 px: WCAG 2.2 A/AA, no horizontal overflow, keyboard behaviour of shared components | CI | Kept. |
| ESLint with two custom rules | Module boundaries (only a module's `index.ts` may be imported from outside it) and no raw SQL in tests | CI | Kept. |
| Claude Code and other AI agents | Research, prototypes, docs and implementation through pull requests; the developer makes every product decision and merges | The whole repository | Every decision is traceable to a ticket on the [wayfinder map](https://github.com/ofeq-dev/class-connect/issues/1). |
