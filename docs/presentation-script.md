# Presentation script

Five minutes, ten slides, one story: **Dana is lost, and nobody knows.** The deck at
[`/presentation`](../src/client/public/presentation/index.html) only shows things; everything that
needs saying is here. The same words are in the deck's speaker notes.

Dana and Noa are invented Students from the demo seed. **[click]** means press → once.

## Before you start

1. Laptop and phone on the classroom Wi-Fi. A phone on mobile data shows up as Pending instead.
2. Sign in at `cc.ofeq.dev/lecturer`, open **Software Engineering (demo)** and press **Start Session**.
   Close the Projector window it opens; the deck has the QR code in it.
3. In the same browser, open `cc.ofeq.dev/presentation`. Go to slide 3 and check that it shows a QR code
   next to the Lecturer's screen. If it shows a phone instead, the Session isn't started or you aren't signed in.
4. Go back to slide 1. Press **S** for the script in its own window, **F** for full screen.

If you rehearse the scan, reseed afterwards (`seed:demo … --replace`, see
[Rehearsing the demo](../DEVELOPMENT.md)): resetting Dana's Claim alone leaves Dana marked present and the
"I'm lost" on screen. Then press **Start Session** again and reload the deck.

## The script

### 1 · Title (0:10)

This is Class Connect. You all did this project too, so I'll skip the brief, and tell you about one student instead.

### 2 · The room (0:30)

This is a lecture. Forty students. From the front, it looks fine.

**[click]** That's Dana. Dana got lost ten minutes ago, and isn't going to put a hand up in front of forty people. So
nobody knows. The lecturer couldn't even tell you whether Dana came today.

So how does the lecturer find out about Dana?

### 3 · Live: Dana's phone (1:00)

Tonight, I'm Dana. I scan the code with my normal camera.

*Scan. Type 1001, Continue, "Yes, that's me".*

The first time, it asks who I am. After that, the scan is enough. Now look at the lecturer's side. It's not only a
count, it's a name: Dana Levi is here. No app, no password.

*On the phone: Comment, then "I'm lost".*

And now the part Dana would never say out loud. One tap. There: Dana Levi, "I'm lost". The lecturer knows, and nobody
in the room turned around.

### 4 · The poll (0:25)

Is it only Dana? The lecturer asks everyone. One question, you vote on your phone, and the answer goes up on the board.

More than half the room is stuck on the same thing. So the problem isn't Dana. And the lecturer can explain it again
now, not after the exam.

### 5 · That evening (0:25)

That evening, Dana wants to go over it. This is what Zoom gives you.

**[click]** And this is what Dana gets. AI writes a draft, the lecturer fixes it and publishes it, and Dana reads it in Hebrew.

### 6 · The homework (0:35)

Then the homework. AI reviews it against the lecturer's criteria. Actors, got it. Goals, got it. Main flow: partly.
The same thing the room was stuck on.

**[click]** So Dana asks for help, and the app finds someone in the class who did get it. Dana, meet Noa.

### 7 · The hole (0:40)

There's a hole in all this. Dana could stay in bed, and a friend could send a photo of the code. So we also check
the network: same Wi-Fi as the lecturer means you're in the room.

The first idea was: same Wi-Fi, same address. Then we measured it, in the classroom. A laptop, and a phone. Same room,
same Wi-Fi, different addresses. That version would have locked you all out.

**[click]** But the beginning is the same, so that's what we compare.

**[click]** And this is Dana in bed. That one waits until the lecturer approves it.

### 8 · Underneath (0:25)

Underneath, it's small. The phone, the lecturer's screen and the board are web pages. One server, one database file.

When Dana taps, the server saves it and nudges the lecturer's page. That's why you saw it straight away. The AI is
slow, so it works in the background and nobody waits for it.

### 9 · How it was made (0:30)

AI agents wrote the code. The work was deciding what they should write. First, every open question got an answer, in writing.

**[click]** Then each piece became one small ticket.

**[click]** An agent built it, the tests ran, and only then was it reviewed and merged. If a new version doesn't start
properly, the server goes back to the old one by itself.

### 10 · The room again (0:15)

Same lecture. Same forty students. But now the lecturer knows who's here and who's lost, and Dana knows who to ask.

That's Class Connect. Thank you.
