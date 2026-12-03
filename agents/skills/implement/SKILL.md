---
name: implement
description: Write the tests of a plan's ready cases — one test per scenario in its owner's folder, each started from npm run spec:draft and checking what its Route names — API (bound clients, answer types from npm run api:types and a schema of the fields read, statuses and fields from the contract, data cleaned up), UI (Page Objects and components from the live app, the action's answer through {{pack:answer-to}}, messages and toasts, locks, the smoke tag), an E2E journey (one journey across pages or roles) and visual checkpoints as a layer of their own (Layer: visual — add or check a visual checkpoint, screenshot test, Approve baseline yes/no) — skipping scenarios already automated. Also the support pieces: add a page object, decide "is this a component" (discover UI components), create an API client, add a fixture, create a test data builder, generator or dataset, and add Allure metadata (a TMS case link, an extra attachment; severity comes from the plan). Use after the plan's confirm ("Yes, write them") or when asked to implement the cases of an existing plan.
---

# Implement

Writes only cases with `Status: ready to implement now` — every scenario of a ready case, one test each in its
owner's folder. No schema-only test or CI wiring unless the plan asks.

Rules — this skill is the order of work, the rules say how the code looks: `specs.md` (the shape of a test,
titles, steps, tags, a UI test reads as its case, hooks, isolation and locks, signing in, E2E, visual), `code.md`
(read whole for new code; for an edit, a heal, a refresh or a triage fix, the sections its changed lines meet),
`ui.md`, `api.md`, `data-and-fixtures.md`, `live-app.md`, `02-guardrails.md` (secrets, the gate, shared code).
What each route asks a test to check: `docs/Layer Routing Algorithm.md` §7.

## 1. Shared start — every layer

1. Read the plan (`specs/<app>/<area>/<feature>/<feature>.md`; a journey: `specs/e2e/<app>/<area>/<journey>.md`).
   Missing → the plan skill. No ready case → nothing to do. The branch first (`01-workflow.md` §A branch before the
   first file). `Layer: visual` → §6 only. An owner the user names
   (`/implement … UI`) never splits a case: a ready case is written whole, every scenario.
2. **Skip what is automated** — "ready" is the plan's status, not "not written yet": `npm run suite:coverage --
   --app <app>` (cases with a TMS id) and `npm run test:list` (titles). A ready scenario with its test is never
   written again or rewritten; say which were skipped and why.
3. **Whole case** — every scenario of a ready case in this run, one test in its owner's folder (its `Level:`),
   checking what its `Route:` names, nothing more or less; a route that does not hold on the stand goes back to the
   plan, never into a changed check.
4. Targets, roles and sign-in only from `specs/project-map.md`; `npm run auth:check -- <app>:<role> …` for the ready
   cases' roles passes before any code — a role not ready → name the `.env` entries to fill, stop.
5. The plan's `Data:` is the only data source; another source is needed → back to the plan.
6. **Reuse first** — the area's specs, Page Objects and components, the app's clients, builders and finders, and
   `shared/` (`code.md` §One home per kind).
7. **Each test starts as `npm run spec:draft -- <plan> <#>`** (`specs.md` §The shape of a test) — appended in its
   owner's spec, or the file created; write each step where its `// Route…:` / `// expect:` comments say, replacing
   them (the gate fails a test still holding them).
8. **Runs while writing are narrow** — a test being written is tried alone: `npm run test:app -- <app>
   <spec>:<line> --retries=0`; `npm run verify` comes once per part (a plan in parts: `plans.md` §A big source in
   parts), when every test of it is written.
9. **The gate's rules before writing** — `npm run qa:rules -- spec` (and `page-object`, `code` for support code):
   what `qa:gate` refuses and how it wants it, read once instead of learnt from refusals.
10. **An element the screen map lacks is probed before its locator is written** — that one element: its role and
    name, and the block holding it (the ancestor holding both a title and its content: a section, a card, a
    dialog), added to the map; never a container found by guess ({{pack:guessed-container}}) — the commonest red
    first run.
11. **An expected text is the screen's or the product source's**, as shown (capitals, punctuation, spacing) — the
    case's wording only where it matches; a difference is a Manual case correction (`npm run plan:log -- <plan>
    "<what changed>" --correction "…"`), never the test's guess.

## 2. Naming

Each test as `specs.md` §Titles, §Steps and §Tags say, from its plan block (`spec:draft` writes it so): the title
from the block (a TMS case `<case id> · <title>`, a scenario of a split case `<case id> · S<n> · <what it proves>`),
the case's steps in its order, one scope tag `@regression` (`@smoke` only on the plan's smoke case) — no layer
tag, no severity (the report reads it from the plan) — `tms(<id>)` from {{pack:case-links-call}}, the plan's locks
(registered in the map first, the setup skill §5; each lock its brief's `- Locks:` gives a case is on that case's
tests or their describe before the first run — `qa:gate` refuses one missing), imports from {{pack:app-test-import}}. Report metadata beyond
that as `code.md` §The Allure report says; never Allure code in a spec.

{{pack:api}}

{{pack:ui}}

{{pack:e2e}}

{{pack:visual-checkpoint-layer-visual}}

{{pack:support-pieces}}

## 8. Finish — every layer

1. Remove scratch — probe specs, scripts, discovery dumps, throwaway copies (`01-workflow.md` §Cleanup before
   "done"); say what was removed.
2. **The plan matches the code.** Wherever the test does or checks something other than the plan's step, route or
   `expect` (a check dropped because it assumed the account's data, a field found required), fix the plan's block
   and add a `## Change log` line.
3. `npm run qa:gate` while writing — a finding is fixed the way it says, never dodged (`02-guardrails.md` §Quality
   gate); a finding that looks wrong is a suspected gate bug: the code stays as the rules want it, the summary names it.
4. Next: the verify skill — one `npm run verify` of the specs written (it runs the gate again first), one per part.

**Stop** — the plan is missing or has no ready case for the layer → say so; the plan skill. A needed account, contract
or stand item is missing → the case is `blocked` in the plan with what unblocks it; never worked around.
