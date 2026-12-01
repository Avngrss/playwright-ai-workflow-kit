---
description: "A feature's escaped bugs: the tracker's bugs since the last check, each sorted by whether the suite would catch it"
---
Use Skill: {{skill:verify}} — §11 "Escaped bugs".

For one feature plan: the bugs the map's tracker holds about it since the plan's `- Escaped bugs:` date (six months
back without one), read-only, found by phrases taken from the plan, at most 60 read. Each gets a verdict from reading
the tests — caught · caught weakly · no case · blocked · out of reach · not a product bug — and the changes are grouped:
new case drafts, stronger checks, unblock, a person checks, flags. The suite is not run; the only write is the plan's
`- Escaped bugs:` header line, on the task's branch (`01-workflow.md` §A branch before the first file). Best once a release.

Stronger checks → `/plan <plan path> — <the check to strengthen>` (a refresh) · new cases → the TMS, then `/plan`.

Feature (optional — the skill asks when empty): <plan path | the feature's name>
