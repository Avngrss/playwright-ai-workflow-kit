<!-- The Python pack's part of agents/skills/verify/SKILL.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:find-the-real-cause -->
### 8.5 Find the real cause

**UI and E2E** — re-inspect before you patch, as `live-app.md` §Healing a locator drift says: the failure's
artifacts (its folder under `test-results/`, the report's `error-context` — the page's snapshot at the failure —,
`.venv` python `-m playwright show-trace <trace.zip>`), then **the saved-session script first** (outside `tests/`,
the role's `state/<app>.<role>.<host>.session.json` as its storage state, deleted after), the Playwright MCP for what
it cannot settle (an element's current role, name and test id, a changed flow). Gone as the plan documents → §8.4;
else the smallest change in the Page Object (or component) and its screen-map entry (`live-app.md` §The screen map),
an E2E journey staying visible in its spec.

**API — the real answer** (`api.md` §When the contract drifts):
1. Repeat the failing request once outside the test only when the report shows too little: the app's client, the
   role's headers (`npm run auth:sign-in -- <app> <role>` first when the saved credentials expired); a probe longer
   than one line is a scratch script in a temp folder, removed after; never print a token, a cookie or a password.
2. Status and fields against the plan's case and the contract: both agree, the server differs → **possible bug**
   (§8.3) · the contract changed → **drift** (§8.4) · the test wrong against an unchanged contract (a payload field,
   a path, a header, a stale lookup) → fix it.
3. At the real layer: the request in its client, the payload in its builder, the item or search in the app's finder
   (`Data:` + a change-log line), the role's wiring in its fixture; never a status widened (`in (200, 201)`) or a
   field check dropped.
4. Sign-in or access (401 / 403, `invalid_grant`, a refused token) → no test change: the account or the API
   credential source (the setup skill §3.7 failure table); a refused password is never retried.

<!-- pack:the-smallest-fix -->
### 8.7 The smallest fix

Only what `code.md` §Healing allows, nothing it forbids; never `pytest.mark.xfail` (§8.3 instead).

<!-- pack:can-fail -->
**Can fail** — one `--can-fail` per test whose check this run wrote or changed (when: `02-guardrails.md` §Never
fitted to the product; a locator-only fix needs none — the light review checks its scope). Spoil the expected value
inside the test's own assertion: in UI or E2E the screen's (the data `shown_<block>` is built from —
`shown_addresses(replace(address, city="Nowhere"))` — the expected text or state), in API the answer's (a `has=`
value, the error code); never the data the test makes or sends nor a helper it calls first; a text → another word,
not the same one recased; a stand-data rule (`check=`) → a copy of the answer one figure off
(`totals_add_up({**answer, "total": answer["total"] + 1})`). Passed whole, `--can-fail <spec>:<line>=<the whole line
as spoiled>`; verify puts every line back, each file's hash proven, before the run.

<!-- pack:type-checker -->
`pyright`

<!-- pack:raw-runner -->
`pytest`

<!-- pack:runner-config -->
`pyproject.toml`'s pytest settings, the root `conftest.py` or the kit's plugin

<!-- pack:use-member -->
`@use(role="member")`

<!-- pack:report-spec-line -->
report_ui_test.py:58

<!-- pack:report-rule-name -->
`totals_add_up`

<!-- pack:expect-stand-data -->
`expect_stand_data`
