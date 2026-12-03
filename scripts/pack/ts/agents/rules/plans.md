<!-- The TypeScript pack's part of agents/rules/plans.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:api-route-check -->
the bound client, `answerOf` + `expect` in the step

<!-- pack:journey-spec -->
`tests/e2e/<app>/<area>/<journey>.e2e.spec.ts`

<!-- pack:known-bug-mark -->
(`src/fixtures/reporting.fixture.ts`)

<!-- pack:answer-to-routes -->
| `intercept <METHOD> <path> → <status>? (sent: … ·)? (query: … ·)? <fields> · screen <token>=<kind>, …` | the gesture's answer holds the result | `answerTo(<answer path>, () => <page>.<action>(…), { has, sent, query, status })`, then the screen |
| `… → <status>? check: <rule>[(<args>)] · screen …` | stand data nobody knows beforehand | `answerTo(…, { check: <rule> })` (an API scenario: the rule called on its answer) |

<!-- pack:rule-name-example -->
`totalsAddUp`

<!-- pack:group-spec-file -->
`tests/<layer>/<app>/<area>/<feature>/<feature>-<group>.<layer>.spec.ts`
