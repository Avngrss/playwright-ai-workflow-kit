# Known bugs

The tests that fail on something already known and waiting on people. The run marks each one itself — no change
in the test's code:

- while it fails at its step, it is grey in the report: "Known bug — waiting for the fix";
- when it passes, it is green with a `looks fixed` tag, and the run's summary lists it under "✔ Looks fixed —
  retest the ticket" — the agent runs it once more and, green twice, closes the row;
- when it fails at its step again after it passed on this machine, it is red: "Known bug came back — reopen the
  ticket" until the row leaves;
- when it fails anywhere else (the stand, its data, another step), it is red with that cause.

`Ticket` says what the row waits for — the verify skill decides it ("When the stand differs"):

- **a ticket's id** — a bug filed; the row is closed once the ticket is closed and the test passes;
- **`not filed`** — a bug the sources prove, its text ready in the plan's change log; filed only after the user's yes;
- **`question: <what was asked, of whom>`** — the sources are silent or disagree; the answer decides.

The run's summary lists each under "⏸ Waiting on people", the last two with how long they wait. `Test` is the
test's full title, or the case id its title starts with; `Fails at step` is the step's title as the test names it;
`Since` the day the row was added (YYYY-MM-DD). `npm run known-bugs -- add | close | list` keeps this file.

- ticket link: https://tracker.example/issue/{id}

| Test | Layer | Ticket | Fails at step | Since |
|---|---|---|---|---|

## Closed

The history: a row moves here when it leaves the table above (`npm run known-bugs -- close`), so what the tests
caught and how long it waited stays. Its rows mark no test. `How`: fixed · fixed before it was filed · answered as
intended · the product changed.

| Test | Layer | Ticket | Fails at step | Since | Closed | How |
|---|---|---|---|---|---|---|
