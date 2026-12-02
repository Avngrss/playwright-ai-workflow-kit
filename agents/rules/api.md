---
description: {{pack:description}}
globs: {{pack:globs}}
alwaysApply: false
---

# API tests and clients

## Principles

- API tests use requests and responses only — no Page Objects, components or UI patterns, no browser; headers
  come from `authHeaders` (`specs.md` §Signing in).
- `apiRequestContext` targets the test's app API (its `.env` name from the map); paths are relative, no
  leading slash (`orders/42`).
- Statuses, fields and messages come from the plan and the contract (the map's registered Swagger/OpenAPI
  docs). An undocumented status or message is never guessed — the case is `blocked`.

{{pack:bound-clients}}

## Tests

- An API scenario is what no screen shows — another input of a rule, access the page never tries, the
  contract, a file's content (`plans.md` §Layers); a person's scenario is never written here again "to check
  the data". Its route names the fields to check; a `check: <rule>` route calls that rule on the answer.
- One primary API action per test; setup and cleanup calls are fine and stay visibly setup. Several business
  actions in one test only when the workflow itself is the case, named so.
- HTTP checks in the step: `const order = await answerOf(orders.create(payload))` reads `{ status, body, says }`
  without judging, then `expect(order.status, order.says).toBe(201)` and checks of `order.body` (`code.md`
  §Checks in the step). Never `expect(res.status())` + `res.json()` + checks; the older `expectJson` /
  `expectStatus` stay only in older tests.
- Check the case's essential fields with real expected values (`code.md` §Checks; a rejection:
  `specs.md` §One step proves one thing).

## When the contract drifts

Observed behaviour contradicts the plan (a status, a field, a message) → stop: it is a plan change, not a heal
(`plans.md` §When the product changes). A heal touches only test mechanics: fixture wiring, payload shape
against an unchanged contract, setup isolation, a right answer moved (the same fields at another path — the
client's path and the plan's route, like a locator).

{{pack:response-schemas}}

## API collections (Bruno)

- Collections are planning input, never a source of tests: OpenAPI/Swagger is the contract (it
  wins), the reviewed plan decides what is automated, `tests/api/**` implements it. Bruno and OpenAPI
  disagree → report the drift, never guess which is right; no field, status or behaviour inferred from a
  collection alone. Its examples may inform payloads and builders, never replace contract checks.
- Curated team collections live in `collections/bruno/<service-or-domain>/`; personal and debug ones stay
  out, and so do secrets and environment files with real values — Bruno variables use the map's `.env` names.
- A destructive or stateful request (DELETE, payment, order creation, user mutation, admin operations) is
  automated only with plan approval and its cleanup or isolation defined first.
- Planning from a collection (the plan skill §4.4) compares collections, OpenAPI, plans and `tests/api/**`:
  requests covered, not planned, planned but untested, tests without a source, OpenAPI/Bruno mismatches,
  destructive requests without cleanup.
