---
description: "A TMS suite's coverage: each case automated, to rework or not automated"
---
Use Skill: {{skill:verify}} — §9 "Coverage".

Read-only: every case of a TMS suite as automated (owners, last run) · automated · to rework (a scenario tested
twice, written before routing) · not automated (why, since when, what unblocks it) · inconsistent — from the TMS,
`npm run suite:coverage -- --app <app> --table`, the plans and each test's last result (kept until a later run holds the
test). No TMS, or a plan without TMS ids → that plan's own scenarios and counts (`withoutTmsSummary`). A test whose case
link is built in code is "link unread" (`linkUnread`): no case counts it until its link names the case number.

Red tests or a change instead? One or two → `/heal <spec>:<line> …` · three or more, or a CI run → `/triage` · a named
product or rule change → `/plan <plan path> — <what changed>`.

TMS folder link (optional — the skill asks when empty): <link>
