# Pack contracts

Core never parses test source and never runs a runner. It reads two JSON contracts that the active pack writes.
The active pack is named in package.json as `"kit": { "language": "ts" }`, and `ts` is used when the field is missing.
`scripts/pack/index.mjs` `loadPack()` loads `scripts/pack/<language>.mjs`. Lines are 1-based everywhere.
`bin/test/pack-contract.test.mjs` checks both contracts.

## Test list: `pack.listTests({ files?, sources? })`, `npm run test:list -- --json [<spec>…]`

The list is static. It reads the source alone, so it works on a spec that does not compile. `sources` (`{ "<file>": "<text>" }`) lists a file at another git revision.

| Field | Type | Meaning |
|---|---|---|
| `version`, `language` | `1`, string | contract version, active pack |
| `files[].file` | string | from the test home, `/` separators |
| `files[].layer` · `app` · `area` · `feature` · `journey` | string \| null | the place under `tests/`; `journey` for an E2E spec only |
| `files[].plan` | string \| null | the feature or journey plan under `specs/` |
| `files[].caseFolder` | string \| null | the `{folder}` the spec's case links take (the map's `- case link`), when the source spells it |
| `files[].imports` | string[] | support files under `src/` the spec imports itself (what-moved reads them as the test's own) |
| `tests[].title` | string | as the runner names it, escapes read; a title built in code keeps `${…}` |
| `tests[].line` · `column` · `endLine` | number | the test call: its line and column as the runner gives them, and the line it closes on |
| `tests[].tags` · `describeTags` | string[] | every tag it runs with · those its describes give |
| `tests[].cases[]` | `{ key, written, url, dynamic }` | `key` = the case number (`"101"`); `written` = as in the source; `url` when spelled out; a link built in code: `{ key: null, url: null, dynamic: true }` |
| `tests[].scenario` · `role` · `quarantineReason` | string \| null | `S2` from the title · the role it signs in as · the reason of `@flaky` / `@wip` |
| `tests[].locks` | string[] | its own and its describes' locks |
| `tests[].visualCheckpoint` · `dynamicTitle` | boolean | a screenshot checkpoint · a title built in code |
| `tests[].declaredAs` | `"skip"` · `"fixme"` \| null | a test declared switched off (`test.skip("…", …)` / `test.fixme("…", …)`): the runner lists it, so coverage counts it; the gate's rules leave it out |
| `tests[].steps[]` | `{ title, line, endLine }` | every step, nested ones too, in source order |
| `tests[].checks[]` | `{ line, endLine }` | every check with its matcher chain, and an answer checked where the action runs (`answerTo(…)` with its options) |

verify (`scripts/agent/verify.mjs`) takes the list before it spoils a line, because a spoiled line may not parse. The test,
step and check spans it reads a spoil by (`scripts/agent/spoil-reading.mjs`) are the ones written.

## Run summary: `reports/run-summary.json`

The pack's reporter writes this file after every run. It holds today's summary (`counts`, `tests[]`, `slow[]`,
`next`, …) plus `version: 1`, `results[]` and `errors[]`. `results[]` has one row per test per project, passes included. A second pass keeps the first pass's rows for tests it did not run again.
After each run (`scripts/run-tests.mjs`, `auth:sign-in`) core merges the rows that ran into `reports/last-results.json`
(`scripts/report/last-results.mjs`), which suite:coverage and plan:confirm read. A spoiled run (`AQA_SPOILED_RUN`) adds none.

| `results[]` field | Type | Meaning |
|---|---|---|
| `id` · `file` · `line` · `title` · `project` | | the runner's id; file from the test home; the project, for example `ui:shop` |
| `app` · `layer` · `browser` | string \| null | the project's app; the folder under `tests/`; `firefox` / `webkit` / `mobile`, or null |
| `status` | `passed` · `failed` · `skipped` | as the report shows it: a known bug still failing is `skipped`; one whose test passed (cause `known bug looks fixed`) is `passed` |
| `ran` | boolean | false when the test was skipped with no reason, so it was never run |
| `passedOnRetry` | boolean | passed only on a retry after a failed try; `cause` is that try's, and `last-results.json` keeps the test as failed |
| `cause` | string \| null | a `label` from `scripts/report/causes.json` |
| `failedSteps` | string[] | the test's own failed steps, outermost first |
| `frameLine` | number \| null | the innermost stack line inside the test's own span |
| `message` · `at` | string \| null · ISO time | the failure as the report reads it, or the skip reason · when it ended |

`errors[]` (`{ file, line, message }`) lists the errors outside any test, each with the file it points at (or null). A spec
that does not load runs no test, so its tests have no `results[]` row. The summary is still written, and `errors[]` names
the spec. verify reads a spoil whose test has no row and whose spec is named here as "not run — the spoiled spec does not load".

Today's summary, beside `counts`, `slow[]`, `leftovers[]`, `stalePlans[]`, `sameLocator[]`, `next` · `nextPath`:

| Field | Type | Meaning |
|---|---|---|
| `startedAt` · `finishedAt` | ISO time | the run's start and end (the header's minutes) |
| `product` | `apps` of product-since.json, or absent | what the run looked at (test:regression): the header's ref and the merges line |
| `tests[]` | | every test that failed or passed only on a retry or alone (`outcome` `flaky`), and a known bug's test that passed (cause `known bug looks fixed`: the summary's `✔ Looks fixed — retest the ticket` block) |
| `tests[].app` · `plan` · `project` | string | its app, the plan it implements, the project it ran in |
| `tests[].changed` | `moved` of §What moved, or absent | what moved under it — the source of its verdict |
| `tests[].dialog` | string, or absent | a dialog open at the failure (its name, `""` unnamed) |
| `tests[].mergedNearby` · `productQuiet` | string[] · boolean | merges near it (its plan's latest tickets first, then its area's words, three at most) — context, never a verdict; none for a cause with its own reason (the stand's data, a sign-in, a setting, a cleanup, the test's code, a known bug) · merges read, none near it |
| `tests[].productChange` | `{ tickets, how: "dialog", dialog }` | it waited while a dialog was open: the product probably changed |
| `tests[].ticket` | string, or absent | a known bug's wait (`specs/known-bugs.md`): the ticket id; `bug not filed[ for <n> day(s)]`; `question: <what, of whom> — unanswered[ for <n> day(s)]` — the ⏸ line reads it |
| `slowAnswers[]` | `{ where, times, longest }` | the server's answers over 5 s to a page's xhr or fetch, by request (`GET /api/report`): how often, the longest in seconds, the slowest first; the summary's 🐢 line. A test waits up to 20 s for an answer it needs (`No answer within 20 s to …`) |
| `answerTimes[]` | `{ where, answers, median }` | every xhr or fetch answer of a page in the run, by request with its ids folded (`GET /api/orders/{id}`: digits, a UUID, 12+ hex with a digit, 20+ letters and digits with a digit), sorted by `where`: how many, their median in ms (even count: the two middle ones' mean, floored). A second pass keeps the first pass's. Core keeps each run's medians per machine (`state/answer-times.json`, the last 30 runs: `scripts/report/answer-times.mjs`) and adds `slowerThanUsual[]` `{ where, now, usual, runs }` — a median over 2× the median of its last 10 runs, at least 3 of them and 200 ms slower — and the summary's 🐌 line |
| `shuffle` | `{ seed }`, or absent | `npm run test:shuffle`: the order's seed, added by core after the run with the summary's 🔀 line (the same seed, the same order) |
| `accounts[]` | string | an account this machine's `.env` has no credentials for: `<who> needs <names> in .env (npm run auth:check) — <n> tests not run` — its tests skipped (the reason starts `No credentials on this machine:`), never red; the summary's 🔑 line. On CI and under `auth:sign-in` such a test fails instead |
| `tests[].secondPass` | string | `passed on its second pass` · `failed again on its second pass[ — <cause>]` · `no second pass — <why>` |

`counts.looksFixed` counts the known bugs whose test passed: green, counted in `passed`, never in `needLook`; alone they make `next` "retest the fixed known bugs: <file:line> …". The pack keeps their rows per machine in `state/known-bugs-fixed.json` (`{ "<test> | <layer> | <ticket> | <since>": "<YYYY-MM-DD>" }`, rows no longer in `specs/known-bugs.md` dropped): a later failure at the row's step is cause `known bug came back` (red), not grey. `counts.needLook` and `next` leave out a test that passed on a retry or alone: it is listed, healed only if it repeats. A pass on a retry whose first try was `stand unavailable` is the stand's hiccup: counted as passed and named in one `〰 Passed after the stand failed once (retried): <n> — <titles>` line, not in the table. Default retries are `causes.json` `retryOn`'s: only errors matching its `patterns` (TS `retries` rules, Python pytest-rerunfailures `only_rerun`), `ci` / `machine` / `e2e` times; a `retries` the run names retries any failure.

## Verdicts: `scripts/report/causes.json`

Core's list of causes. Each cause has an `id`, a `label` (the words written in `cause`), its default `verdict` and,
optionally, `moved`, `secondPass`, `notTheCheck`. The verdicts are listed in report order. A pack maps its own error text
to these causes and never adds a cause of its own. The verdict is the cause's, unless what moved under the test (§What
moved — a run that looked at the product) overrides it, by the cause's `moved`:

