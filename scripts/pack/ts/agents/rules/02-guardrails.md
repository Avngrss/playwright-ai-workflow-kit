<!-- The TypeScript pack's part of agents/rules/02-guardrails.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:settings -->
Settings reach tests through `playwright.config.ts` and fixtures (`baseURL`, `apiRequestContext`,
  `authHeaders`)

<!-- pack:scrub-reporter -->
`secret-scrub.reporter.ts` (first reporter, even with a command-line `--reporter`)

<!-- pack:type-check -->
`tsc --noEmit`

<!-- pack:type-check-short -->
without `tsc`

<!-- pack:shared-files -->
`src/setup/*.ts` and `src/setup/auth/`, `src/reporting/`,
`src/fixtures/*.ts`, the files `src/assertions/shared/` came with

<!-- pack:own-files -->
an app's `src/setup/<app>/`, `src/fixtures/<app>/`, `src/assertions/<app>/`, and a new helper
several apps need in `src/assertions/shared/` or `src/data/**/shared/`

<!-- pack:env-read -->
`process.env`
