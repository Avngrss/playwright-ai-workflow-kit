---
description: "Write the tests of a plan's ready cases"
---
Use Skill: {{skill:implement}}

Writes the plan's ready cases whole — every scenario one test in its owner's folder (its `Level:`), each started with
`npm run spec:draft -- <plan> <#>` and checking what its `Route:` names (a journey plan → its E2E spec), skipping
what is automated; locators and requests from the plan's screen map (`state/screen-map/<app>.md`), the browser only for what it lacks; `Layer: visual` adds or checks a screenshot checkpoint (§6); API tests only → the short list of
§3. A test being written is tried alone (`npm run test:app -- <app> <spec>:<line> --retries=0`); then the verify
skill: one `npm run verify` per part.

Red tests or a change instead? A named product or rule change → `/plan <plan path> — <what changed>` (a refresh) ·
one or two red tests → `/heal <spec>:<line> …` · three or more, or a CI run → `/triage`.

Plan: `specs/<app>/<area>/<feature>/<feature>.md` or `specs/e2e/<app>/<area>/<journey>.md`
Cases (optional — default: every ready case not automated yet): <case numbers or ids>
Layer (optional): <visual — a screenshot checkpoint | API only> (otherwise each case on the owners its blocks name, whole)
Approve baseline (visual only): <yes | no — default no>