| `moved` | the test changed | the product changed where it failed | searched, no change found |
|---|---|---|---|
| `check` (an element, a check, an answer, a request, a 5xx, a screenshot) | `movedVerdicts.test` | `movedVerdicts.product` | `movedVerdicts.nothingFound` |
| `wait` (stand unavailable, out of time) | `movedVerdicts.test` | `movedVerdicts.product` | the cause's own |
| `product` (API changed, screen changed) | `movedVerdicts.test` | the cause's own | the cause's own |
| none | the cause's own | the cause's own | the cause's own |

Before all of these, `moved.standOlder` (the change that explains it is not on the stand's build) reads
`movedVerdicts.standOlder`, whatever the cause's `moved` — but never over a cause with none.

No look at the product (no `product source:` line, a run not through test:regression, nothing searchable) keeps the
cause's own verdict: a check reads "Not explained by the run — the agent decides". A new or changed spec (not committed)
missing an element reads "Not a bug — the test needs fixing" first. `secondPass` causes run again at the end alone
(§Runs), at most `secondPassMax` tests.

## Product since: `reports/product-since.json`

Core writes it before a `test:regression` run (`scripts/run-tests.mjs` `lookAtProduct`) and names it in `AQA_PRODUCT_SINCE`
for the pack's reporter: each app's merges since its last green run (`state/last-green.json`; none → 7 days back), from
the map's `product source:` lines (`scripts/agent/product-since.mjs`; the packs read the same lines: TS
`src/setup/app-wide.ts` `productSourcesOf`, Python `src/setup/app_wide.py` `product_sources_of`). An app with no source
read is left out; no app read → no file.

