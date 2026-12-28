# Students without student IDs, in Homework only Courses

A Homework only Course is for a class with no phones, such as a school class. Its Lecturer has a list of names, often no student IDs, and shouldn't have to collect them. But a Roster entry requires a student ID, and a Student claims their entry with it (ADR 0002). So in these Courses a Roster entry can be made from a name alone. It is stored with a random stand-in for the student ID, which the Course module never returns, never matches and never accepts from anyone. Everywhere else a missing student ID reads as "none".

While a Course is Homework only, no phone can claim in it and phones already claimed resolve to nothing, so a Student can't send a Comment or a Vote that nobody will see. Turning the setting off brings the Claims back. A Student with no student ID can claim once the Lecturer gives them one.

## Considered Options

- **Make the column nullable**: rejected. SQLite would have to rebuild the table, and migrations stay additive so that the previous release still runs after a rollback (ADR 0003).
- **Number the Students 1, 2, 3**: rejected. A number looks like a real student ID, and once the setting is off, anyone could claim an entry by guessing it.
- **A separate app for homework**: rejected. The Assignments, Criteria and Reviews are the same.

## Consequences

- With no student ID, the name is all there is to tell two Students apart, so the same name can't be added twice.
- After a rollback to a release from before this, the stand-in would show as the student ID (`no-id:…`) and could be claimed by someone who was told it. It is long and random, so it can't be guessed.
