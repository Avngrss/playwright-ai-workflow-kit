# Mini-update notes: agent enforcement gaps (recon, 2026-12-06)

**Status:** reviewed 2026-12-07 against 2.1.0 (see *Review outcome* below).  
**Source:** Python test home recon — Toolshop: Contacts form, Checkout — Cart (implement), Auth — Registration (plan).  
**Intent of kit:** agent runs plan → implement → verify **by skills**; these notes list where **rules exist** but **automation does not force** them (agents often prioritize TMS copy + browser walk instead).

**Related:** [2026-12-06-agent-playwright-browser-cache.md](./2026-12-06-agent-playwright-browser-cache.md) — browsers ≠ `.env` auth.

---

## Review outcome (2026-12-07)

| # | Outcome |
|---|---------|
| 1 | Fixed — `plan:confirm` prints a **UI setup** line per case making its data on the screen (names the API brief's requests); no gate heuristic (too noisy) |
| 2 | Fixed in the setup skill — *Later* after the `auth` block was started takes the block out, so the sign-in smoke is skipped, not red on empty `.env`. No `verify --no-deps`: a skip on empty `.env` in code would turn an empty CI secret green |
| 3, 7, 8 | The executor's error — the rules already say it; nothing changed |
| 4, 6 | Not changed — the mtime check is unreliable; 6 looks stand-specific (Cloudflare) |
| 5 | Fixed — a kit bug, not the executor: the Python gate checked the generated `contract.py` for repeats, so its models (and the clients typed as it types them) failed "never copied"; the generated file is now left out (the TypeScript contract was never checked) |

## Summary for owner (Claude review)

| # | Gap | Rules already say | Missing enforcement | Proposal priority |
|---|-----|-------------------|---------------------|-------------------|
| 1 | Wrong `Data:` (UI setup duplicates sibling UI case) | `data-and-fixtures.md` API setup | Gate silent | **High** |
| 2 | Guest session → full `verify` → smoke block | setup §3.1, verify skill | No `verify --no-deps` | **High** |
| 3 | TMS steps treated as owner/route/Data | `plans.md` §Sources, plan skill §5–6 | Gate/skill text only | **High** |
| 4 | Plan not refreshed after locator drift | `plans.md` §When the product changes | Gate silent | **Medium** |
| 5 | `contract.py` deleted to green gate | `api.md` contract → client | Gate/generator conflict unclear | **Medium** |
| 6 | Intercept 10s vs page open 90s | — | Shared runner/docs | **Medium** |
| 7 | `Owners: API 0` → “never use API client” | `plans.md` §Layers | Wording only | **Low** |
| 8 | Verify skill tail skipped (can-fail, review) | verify skill, stop hook | Partial stop hook | **Medium** |

Executor (Cursor agent / chat model) still **must** follow skills; these gaps explain why **green gate ≠ correct plan/implement** without human confirm.

---

## Finding 1 — `Data: UI setup` vs `API setup` (preconditions)

### Rules

- **`API setup`** — endpoint exists; UI create is its own case (`data-and-fixtures.md`).
- **`UI setup`** — no API, browser-only state, or honest UI path under test.

### Evidence

- **Cart #28** (first plan draft): `UI setup` add on product page while **#26** owns UI add and API brief has `POST /carts`.
- **After human fix:** `API setup` guest cart qty 2 + cleanup; implement used `api_guest_cart_pliers_qty_2` fixture (correct).
- **Registration #3** (plan): `API setup` seed via `POST /users/register` — agent got this right when duplicate email needs existing user.

### Proposals

| Layer | Change |
|-------|--------|
| **Gate** | Warn/fail: `Data: UI setup` + matching verb in `## API brief` + another ready block in **same plan** covering that create on screen. |
| **plan:confirm** | Row: “Precondition duplicates case #N?” |
| **implement skill** | If plan `API setup`, block fixture that repeats sibling UI flow without plan change log. |

---

## Finding 2 — Setup / auth / verify in guest mode

### Rules

- Setup §3.1: (a) auth now (b) user fills `.env` (c) later (d) public — **guest does not mean all-UI data**.
- Verify always runs app smoke before feature specs (script), even when feature is `auth as: none`.

### Evidence

- Empty `TOOLSHOP_*` → smoke fails → verify stops; contacts/cart/registration never run can-fail.
- User chose guest-only; agent still pushed full verify and long smoke copy.

### Proposals

| Layer | Change |
|-------|--------|
| **`scripts/agent/verify.mjs`** | `--no-deps` passthrough (like `run.mjs`): skip smoke phase when user/session marked guest-only. |
| **verify skill** | Document guest finish: `qa:gate` + `test:app … --no-deps --headed` (Cloudflare). |
| **setup skill** | After (c)/(d): record in plan `Scope` or change log — “auth deferred; no full verify until …”. |
| **plan skill** | First message on new app: full §3.1 branch, not one vague login question. |

---

## Finding 3 — TMS scope vs routing (agents copy steps first)

### Rules (explicit **against** TMS-only planning)

- `plans.md` §Sources: TMS basis = **set of cases**, not implementation path.
- `plan/SKILL.md` §5: prove **`Data:` / Preconditions** before confirm; §6: **owner + route from live check**; “data … is preparation, never a check”.
- `plans.md` §Layers: owner = where failure points, **not** TMS step order alone.

**Nothing in rules says TMS steps override `Data:` or routing.**

### Evidence

- Cart #28 first draft: TMS precondition → UI walk → `UI setup`.
- Agents describe skill as “from TMS cases” and stop early.

### Proposals

| Layer | Change |
|-------|--------|
| **plan skill** | Mandatory confirm checklist (printed): per case — Owner | Data source | Route evidence (network yes/no). **Block “Write these n now?”** if any ready case lacks `Data:` tried in §5. |
| **plan:block / gate** | Fail ready block if `- Data:` missing or still contains template `<…>`. |
| **agents/rules** | One-line anti-pattern doc: “TMS steps = manual script; plan = scenarios + Data + routes from live check.” |

---

## Finding 4 — Plan / screen map drift after implement

### Rules

- Locator change with same behaviour → update test **and** screen-map entry; product/locator drift → plan refresh + change log (`plans.md` §When the product changes, `live-app.md`).

### Evidence (Cart implement)

- Product page locators moved to role/text; screen map rewritten; **no** `plan:log` / `## Manual case corrections` for test-id brief vs reality.
- Checkout still data-test — **two locator philosophies** in one feature.

### Proposals

| Layer | Change |
|-------|--------|
| **Gate** | On touched `*_page.py` / `*_test.py`: if `state/screen-map/<app>.md` mtime older than spec or UI brief still says “all test ids” while PO uses role — **warn** “plan refresh?”. |
| **implement skill** | Locator strategy change → require plan UI brief + manual correction line before “done”. |

---

## Finding 5 — OpenAPI contract vs gate (`contract.py` removed)

### Rules

- `api.md`: models from `npm run api:types` → `contract.py`; clients use contract types.

### Evidence

- Agent ran `api:types`, then **deleted `contract.py`** to silence gate duplicate warnings; hand-written Pydantic on client.

### Proposals

| Layer | Change |
|-------|--------|
| **Gate / api:types** | Document single path: generated contract lives in `contract.py`; clients import; gate warns on duplicate **hand** models only when contract exists. |
| **Gate** | Fail deletion of `contract.py` when `## API brief` non-empty and `api:types` configured. |
| **implement skill** | Forbid removing contract to green gate; fix generator/gate rule instead. |

---

## Finding 6 — Intercept timeout vs page readiness

### Evidence

- `product_page.open` waits up to ~90s (CF / load); default `expect_response` / `answers_of` ~10s.
- Failures classified “stand unavailable” while page already open.

### Proposals

| Layer | Change |
|-------|--------|
| **`src/setup/request_capture`** (or app config) | Document: UI specs on slow/CF stands need aligned timeout for intercept listeners, or split steps (open page in step 1; intercept only on action step 2). |
| **implement skill** | After CF noted in plan `Scope`, require shorter path: API setup + open target URL, or single-action intercept steps. |

---

## Finding 7 — `Owners: API 0` misread

### Rules

- Gate already asks: `none · other inputs: … · access: … · contract: …` (`routes.mjs`).
- **API 0** = no `tests/api` **scenario**; fixtures may call API (`data-and-fixtures.md`).

### Proposal

- **Plan template / plan:confirm** bold line: **“API 0 ≠ no API clients in setup.”**
- Optional gate **info** on plan with `API setup` in any block + `API 0` (consistent, not error).

---

## Finding 8 — Verify pipeline tail (can-fail, review, honest summary)

### Rules

- verify: can-fail on changed checks; full independent review for new tests; summary numbers from `verify.json` only.

### Evidence

- Chat said “1 passed” while `run-summary.json` had 3 failed; can-fail skipped when smoke failed.
- Stop hook runs gate but does not force closure of review findings.

### Proposals

| Layer | Change |
|-------|--------|
| **verify skill / test-result template** | If run not started, **forbid** “passed” wording; print `not run` counts. |
| **Stop hook** | If implement session + review findings pasted + files touched → block stop until addressed or “deferred” line. (Heavy — optional.) |

---

## Finding 9 — Registration plan (positive + risks)

**Good (rules followed):**

- #3 `API setup` seed, intercept 409, no `TOOLSHOP_LOGIN`.
- Stand quirks: Cloudflare on UI, API register OK — documented in plan + map.
- TC-1 step 2 → Cannot be automated; TC-44 postponed.

**Watch at implement:**

- #1 session after register — define “authenticated” without smoke.
- CF: may need headed + intercept-heavy paths only.

---

## Finding 10 — Agent hygiene (skills exist; gate partially covers)

- Scratch/probe files — `01-workflow.md` §Cleanup; gate fails `probe-*`, `scratch-*` names.
- Do not treat as kit architecture gap; enforce via cleanup + stop hook listing.

---

## Playwright browsers (separate doc)

[2026-12-06-agent-playwright-browser-cache.md](./2026-12-06-agent-playwright-browser-cache.md) — code changes for Python `run.mjs` + TS parity.

---

## Suggested implementation order (for Claude)

1. Gate warning **Finding 1** (UI setup duplicate) — small `plans.mjs` heuristic.  
2. **`verify --no-deps`** + verify skill guest section (**Finding 2**).  
3. **plan:confirm** checklist **Finding 3** (no new gate logic required).  
4. Contract/gate story **Finding 5** before more API-heavy features.  
5. Browser cache code from browser doc.  
6. Timeouts **Finding 6** — doc first, code if recurring.

---

## Changelog

- **2026-12-06** — contacts + cart; Finding 1–3, browser cross-link.  
- **2026-12-06** — expanded: registration, TMS priority, plan drift, contract, timeouts, verify tail, README index; prioritized table for owner.