| Field | Type | Meaning |
|---|---|---|
| `version` | `1` | contract version |
| `apps.<app>.since` · `sinceGreen` | `YYYY-MM-DD` · boolean | the day looked from · whether it is the last green run |
| `apps.<app>.sinceAt` | `YYYY-MM-DDTHH:MM:SS` or `YYYY-MM-DD` | the moment git reads from: when the last green run started (a bare day: from its start) |
| `apps.<app>.sources[]` | `{ name, repo, folder, ref, sha }` | each source read: `repo` absolute, `folder` null for the whole repo |
| `apps.<app>.keyed[]` | `{ key, subject, count, latest, paths, repos }` | the commits per ticket key, newest first |
| `apps.<app>.unkeyed[]` | `{ date, subject, paths, repos }` | commits naming no ticket key |
| `apps.<app>.stand` | `{ address, built, from, repo, after: [{ commit, date, subject, keys }] }` · `{ address, error }` · absent | the build the stand serves, read from the app's ui address (the newest `Last-Modified` of its start page's own scripts, else the page's): when it was built, and the merges of `repo` after it — not on the stand. `{ error }`: not read; absent: no address in the map |

## What moved: `scripts/report/what-moved.mjs`

What moved under a red test since its app's last green run, for the pack's reporter to read the failure by. The pack
takes the **needles** out of its own error text — `{ texts, testIds, apiPaths }`: quoted texts, test ids and API paths
the failure names (TS `src/reporting/what-changed.ts` `needlesOf`, Python `what_changed.py` `needles_of`: from the
readable message's Element / Expected / Received lines and the raw call log's "waiting for" line; the drift guard holds
both to the same needles) — core searches them (`searchNeedles`: at most `MAX_NEEDLES`, each `git log -S` with a
timeout). Only with `AQA_PRODUCT_SINCE` set; otherwise the pack does not call core.

| Call | |
|---|---|
| `whatMoved({ home, file, plan, imports, needles, sources, since, from })` | one test; `file` · `plan` · `imports` as the test list's `files[]` gives them; `from` (default `since`) the moment git reads from |
| `whatMovedOfRun(home, tests)` | `tests` = `[{ id, app, file, plan, imports, needles }]` → `[{ id, moved }]`, `moved` null for an app `product-since.json` lacks |
| `withSpecFacts(home, tests)` | fills a test's absent `imports` / `plan` from the active pack's test list |
| `node scripts/report/what-moved.mjs` | the same as a JSON filter: `{ home?, tests }` on stdin → `[{ id, moved }]` on stdout (a pack not in Node; `withSpecFacts` first) |

