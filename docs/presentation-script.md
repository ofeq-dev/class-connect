# Presentation script

Five minutes, ten slides, one drawing. The deck at
[`/presentation`](../src/client/public/presentation/index.html) is a map of the architecture, and the camera follows
**one tap** through it: from David's phone, into the server, to the Lecturer's screen. David is an invented Student from
the demo seed (ID 1001). The same words are in the deck's script window. **[click]** means press → once.

## It's live

The class takes part on their own phones, and the dots on the drawing are their real Check-ins, Comments and Votes:

| Slide | What the class does | What the deck does |
|---|---|---|
| 2 | Scans the QR code and picks a number | A seat fills in for each phone |
| 3 | Comment, then "I'm lost" | Each tap crosses the drawing, and the count goes up |
| 6 | Votes | Opens the Poll on every phone when you arrive; your click closes it and shares the results |

This needs two things in the browser that shows the deck: you're signed in as the Lecturer, and a Session is started.
The corner then says **Live**. Otherwise it says **Simulation**, and a made-up class plays the same scenes (click a
phone on slide 3 or an answer on slide 6). It switches to Live by itself within a few seconds of Start Session.

The wall shows how many are lost, never who: a Comment's dot leaves from a random seat.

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

### 1 · Title (0:15)

This is Class Connect. You all built this project too, so I'll skip the brief. I'll show you what's inside ours instead, by following one tap.

### 2 · You're in it (0:40)

First, I need you. Scan this with your normal camera and pick any number from 1001 to 1040. If it's taken, pick another.

*Scan it yourself too. 1001 is David.*

No app, no password. Every seat that fills in is one of your phones. That's attendance.

While you do that, meet David. He's in a lecture about Git. He's heard "commit", he's heard "push", and he has no idea what the difference is. He won't say that in front of forty people. But he'll tap his phone.

### 3 · One tap (0:45)

Follow the dot. David taps "I'm lost". It goes to our server. The server writes it in the database, so it's safe. And it comes out on the lecturer's screen.

Phones, a server, a database, a screen. That's the whole architecture.

**[click]** Your turn. On your phone, press Comment, then "I'm lost".

*Let the dots run for a few seconds.*

Those are your taps. Up here you only see how many, not who.

### 4 · Inside the server (0:40)

Let's open the server. It's one program, split into six boxes, and each box has one job.

The tap comes in at the front door and goes to Feedback. Feedback doesn't know who this is, so it asks Course. David Levi. Then it saves the comment and says: something changed.

**[click]** And there's one rule. Every box has one door. Homework can't just take something out of Course's drawer. It has to ask. That isn't a promise, it's an automatic check: break the rule and the code doesn't go in.

### 5 · The nudge (0:30)

So how did the lecturer's screen know? The obvious way is to keep asking. Anything new? Anything new? Forty phones, once a second, is 2,400 questions a minute, and nearly every answer is "no".

**[click]** So we turned it around. Nobody asks. When something changes, the server gives the page a nudge, and only then the page gets what's new.

### 6 · The poll (0:40)

Is it only David who's lost? The lecturer can ask. It's on your phones now, under Polls. You just ran git commit. Where's your code?

*Give them about ten seconds.*

Watch the dots. A vote takes the same road as "I'm lost", into the same box. Different message, same road.

**[click]** It's only on your laptop, until you push. If you got that wrong, David isn't alone.

### 7 · Are you really here? (0:30)

There's a hole. David could stay in bed while a friend sends him the code. So the Attendance box checks which network you're on.

We measured it in the classroom. A laptop and a phone, same Wi-Fi, and the addresses are different. If we'd compared the whole address, we'd have locked you out.

**[click]** But the start is the same, so that's what we compare.

**[click]** And this is David in bed. He waits until the lecturer says yes.

### 8 · The slow part (0:35)

After class, AI turns the lecture's transcript into a summary, and it reviews homework. But AI is slow. So the server writes a ticket, puts it in a waiting line, and works on it in the background. Look: the taps keep moving.

**[click]** And if somebody pulls the plug? The ticket is in the database. The server comes back, finds it, and starts that job again.

### 9 · How it was built (0:15)

AI agents wrote the code, and the boxes are why that worked. We drew them first. Then each ticket was one small piece of one box. And 735 tests run before anything goes live.

### 10 · The end (0:10)

So that's one tap. The lecturer knows David is lost, and he never had to raise his hand. Thank you.
