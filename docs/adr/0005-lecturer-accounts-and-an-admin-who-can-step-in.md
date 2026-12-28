# Lecturer accounts, and an Admin who can Step in

Class Connect had one Lecturer, whose Lecturer ID and password were in the server's config. A second teacher would have had to share that sign-in and would have seen every Course. Now each Lecturer has an account. The config's Lecturer is the Admin: they add and pause the others, and can Step in to a Lecturer's Courses to help. It all stays on the one home server (ADR 0003).

The Admin never learns a password. They send a One-time link, which works once within 7 days, and only a hash of it is stored. Stepping in lasts an hour, shows a bar on every screen, and everything changed is on a list the Lecturer sees. Lecturers are told about it the first time they sign in.

## Considered Options

- **Email links or an outside sign-in service**: rejected for now. A few Lecturers known to the Admin don't justify an email provider, and the Admin can send a link by any app.
- **The Admin sets the first password**: rejected. Then two people know it, and what an account did can't be tied to one person.
- **Stepping in as the Lecturer, with nothing recorded**: rejected. These are other people's Students, so they should be able to see what was done.
- **A share of the daily AI limit for each Lecturer**: put off. The 1000 requests are shared, and each Lecturer's own are counted. If one uses them all, choosing a model and key per Lecturer (#119) is the better answer.
- **A second factor for the Admin**: put off, and worth doing before there are more than a few Lecturers. Until then the Admin's password must be at least 14 characters when it's changed in the app.

## Consequences

- The config's password works until it's changed in the app. Putting a new hash in the config replaces it and signs the Admin out everywhere, which is the way back in when it's lost.
- The session cookie holds the Lecturer and a version number. Changing a password, or signing out everywhere, raises the version, so older cookies stop working. Cookies from before this count as version 0.
- Wrong passwords are counted in memory for each network: 10 for one Lecturer ID, 30 in all, in 15 minutes. Nobody can lock a Lecturer out from another network, but guessing from many networks at once is slowed only by the password's length. A restart clears the counts.
- After a rollback to a release from before this, only the config's Lecturer can sign in, with the config's password.
- Anyone with access to the server can still read its database. Stepping in is a promise kept by the app, not a lock against the person who runs it.
