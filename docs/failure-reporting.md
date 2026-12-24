# Failure reporting

How to read a red run. Readable failures are built in, so there is nothing to configure. The code is
`src/reporting/failure-cause.ts`, `product-change.ts`, `what-changed.ts`, `readable-error.ts` and `run-summary.ts`, behind the
reporters in `playwright.config.ts` (Python: `failure_cause.py`, `product_change.py`, `what_changed.py`, `readable_error.py`,
`run_summary.py` in the same folder, behind the kit's pytest plugin). The rules are in `agents/rules/code.md` (§Failures
explain themselves, §The Allure report, §Flaky tests) and `plans.md` §Known bugs; the verify skill §8.1
explains a failure, §8 heals one or two, §10 triages a red run.

## 1. Start with the run's summary

At the end of every run, the summary is printed in the terminal and written to
`reports/run-summary.md`. `reports/run-summary.json` holds the same summary as data, for the agent.

```text
Run 23/10, 14:05 · shop (main a1b2c3d) · 12 min

✅ 38 passed · ⏸ 1 waiting on people · ❗ 3 need attention
Product since the last green run (2026-10-20): SHOP-12 cart · SHOP-15 wishlist · 1 without a ticket

❗ Needs attention
| Test | What happened | Likely why | What to do |
| TC-102 · Cart shows its total | check did not match — step "Pay" | the product changed here: SHOP-12 (web-shop) | read SHOP-12: intended → refresh feature plan …; not → a bug |
| TC-201 · Wishlist removes an item | out of time — step "Remove" | the product probably changed: SHOP-15 (a dialog "Confirm removal" was open while it waited) | look at the dialog and the ticket, then refresh … |
| TC-104 · Cart keeps its items | first try: check did not match | unstable — passed on a retry | heal it if it repeats |

⏸ Waiting on people
- TC-101 · Cart total includes delivery — SHOP-3 — waiting for the fix
```

