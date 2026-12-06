# Mini-update notes: agent enforcement gaps (recon, 2025-12-06)

**Status:** documentation / proposals — review with kit owner; implement gate or skill changes only after confirm.  
**Source:** Python test home recon (Toolshop guest suites: Contacts form, Checkout — Cart).  
**Related (same folder):** [2025-12-06-agent-playwright-browser-cache.md](./2025-12-06-agent-playwright-browser-cache.md) — Cursor `PLAYWRIGHT_BROWSERS_PATH` vs OS cache; do not mix with `.env` auth.

---

## Summary

Rules and skills already state the intended behaviour (`agents/rules/data-and-fixtures.md` §Data sources, `agents/skills/setup/SKILL.md`, plan `Data:` lines). Recon showed agents **often skip those steps** until a human catches the plan. That is **executor failure**, not missing policy text.

The kit **weak spot** is **enforcement**: `qa:gate` checks shape (routes, layout, map) but **does not judge** whether `Data:` chose the right source when another choice is clearly better under the written rules.

---

## Finding 1 — `Data: UI setup` vs `API setup` (preconditions)

### What the rules already say

- **`API setup`** — create via endpoint when it exists; faster/stable; **the UI create flow should be its own UI case** (`data-and-fixtures.md`).
- **`UI setup`** — when there is no API, no access, or state exists only in the browser.

### What happened (Cart plan, case #28)

- TMS precondition: “user has a product in cart”; case steps start on the cart page (quantity change).
- Another ready case in the **same plan** (#26) already covers **add from product page** (UI).
- API brief lists `POST /carts`, `POST /carts/{cartId}` from live intercepts.
- Agent’s first plan draft: `Data: UI setup` — add via product page, then open `/checkout`.
- After human review: corrected to `Data: API setup` — guest cart with qty 2 via POST, browser opens `/checkout`; cleanup on API-created cart.

### Why agents default to UI setup

1. TMS steps are visible UI only — no “create cart via API” line.
2. Live plan walk was browser-only — agent copies the path it just walked.
3. **`Owners: API 0`** misread as “never call API” instead of “no separate API **test** scenario” (fixtures/setup still use clients).
4. **Gate green** — `UI setup` is syntactically valid; no warning that precondition duplicates a sibling UI case.

### Proposed hardening (pick any subset)

| Layer | Proposal | Severity |
|-------|----------|----------|
| **Gate (`scripts/gate/plans.mjs` or cases)** | Warn or fail when a block has `Data: UI setup` whose text describes create/add that matches an endpoint in `## API brief` **and** another ready block in the same plan tests that create/add on screen (same verb family: cart create, add line, place order, etc.). Message: cite `data-and-fixtures.md` — use **API setup** for precondition; keep UI case for the flow under test. | should-fix |
| **Plan skill** | Before confirm: explicit row per case — precondition source (stand / API setup / UI setup / none); one line “guest session ≠ no API in fixtures”. | should-fix |
| **Plan confirm output** | Flag “precondition duplicates case #N UI path” when detected. | nit |
| **Implement skill** | If plan says `API setup`, refuse `UI setup` in fixture unless plan change log entry. | optional |

**Not a rule change** — the table in `data-and-fixtures.md` is already correct. This is **automation of judgment** gate does not do today.

---

## Finding 2 — Setup / auth process trimmed (guest mode)

### Rules

- `setup/SKILL.md` §3.1 — offer (a) set up auth (b) user fills `.env` (c) later (d) not required (public).
- Guest choice **(a)/(d)** does **not** mean “all data via UI only”; it means **no sign-in smoke / no credentials in chat** for this run.

### What happened

- Agent asked vaguely about login once or skipped full setup branch; ran `npm run verify` → blocked on empty `TOOLSHOP_*` and smoke while feature was `auth as: none`.
- User intent: **guest-only** — plan without sign-in is correct; **verify** still pulls smoke by design until creds or a documented guest verify path.

### Proposed hardening

| Layer | Proposal |
|-------|----------|
| **Verify script** | Optional `npm run verify -- --no-deps` (mirror `test:app --no-deps`) for guest-only finishes — document in verify skill. |
| **Setup skill** | After user picks guest/defer: one summary line — “smoke/verify full app deferred; per-feature finish = gate + `test:app … --no-deps` (+ headed if Cloudflare)”. |
| **Workflow asking** | Plan must record auth choice in plan header or change log when user sets session mode in chat. |

---

## Finding 3 — Agent hygiene (not kit design gaps)

Observed in recon; **address via skills + cleanup gate**, not new architecture:

- Dropped verify tail (can-fail, independent review) after a single green `--no-deps` run.
- Left scratch/probe files until late — `01-workflow.md` §Cleanup.
- Confused **green gate** with **semantic plan correctness** (Finding 1).

---

## Playwright browsers in agent shells (keep in one place)

Full write-up: **[2025-12-06-agent-playwright-browser-cache.md](./2025-12-06-agent-playwright-browser-cache.md)**.

**Operator checklist for agents**

- Do **not** run raw `playwright install` / `npx playwright install` to “fix” missing browser when Cursor sets `PLAYWRIGHT_BROWSERS_PATH` to an empty `cursor-sandbox-cache`.
- Prefer kit: `npm run browsers:install` only when a kit check still reports missing Chromium **after** OS-cache preference (Python: `prefer_os_cache_over_sandbox` / `run.mjs`; TS core: mirror pending per browser doc).
- **`.env`** is URLs and login **names** — not browser install paths.

---

## How to use this doc

1. Owner reviews proposals in **Finding 1–2** — promote to gate/skill PR or reject with reason.
2. Test homes on branch `docs/mini-update-playwright-browser-cache` can link here from README or `getting-started.md` if useful.
3. Re-run recon after changes: Cart #28 plan should fail or warn on reintroduced `UI setup` for cart precondition.

---

## Changelog

- **2025-12-06** — initial notes from Toolshop guest recon (contacts + cart).