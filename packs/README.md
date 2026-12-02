# Language packs

The TypeScript pack lives at the kit's root (`scripts/pack/ts.mjs`, `scripts/pack/ts/`, `src/`, `playwright.config.ts`);
every other language lives in `packs/<language>/`, laid out as it lands in a test home: `npm run kit:use -- <language>`
and the installer's `--language <language>` copy `packs/<language>/X` to `X` (its `ci/` templates stay in the kit) and
take away the files `scripts/pack/ts.files` lists. `packs/python/` is the Python pack (pytest), filled in by parts:
it lists tests (`scripts/pack/python/read_source.py`, ast + tokenize), has the test grammar's decorators
(`src/fixtures/test.py`) and runs them (`scripts/pack/python/run.mjs` → pytest with the kit's plugin
`src/reporting/plugin.py`, which writes the run summary); npm install builds the home's `.venv`. Every member not
filled in yet says so. The contracts every pack keeps: `scripts/pack/contracts.md`.
