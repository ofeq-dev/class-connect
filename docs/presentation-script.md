# Presentation script

Five minutes, eleven slides, one drawing. The deck at
[`/presentation`](../src/client/public/presentation/index.html) is a map of the architecture, and the camera follows
**one tap** through it: from David's phone, into the server, to the Lecturer's screen. David is an invented Student from
the demo seed (ID 1001). The same words are in the deck's script window. **[click]** means press → once.

## It's live

The class takes part on their own phones, and the dots on the drawing are their real Check-ins, Comments and Votes:

| Slide | What the class does | What the deck does |
|---|---|---|
| 2 | Scans the QR code and picks a number | A seat fills in for each phone |
| 3 | Presses **Comment** at the bottom, then **I'm lost** | Each tap crosses the drawing, and the count goes up |
| 6 | Votes | Opens the Poll on every phone when you arrive; your click closes it and shares the results |

This needs two things in the browser that shows the deck: you're signed in as the Lecturer, and a Session is started.
The corner then says **Live**. Otherwise it says **Simulation**, and a made-up class plays the same scenes (click a
phone on slide 3 or an answer on slide 6). It switches to Live by itself within a few seconds of Start Session.

The wall shows how many are lost, never who: a Comment's dot leaves from a random seat.

After the scan and the number, the same page turns into the app: Today, with Polls, Comment and My comments along the
bottom. Slide 3 shows those screens, so the class knows where to press.

## Before you start

1. On the server, seed the demo for the day (`seed:demo … --replace`, see
   [Rehearsing the demo](../DEVELOPMENT.md#rehearsing-the-demo-on-ccofeqdev)). A seed from before this deck still calls
   Student 1001 Dana, so seed again after deploying it.
2. Laptop and your phone on the classroom Wi-Fi. A phone on mobile data shows up as Pending (a yellow seat).
3. Sign in at `cc.ofeq.dev/lecturer`, open **Software Engineering (demo)** and press **Start Session**. Close the
   Projector window it opens; the deck has the QR code in it.
4. In the same browser, open `cc.ofeq.dev/presentation`. Check that the corner says **Live**.
5. Press **S** for the script in its own window, **F** for full screen, **T** to restart the clock.

Seed again after a rehearsal, so every number from 1001 to 1040 is free and the counts start at zero.

## The script

### 1 · Title (0:10)

This is Class Connect. You all built this project too, so I'll skip the brief and show you what's inside ours, by following one tap.

### 2 · You're in it (0:35)

First, I need you. Scan this with your normal camera and pick any number from 1001 to 1040. If it's taken, pick another.

*Scan it yourself too. 1001 is David.*

Every seat that fills in is one of your phones. That's attendance. Keep that page open: it's the app.

While you do that, meet David. He's in a lecture about Git. He's heard "commit", he's heard "push", he has no idea what the difference is, and he won't say that in front of forty people.

### 3 · One tap (0:50)

This is David's phone. After the scan he's already in the app. He presses Comment at the bottom, then "I'm lost".

**[click]** Now follow the dot. It goes to our server. The server saves it in the database. And it comes out on the lecturer's screen. That's the whole architecture.

**[click]** Your turn. Comment, then "I'm lost".

*Let the dots run for a few seconds.*

Those are you, live. Up here you only see how many, not who.

### 4 · Inside the server (0:35)

Let's open the server. It's one program, split into six boxes, and each has one job.

The tap comes in at the front door. Feedback looks after comments, but it doesn't know who sent this, so it asks Course. David Levi. Feedback saves it, and Live events tells the lecturer's screen.

**[click]** And one rule. A box never takes things out of another box. It has to ask. If our code breaks that rule, an automatic check stops it.

### 5 · The nudge (0:25)

How does the screen know? It could keep asking. Anything new? Anything new? Forty phones, once a second, is 2,400 questions a minute, and nearly every answer is "no".

**[click]** So we turned it around. The page keeps one line open, and the server speaks when something changes. It's called Server-Sent Events.

### 6 · The poll (0:35)

Is it only David who's lost? The lecturer can ask. It's on your phones now, under Polls. You just ran git commit. Where's your code?

*Give them about ten seconds.*

A vote takes the same road as "I'm lost". Different message, same road.

**[click]** It's only on your laptop, until you push. If you got that wrong, David isn't alone.

### 7 · The way in (0:30)

So where is this server? At my house. And nothing from the internet can get in, because there's no open door. So how did you?

**[click]** The server calls out, to a company called Cloudflare, and keeps that line open. It's called a tunnel. Your phone talks to Cloudflare, and your tap comes back down the tunnel, with the address it came from.

### 8 · Are you really here? (0:25)

We need that address. David could stay in bed while a friend sends him the code. So Attendance checks which network you're on. We measured it in the classroom. A laptop and a phone, same Wi-Fi, and the addresses are different.

**[click]** But the start is the same, so that's what we compare.

**[click]** And this is David in bed. He waits until the lecturer says yes.

### 9 · The slow part (0:30)

AI writes a summary of the lecture, and it's slow. So the server writes a ticket, puts it in a waiting line and saves it in the database. Meanwhile, your taps keep moving.

**[click]** Now somebody pulls the plug. The server is gone. The ticket isn't.

**[click]** The server comes back, finds the ticket, and starts that job again.

### 10 · How it was built (0:15)

AI agents wrote the code. We drew the boxes first, and each ticket was one small piece of one box. More than 700 tests run on every change. And if a new version won't start, the server goes back to the old one by itself.

### 11 · The end (0:10)

So that's one tap. The lecturer knows David is lost, and he never had to raise his hand. Thank you.
