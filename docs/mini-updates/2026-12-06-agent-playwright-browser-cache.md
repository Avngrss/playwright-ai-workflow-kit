# Mini-update: agent shell re-downloads Chromium (Cursor sandbox)

**Status:** reviewed 2026-12-07 against 2.1.0 — applied on branch `fix/browser-cache-setup-later-data-confirm`: `preferOsCacheOverSandbox()` in Python `ensureBrowsers` (before `check`) and in `installBrowsers` of both packs; setup skill line in both packs. Not taken: `return 0` in `installBrowsers` — `browsers:install` installs on request, and `playwright install` skips what is there.  
**Seen in:** Python test homes (`--language python`), agent terminal on Windows; same env pattern can affect any AI that runs commands in Cursor’s integrated shell.  
**Not the same as:** `.env` (`UI_BASE_URL`, logins) — agents often confuse the two.  
**See also (same folder):** [2026-12-06-enforcement-gaps-recon.md](./2026-12-06-enforcement-gaps-recon.md) — `Data:` / API setup vs UI setup, guest verify, agent enforcement proposals.

## Symptom

- The agent runs `playwright install`, `npm install`, or `npm run browsers:install` and downloads Chromium again (hundreds of MB), even though `%LOCALAPPDATA%\ms-playwright` already has `chromium-*` for this Playwright version.
- `node scripts/run-tests.mjs --browsers --check` (or the Python pack equivalent) reports `missing: chromium-…` while the OS cache folder lists those builds.

## Cause

Cursor (and similar agent sandboxes) set:

`PLAYWRIGHT_BROWSERS_PATH` → `%TEMP%\cursor-sandbox-cache\<hash>\playwright`

That folder is **empty**. Playwright then treats Chromium as missing. Chromium the user installed earlier lives in the **OS cache** (`%LOCALAPPDATA%\ms-playwright` on Windows).

The kit already partially handles this on **runs**:

| Layer | Existing mitigation |
|-------|---------------------|
| Python | `preferOsCacheOverSandbox()` in `packs/python/scripts/pack/python/run.mjs` (before test runs and before install in `ensureBrowsers`) and `prefer_os_cache_over_sandbox()` in `src/setup/browsers_path.py` (pytest import). |
| TypeScript | `scripts/pack/ts/run.mjs` — `runTests()` and `ensureBrowsers()` (its `check` included) already prefer the OS cache; only `installBrowsers()` did not. |

Gaps that still trigger false “missing” and sandbox installs:

1. **`ensureBrowsers({ check: true })`** (Python pack) — did not call `preferOsCacheOverSandbox()` before `missingChromium()`.
2. **`installBrowsers()`** (Python pack) — did not call `preferOsCacheOverSandbox()`; `npm run browsers:install` could install into the sandbox path.
3. **Agents** run `python -m playwright install` / `npx playwright install` by hand — bypasses the kit; always targets `PLAYWRIGHT_BROWSERS_PATH`.
4. **Playwright MCP** — separate `mcp-chrome-*` installs; not fixed by runner changes.

## Intended behavior

When `PLAYWRIGHT_BROWSERS_PATH` contains `cursor-sandbox-cache` and the **required** Chromium builds exist under the OS cache, unset `PLAYWRIGHT_BROWSERS_PATH` for this process so installs and runs use `ms-playwright`. If the OS cache lacks the build, keep the sandbox path and install there.

## Code changes to apply (Python pack)

File: `packs/python/scripts/pack/python/run.mjs`

1. In `ensureBrowsers`, branch `if (check) { … }` — call `preferOsCacheOverSandbox()` before `missingChromium()`.
2. In `installBrowsers` — call `preferOsCacheOverSandbox()` at start; if only Chromium is requested and `missingChromium()` is empty after that, `return 0`.

File: `packs/python/scripts/pack/python/agents/skills/setup/SKILL.md` (section `pack:add-an-app-a-fresh`)

- After the fresh-clone bullet: not a fresh clone → do not `npm install` again only for browsers.
- Document `PLAYWRIGHT_BROWSERS_PATH` vs `.env`; forbid raw `playwright install`; use `npm run browsers:install` only when a kit run still reports missing Chromium.

Then `npm run agents:sync` in a test home (or document that release includes synced copies).

## Suggested follow-up (TypeScript core)

File: `scripts/pack/ts/run.mjs` — the helper exists and runs in `runTests()` and `ensureBrowsers()` (its `check` included) since 2.x; only `installBrowsers()` lacked it (now added).

## Verify after applying

In Cursor’s agent terminal (where `PLAYWRIGHT_BROWSERS_PATH` is set):

```bash
node -e "import { ensureBrowsers } from './scripts/pack/python/run.mjs'; console.log(ensureBrowsers({ check: true }));"
```

Expect `ready: true` and the correct `chromium-*` / `chromium_headless_shell-*` folder names — **no** download.

## Reference implementation

Validated in a Python test home (2026-12-06): same two edits in `run.mjs` plus the setup skill paragraph. Use that diff when implementing in this repository.