# Language packs

The TypeScript pack lives at the kit's root (`scripts/pack/ts.mjs`, `scripts/pack/ts/`, `src/`, `playwright.config.ts`);
every other language lives in `packs/<language>/`, laid out as it lands in a test home: `npm run kit:use -- <language>`
and the installer's `--language <language>` copy `packs/<language>/X` to `X` (its `ci/` templates stay in the kit) and
take away the files `scripts/pack/ts.files` lists. `packs/python/` is a skeleton: the pack interface with "not
implemented yet" errors, filled in by the Python pack (pytest). The contracts every pack keeps: `scripts/pack/contracts.md`.
