# Backlog

Ideas for the kit, not planned for a release.

## Branch verification mode

- **Story checks on a branch** — a story checked before merge: one test per acceptance criterion, in `.story.`
  specs, each tagged with its ticket.
- **A story support kit** — a network monitor, simulated failures, a run identity for the checks of one story.
- **Adopting a story's checks** — after release they join the regression: by hand, and automatically in a full
  regression run.
- **Story coverage by ticket** — which criteria of a ticket have a passing check.
- **A mode picker** — at the start, choose between the regression and checking a branch.

## Local runs

- **Run profiles, local and stand** — `LOCAL_<NAME>` values for an app on the developer's machine;
  `@local-only` / `@stand-only` with a reason for a test that runs only on one.
- **Auth state per host and port** — session files named by host and port, so several apps run on one machine.

## Playwright 1.66

- **Upgrade first** — TS (`^1.64.1`) and the Python pack (`>=1.64,<1.65`) together, then `kit:test` and both
  demos. Watch: actions on `inert` elements wait (1.65), unrendered text leaves accessible names (1.65), API
  `params` append to the query (1.65), a cookie's default path (1.66), Python-only regex refused (1.66).
- **Retries by condition** (1.66) — retry stand errors (502–504, connection reset, the answer timeout), never a
  failed check (CI 2 tries, a machine 1). The rules come from `scripts/report/causes.json`, for both packs
  (Python: `--only-rerun`). The summary tells a stand hiccup from an unstable test. Not `deferred`: our second
  pass does that.
- **Failures only on the console** (1.65) — the `failures` reporter instead of `list` (Python `-q -rf`): less to read
  for the agent on a large green run. The run summary is our own reporter's, not the json's.
- **Aria snapshots in traces** (1.63) — `trace:read` prints the aria tree at the failed step. Check trace size.
- **Shuffled order now and then** (1.64) — `--shuffle <seed>` finds tests that lean on each other's data.