`moved` = `{ since, sources: [names], test, product, searched, standOlder? }`: `test` `{ commit, local, files }` — the spec, its plan or an
import changed (`local`: not committed; whitespace and blank lines alone are no change) — or null; `product` `{ ticket, commit, subject, date, repo, files, needle }` — the
newest commit that added or removed a needle, test files left out, `at` its commit time — or null; `searched` false when no needle was given;
`standOlder` `{ built, tickets, by: "test" | "product" }` — the test's commit names a ticket merged after the stand's
build, or `product` reached the product after it: the stand runs an older build (only with `apps.<app>.stand` read).
The pack puts `moved` on the failure (its verdict, §Verdicts) and its run summary row (`tests[].changed`). Its Allure
report gets `environment.properties` (each app's ref and merges since the last green run) and, per failure, a link to the
changing commit's ticket or to the merged-nearby tickets (specs/known-bugs.md `ticket link:`; none without a tracker).

## The gate: `pack.gateRules`, `pack.sourceGroups()`, `pack.layout`

`scripts/gate/check.mjs` builds the test list once and gives every rule `rule(files, report, ctx)`, with
`ctx = { testList, pack, routedTests }`. Core's rules read only the test list, the plans, the map and git.

| Member | What core does with it |
|---|---|
| `sourceGroups()` | gives the `files` argument: the pack's source files by kind, which only its own rules read |
| `layout.specSuffix(layer)` · `layout.smokeFiles` · `layout.signInFile` | checks a spec's file name and the template's smoke files (the stand's, the accounts'); `auth:sign-in` runs the accounts' |
| `layout.isSpec(file)` · `layout.nameOf(stem)` · `layout.stemOf(fileName, layer)` | tells a spec file (verify's arguments, the repeats rule); a file name's feature or journey as its folders spell it — `nameOf` the part before the suffix, `stemOf` the whole file name (the journey plan, `planOf`) |
| `gateRules` | runs them after its own rules. They read the source, for example a test's body against its routes |
| `rulesSaid` | `npm run qa:rules -- <group>` prints them after core's: `{ <rule's function name>: [{ group, what, how }] }`, one line per finding a rule of `gateRules` gives (groups: `scripts/gate/said.mjs` `RULE_GROUPS`); `bin/test/rules-said.test.mjs` holds every rule to a line |
| `sourceDirs` | names the folders of the pack's source (`tests`, `src`) |

`ctx.routedTests()` returns each listed test of a routed ready scenario, matched by core: `{ spec, file, layer, owner,
test, index, scenario, written }`. `index` is the test's place in its file's `tests[]`.

## Runs: `pack.runTests(…)`, `scripts/pack/cli.mjs`

Every npm test script goes through `scripts/run-tests.mjs` (and `auth:sign-in` through `scripts/auth.mjs`), which says
what to run as a selection and leaves the runner's options to the pack. The second pass (which failures, the merge,
the exit status) stays core's; the causes it reruns are `scripts/report/causes.json` `secondPass` (the first `secondPassMax` red tests; passed
alone → leaves the last failures, `dropFromLastFailed`), and the causes verify
never reads as the check are `notTheCheck`.

| Member | What core asks |
|---|---|
| `runTests({ selection, locations, projects, workers, retries, secondPass, env, extra })` | one run, its exit status; the reporter writes the run summary. `selection` = `{ layers, browsers, apps, tags, exclude, feature, lastFailed, shuffle }` (`shuffle` — a seed: the files in a random order and the tests in each, a serial describe kept whole; TS `--shuffle=<seed>`, Python the plugin's `--aqa-shuffle=<seed>`) (layers `smoke·sign-in·api·ui·e2e` — `smoke` the stand smoke every other project of its app waits for, `sign-in` the account checks after it, which nothing waits for; browsers `firefox·webkit·mobile`); `extra` = the person's own runner options, last |
| `lastFailed()` · `dropFromLastFailed(ids)` | how many tests the last run failed · the second pass's passes leave that list |
| `ensureBrowsers({ others, check, postinstall })` | the browsers a run needs; `check` → `{ ready, line }` |
| `installBrowsers({ all })` · `typecheck()` · `dataSweep()` | `npm run browsers:install[:all]`, `typecheck`, `data:sweep` (through `scripts/pack/cli.mjs`) |
| `standFind({ env })` → `{ status, output }` | `npm run stand:find`: the search in `env.AQA_STAND_FIND` run with the tests' own sign-in, no test, no sweep; it writes the findings to the file the search names |
| `printRunnerList(args)` | `npm run test:list` without `--json` |

## Hooks, help, agent texts

| Member | Used by |
|---|---|
| `draftSpec({ draft, place, plan, app, defaultRole })` → `{ spec, text, where, test, notes, routeNotes }` or `{ stop }` | `npm run spec:draft` (core reads the block, the map and the test list) |
| `addApp(app)` → lines to print | `npm run app:add` (core checks the map) |
| `apiTypes.{ fileOf, prepare, write }` | `npm run api:types` (core reads the map and the OpenAPI contract) |
| `helpRows` | `npm run help` — the pack's words for the rows that are its own |
| `scripts/pack/<language>/agents/` | `npm run agents:sync` merges each `<!-- pack:<name> -->` section of a pack text at its `{{pack:<name>}}` marker in agents/, a pack text with no core text is one of its own, `globs.json` gives each rule's `globs: {{pack:globs}}` |

## A look at a page: `await pack.lookAt(request)`

`npm run probe` and `npm run screen:requests` (`scripts/agent/page-look.mjs`): core reads the call, the map, `.env` and
the role's `state/<app>.<role>.<host>.session.json`, then words and masks the result; the pack only opens the page,
read-only, Chromium headless with the session as its storage state. TS: Node Playwright (`ts/look.mjs`). Python: the
`.venv`'s Python Playwright (`python/look.mjs` runs `python/look_page.py`, JSON in on stdin, one JSON line out), so a
Python home needs no Node Playwright. Timeouts: the load 30 s, `wait` 30 s, the network settling 10 s.

| `request` field | Meaning |
|---|---|
| `url` · `session` · `width` | the page's full address · the session file's absolute path · the viewport width (height 720) |
| `wait` | string \| null — after the load, wait for an XHR/fetch answer whose URL holds it |
| `count` · `texts` | selector strings as `page.locator()` takes them in both languages |
| `testIdAttribute` | string \| null — list every element carrying it |
| `record` | string \| null — record every XHR/fetch whose URL starts with it |

Result: `{ ok: false, error }` (the page could not be opened), or `{ ok: true, url, status, wait?, counts, texts, testIds,
requests }` — `url` the final one, `status` the document's (null for a same-document navigation), `wait` `{ method, url,
status }` or null (only when asked), `counts[]` `{ selector, count }` · `texts[]` `{ selector, texts }` (or `{ selector,
error }` for a bad selector), `testIds` `[{ value, tag }]` or null, `requests[]` `{ method, url, sent, status, body }` in
the order sent (`status` a number, `failed (<why>)` or `pending`). Never a header or a cookie.

## can-fail:pick: `pack.expectationOf(check)`, `pack.statesExpected(line)`, `pack.spoilOf(line)`

`npm run can-fail:pick` maps the git diff to tests and checks through the test list (`tests[]` spans, their
`checks[]`, at the base read with `sources`); only these three read code.

| Member | |
|---|---|
| `expectationOf(checkText)` → string | what a check (its lines joined) expects, whitespace dropped: the subject of `expect(…)` (a locator) aside — two checks with the same expectation are one moved |
| `statesExpected(line)` → boolean | a line outside a check that states an expected value (TS `expected…` / `shown…(`, Python `expected_…` / `shown_…(`) |
| `spoilOf(line)` → string \| undefined | one line spoiled by a swap (visible ↔ hidden, disabled ↔ enabled, true ↔ false, a count + 1, a plain quoted expected text + " (spoiled)"; Python also `assert … == <n or text>`), or undefined |

## The language of a test home

`package.json` `"kit": { "language": … }` names it; the installer records it (`--language ts|python`). The TypeScript
pack lives at the kit's root; another lives in `packs/<language>/` (kit-only) laid out as in a home. `npm run kit:use --
<language>` (a home with no tests of its own) takes away the files `scripts/pack/<language>.files` lists and copies the
new pack's; an update maps `packs/<language>/X` to `X` for such a home (`bin/ownership.mjs` `languageTree`), and deletes
the files the split moved (`MOVED`, the same file) — each only when the home has it as the kit had it; a changed one
stays, and the update names where its code lives now.
