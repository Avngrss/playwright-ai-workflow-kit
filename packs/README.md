# Language packs

The TypeScript pack lives at the kit's root (`scripts/pack/ts.mjs`, `scripts/pack/ts/`, `src/`, `playwright.config.ts`);
every other language lives in `packs/<language>/`, laid out as it lands in a test home. `npm run kit:use -- <language>`
and the installer's `--language <language>` copy `packs/<language>/X` to `X` and take away the files
`scripts/pack/ts.files` lists; an update compares a home with the kit's files as its language has them. `ci/` (the
CI templates the installer writes) and this file stay in the kit. The contracts every pack keeps:
`scripts/pack/contracts.md`.

`packs/python/` — the Python pack (pytest):

| Part | Where |
|---|---|
| Packages, pytest and pyright settings | `pyproject.toml` — `npm install` builds `.venv` from it (uv when on PATH, else venv + pip) |
| The test list | `scripts/pack/python/read_source.py` (ast + tokenize), `reader.mjs` |
| Runs | `scripts/pack/python/run.mjs` → pytest with the kit's plugin `src/reporting/plugin.py` (projects, tags, locks, retries, the run summary) |
| Fixtures and support | `src/fixtures/`, `src/setup/`, `src/assertions/shared/`, `src/data/` |
| Gate rules, hooks, agent texts | `scripts/pack/python/gate/`, `hooks.mjs`, `agents/` |
| CI | `ci/github/playwright.yml`, `ci/gitlab/gitlab-ci.yml` |

Its tests: `bin/test/python-*.test.mjs` (they need Python 3.11+; without it they skip).
