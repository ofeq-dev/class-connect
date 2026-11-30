# Results and conclusion

## What was built

Class Connect covers all five features in the brief, in the priority order the brief sets:

| Brief feature | Result |
|---|---|
| **Attendance + spreadsheet** (main feature) | Done and polished. A Student scans the projected QR code with the phone's camera, or types its three-word Word link; the first scan Claims their Roster entry and binds the phone, and every scan after that is a one-step Check-in. The Lecturer watches attendance fill in live, approves a whole network with one tap when Students arrive from an unexpected one, can Manual mark anyone, and downloads the Course's Attendance sheet as `.xlsx` (every Roster entry against every Session). |
| **Comments and suggestions** | Done. Named or anonymous Comments on a Topic (General, a Session, or a named item such as "Assignment 2"), during or after class, plus one-tap quick reactions. The Lecturer pins, addresses or ignores them. |
| **On-the-spot Polls** | Done. Single-choice, 2–6 options, one open at a time, shown on the Projector with its own QR code; results reach the phones when the Poll closes (or can be kept private). |
| **ML summary of a recording** | Done from a Zoom `.vtt` / `.txt` Transcript: overview, timestamped outline, key points and review questions, which the Lecturer edits, publishes and has translated (en, he, ar, ru). Transcribing a raw recording is v2. |
| **Deep homework review with comparison** | Done. One structured Review per Submission against the Assignment's Criteria; similarity between Submissions for the Lecturer only; anonymised class aggregates for Students; double-blind Help matches pairing a Student who needs help on a Criterion with a classmate who got it. |

All of it runs on free tools: free OpenRouter models (10 credits bought to raise the limit to 1000 requests a day), a home server and a free Cloudflare Tunnel.

## Status of the demo

The full demo script was rehearsed successfully on the production instance with real phones; the fixes it prompted are in the last commits before the demo. The live demo in class has not happened yet, and its outcome will be added here.

## How it was made

The assignment was treated as a design challenge first. Before any feature code, every open question became a ticket on the [wayfinder map](https://github.com/ofeq-dev/class-connect/issues/1): three research tickets (the [tools report](tools-report.md)), a measurement in the real classroom, and design tickets for each feature. Their decisions became the doc set: the [SoW](statement-of-work.md), [SRS](srs.md), [use cases](use-cases.md), [components](components.md), [class](diagrams/class-diagram.md) and [sequence](diagrams/sequence-diagrams.md) diagrams, the [testing strategy](testing-strategy.md), three [ADRs](adr/) and a [glossary](../GLOSSARY.md) that every screen uses word for word.

The implementation was then "composed" by AI coding agents (Claude Code), one ticket per pull request into `dev`, reviewed and merged by the developer, with open-source modules wherever one fit (Hono, SQLite, Drizzle, React, ExcelJS, jsQR, unpdf). A design-system pass and a UX overhaul followed a first rehearsal.

By the numbers: about 55 tickets, 20 additive database migrations, 55 unit and integration test files plus 7 Playwright browser suites (accessibility, layout at phone and laptop widths, keyboard behaviour), and continuous deployment with automatic rollback.

## What we learned

- **Designing first paid off.** Writing the glossary and the module interfaces before code meant the agents produced code that matched the docs, and the docs stayed true as the code changed.
- **Measure the real environment early.** The classroom Wi-Fi gives a phone and a laptop *different* public addresses. An exact-IP check would have failed in class; one hour in the room turned that into the `/24` rule and the one-tap Network approval.
- **Replace the brief's example when it doesn't serve the goal.** A photo head count gives a number, not names. A QR scan plus a network check gives named, per-Student attendance with no ML and no photos of Students ([ADR 0001](adr/0001-qr-and-network-check-in-instead-of-photo-count.md)).
- **No accounts is the simplest account.** Students never sign up or type a password: their first scan claims their name on the Roster and binds the phone ([ADR 0002](adr/0002-no-student-accounts-roster-claim-and-device-binding.md)).
- **Free LLMs are good enough, but not reliable enough to demo live without a net.** A fallback list of models, per-task timeouts, a scripted fake adapter for rehearsals and a summary prepared before class keep the demo safe.
- **Rehearse on real phones.** The rehearsal succeeded, and it still produced a round of fixes (an in-app QR scanner for phones whose camera doesn't open links, an End Session button, a clearer Projector flow) that no automated test would have found.

## Known gaps

Accepted and recorded in the [SoW risks](statement-of-work.md#9-risks): an absent Student can pre-claim on a friend's phone; a Lecturer who opens the window on mobile data makes a carrier block the Classroom network; uploaded files are not backed up; and there is no fallback host. The v2 list is in the [scope](README.md#out-of-scope) and the [open issues](https://github.com/ofeq-dev/class-connect/issues).