The header names the run, its apps (with the product's ref when test:regression looked at it) and its
minutes; then one count line and, for a regression run, the product's merges since the last green run. A role
with no credentials in this machine's `.env` is one 🔑 line: the names to fill and how many tests it left unrun
(skipped, never red). **❗ Needs attention**: one row per test, most urgent first (the verdicts' order below); tests that miss
the same locator are one row, and three or more of one app stopped at sign-in are one row; a test that passed only on a retry or alone is listed, but no "heal" for it.
"Merged nearby" (the plan's latest tickets first, then merges touching the test's area) is where to start
looking, never the verdict — and none is named beside a failure the stand's data, a sign-in or a setting
explains. **⏸ Waiting on people**: one line per known bug — retested by the run ("retested: still fails at its step"), a filed ticket, a bug not filed or a question, with its age. **✔ Looks fixed**: one line per known bug whose test passed, its ticket to retest. All green, or the stand down → one line (and the ✔ lines).

The last line names the one thing to tell the agent, by how many tests need a look (a known bug still
failing at its step and a pass on a retry do not count): one or two → `Next — tell the agent in this test
home: heal the red tests: <spec>:<line> …`; three or more → `… triage the run <link>` (on CI the job's
page, on a machine `reports/run-summary.json`); only known bugs that passed → `… retest the fixed known bugs: <spec>:<line> …`. The JSON holds the same choice as `nextPath`. A product
or rule change you can name comes first: `/plan <plan> — <what changed>`.

**The second pass.** A run started through an npm script (`scripts/run-tests.mjs`) runs every red test a
second try can tell apart once more at the end — the stand's (`stand unavailable`, `out of time`) and the
checks' (`element not found`, `check / answer / request did not match`), the first 20 of them — one at a
time, without a retry, in the project each failed in. Passed now → not red: the stand was slow, or
**unstable — passed alone** (and it leaves `npm run test:failed`'s list); failed again → red, **failed
twice**. The smoke never runs again (a dead stand stops the run); `setting missing`, `stand data`,
`sign-in or access`, `server error`, `cleanup`, `test code` and a changed contract or text are never rerun;
a run without npm gets none. Its traces and HTML report go to `test-results/second-pass/` and
`playwright-report/second-pass/`.

**Slow answers.** A test waits up to 20 s for a server answer it needs; none → `No answer within 20 s to
<request>`. Answers over 5 s to a page's xhr or fetch go to one summary line, `🐢 Slow answers, over 5 s …`, by
request with how often and the longest — `slowAnswers` in `reports/run-summary.json`. The stand is slow there,
not the test.

## 2. The verdict comes first

Every failure opens with two lines: the verdict, and `Cause: <cause>`. A cause gives its verdict; for a
check, what moved under the test since its app's last green run overrides it — read from git, never
guessed: the test's spec, plan or imports changed, or a product commit added or removed a text, test id or
API path the failure names (test:regression with the map's `product source:` lines). Without a product
source a check reads "Not explained by the run".

| Verdict | Causes |
|---|---|
| **Known bug came back — reopen the ticket** | `known bug came back`: a test listed in `specs/known-bugs.md` that passed in an earlier run on this machine (`state/known-bugs-fixed.json`) fails at its step again |
| **Known bug looks fixed — retest the ticket** | `known bug looks fixed`: a test listed in `specs/known-bugs.md` passed — green, not a failure: a `looks fixed` tag and its text as the description in Allure, a "✔ Looks fixed" line in the summary, never in the Categories tab |
| **The stand runs an older build — redeploy, then rerun** | a check, a wait or a product finding — and the change that explains it (the test's ticket, or the product commit found where it failed) was merged after the build the stand serves (the summary's "Stand built … — not on it" line) |
| **The test changed since it last passed — check the test first** | a check, a wait or a product finding — and the test, its plan or an import changed since the last green run (committed or on this machine) |
| **The product changed here — its ticket decides: a bug or intended** | a check or a wait — and a product commit touched what it names (the Allure result links its ticket) |
| **No change found where it failed — a bug, or the stand's data or deploy** | a check whose texts, test ids or paths no commit touched since the last green run |
| **Not explained by the run — the agent decides** | `check did not match` · `element not found` · `server error` (a 5xx, also one in the background; a mocked one is not) · `request did not match` · `answer did not match` · `screenshot differs` — with no look at the product |
| **Not a bug — the product changed: refresh the plan** | `API changed`: a 404/405 on a path the app's contract no longer lists (with the path most like it), or a field the tests read missing or retyped (`npm run api:types`, then `npm run typecheck`) · `screen changed`: the page shows the expected text reworded, or the product's source no longer holds it and holds the shown one (the commit named). Only under a committed spec |
| **Not a bug — the stand or its data** | `setting missing` (`<NAME> is not set in .env` — set it, or the CI's variable) · `stand data` · `stand unavailable` (no answer, 502–504) · `sign-in or access` (401/403, session ended) · `out of time` · `cleanup` |
| **Not a bug — the test needs fixing** | `test code` (a TypeError or similar; Python also AttributeError, KeyError) · `element not found` in a spec not committed yet · `screenshot without a baseline` (right → `/implement <plan> Layer: visual · Approve baseline: yes`) |
| **Known bug — waiting for the fix** | `known bug`: a test in `specs/known-bugs.md` still failing at its step |

A verdict is a hint for where to look first, never the answer: whether a change was intended, its ticket
or another quoted source decides (a doc, the product's code, a commit) — without one, triage asks you. A
regression run's Allure report also shows each app's ref and merges on its front page (Environment).

## 3. The rest of the failure

The message continues in this order:

- **The check's name and what it compared.** For example `Dashboard heading`, then `Expected:` /
  `Received:`. A long object shows its shape, not its data. Playwright's phrases become sentences,
  such as "Could not click the element within 5 s" or "The test ran out of time (limit 30 s)".
- **`Page: <url>`.** The page the UI test was on when it failed.
- **`Messages the app showed during the test`.** The toasts it saw.
- **`Background errors during the test`.** Server 5xx answers, page errors and console errors. A 5xx the test
  answered itself (its own route) is listed as `Mocked …`, never read as the stand's server error.
  These are also attached to passing tests.
- **`Check by hand: …`.** One concrete thing to do, for example: "Open <page>: is <element> there?
  Under another name → update the locator; not there → a bug or a changed requirement."

Sign-in codes and tokens in URLs are masked, and so is every session token by its shape (a Bearer
value, a JWT, Basic credentials) — in the summary, the report, the test's errors and output and its
trace. A failed test also gets Playwright's own artifacts:

- a screenshot, a trace and a video;
- a page snapshot in `test-results/**/error-context.md`.

Open a trace with `npx playwright show-trace <trace.zip>` (Python: `.venv`'s python `-m playwright show-trace <trace.zip>`). The call log stays in the trace and in the
Playwright HTML report (`playwright-report/`). `npm run trace:read -- test-results/<test folder>` prints a red
test's trace as text — its steps, the page's requests and console errors on one clock, up to where it failed; the
agent reads it before any heal (`--all` for the whole trace). Both packs record each step's aria snapshot, so it also
says what each step changed on the page (`◦ page: + button "Pay" · − text "12.00"`; `--aria` the whole tree).

Under the summary: 🐌 a request slower than its usual on this machine (over 2× the median of its last runs, at least 3,
kept in `state/answer-times.json`), and 🔀 the seed of a shuffled run (`npm run test:shuffle [-- <seed>]` — not the
default; the same seed gives the same order, to find tests that lean on each other's data).

## 4. Colours, retries, known bugs

- **Green** passed. **Red** failed, whatever broke; Allure's yellow "broken" is not used. **Grey**
  means a known bug still failing at its step (Allure calls it "Skipped").
- **Retries:** only the stand's errors are retried — no answer, a 502–504, a dropped connection, a crashed
  browser (`scripts/report/causes.json` `retryOn`, the same list for both packs): once locally, twice on CI, an
  E2E journey once. A failed check, a missing element or the test's own code is red at once. The smoke (the stand's
  and the accounts') is never retried. A test that passes on that retry stays green and is listed in one summary
  line, "〰 Passed after the stand failed once (retried): …", not in the table. `--retries N` typed for a run
  retries any failure; a test that then passes on the retry is **unstable** (the table, and the Categories tab
  under "Unstable — passed on a retry"). `npm run verify` runs
  once with `--retries=0`, so a new or healed test must pass without a retry. Before that run, a check
  spoiled on purpose that fails at another line stops verify ("red elsewhere"), and its block says "the
  test does not reach its check — test-results/verify.log holds the error".
- **Quarantine:** a flaky test whose cause cannot be fixed now gets `@flaky` with a reason and runs
  only in `npm run test:flaky`.
- **Known bugs** (`specs/known-bugs.md`): a test waiting on people — a bug filed (its ticket), a bug `not filed`
  yet (its text drafted, filed only on your yes), or a `question: <what, of whom>`. The agent adds the row
  (`npm run known-bugs -- add`) once the sources decide it (the verify skill §8.3); the row holds the test, its
  layer, the ticket, the step it fails at, and the date. The test's code stays as it is. The run then marks it:
  - while it fails at that step, it is grey: "Known bug — waiting for the fix";
  - when it passes, it is green with a `looks fixed` tag: the summary lists it under "✔ Looks fixed — retest the
    ticket", and nothing else to look at, its last line is `retest the fixed known bugs: <spec>:<line> …` — the
    agent runs it once more;
  - when it fails at that step again after it passed on this machine, it is red: "Known bug came back — reopen
    the ticket" (`state/known-bugs-fixed.json` keeps the passes, per machine);
  - when it fails anywhere else, it is red with the real cause, plus a note that the known bug is
    not what failed it this time.

  Never mark a known bug in code (`test.fail`, `test.skip`; Python `pytest.mark.xfail`, `pytest.skip`) or
  with `@flaky`; `qa:gate` fails `test.fail` and `xfail`. Green twice, the row moves to `## Closed`
  (`npm run known-bugs -- close`, with how it ended) — the history. `npm run known-bugs -- list`: what waits and how long.

## 5. The Allure report

```bash
npm run allure:open     # generates from reports/allure/results, serves on a local port, opens the browser
npm run allure:report   # only writes reports/allure/html
```

- **The tree** follows the folders: `<App> › <Area> › <Feature> › API | UI › test`,
  `<App> › User journeys (E2E) › <Area>`, and `<App> › Smoke · is the stand alive`.
- **The Categories tab** lists the verdicts in the order above, split by cause.
- **Several apps in one run** produce one report per app (`reports/allure/html/awesome-<app>/`),
  next to the all-apps report.
- **Two traps:**
  - A `--reporter` on the command line (Python: `--alluredir`, `-p no:…`) replaces the configured
    reporters or results folder, and Allure results silently stop being written.
  - Every npm test script clears the last run's results. To see API and UI side by side, run them in
    one command: `npm run verify -- <app> <api spec> <ui spec>` to check them, or `npm run test:app --
    <app> <api spec> <ui spec>` to only run them.

The report shows real stand data, so share it only with restricted access.

## 6. What a spec adds

Only names, stand-data checks and the shared HTTP checks (files under `src/assertions/shared/`):

| What | TypeScript | Python | What the failure gets |
|---|---|---|---|
| a named check | `expect(value, "Add address button")` | `assert value == …, "Add address button"`, `expect(locator, "…")` | the name leads the failure text |
| stand data | `standDataMissing` / `expectStandData` (`stand-data.ts`) | `stand_data_missing` / `expect_stand_data` (`stand_data.py`) | the `stand data` cause, with what to check by hand |
| a client's answer | `answerOf` (`http.ts`), then `expect(answer.status, answer.says)` | `answer_of` (`http.py`), then `assert answer.status == 201, answer.says` | `/api/… answered 400`, with the body |
| a UI action's answer | `answerTo` / `answersTo` (the `pages` fixture) | `answer_to` / `answers_to` (the same fixtures) | checked as its route says (below) |

A client's answer schema adds "a field the tests read is missing or retyped", naming the field. An action's
mismatch reads `The server's answer to the action — …` or `The request the action sent — …`, so the run tells
the server's part (`answer did not match`) from the page's (`request did not match`).

## Next step

The summary's last line says what to tell the agent (§1).

| Command | What it does |
|---|---|
| `/heal explain` | Explains the last run's failures in the chat |
| `/heal <spec>:<line> …` | One or two red tests: starts from each verdict and fixes the test — UI, E2E or API — then `npm run verify` of the healed tests |
| `/triage` | Three or more red tests, or a CI run: every failure sorted by its verdict, every changed expectation traced to a quoted source, one message with what was fixed and what to answer |
| `/plan <plan> — <what changed>` | Refreshes a plan the product changed under (the summary's `Plans to refresh`) |

A bug or a question becomes a `specs/known-bugs.md` row; the tracker is written only on your yes.
