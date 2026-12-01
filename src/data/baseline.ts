/**
 * A baseline period (agents/rules/data-and-fixtures.md §A baseline period): what the app must show for a closed past
 * period — figures a person checked once against something other than the app (another system, a count by hand) and
 * signed off. A test compares the app's answer for that period with them exactly; the plan names it on its `Data:`
 * line. A value changes only in a plan refresh, with the reason in its Change log — never to turn a test green. Kept
 * in `src/data/datasets/<app>/<feature>.baseline.ts`; `qa:gate` checks the sign-off. Not a screenshot's visual baseline.
 */
export interface BaselinePeriod<T> {
  /** What the figures belong to, as the plan names it: the account, the shop, the report. */
  scope: string;
  /** The closed period, both days included (YYYY-MM-DD) — it ends before today, so nothing new lands in it. */
  period: { from: string; to: string };
  /** When the figures were checked, by whom (a role, never a name), and against what. */
  signedOff: { on: string; by: string; how: string };
  /** What the app must show for that period. */
  values: T;
}

/** A baseline period as data — its type asks for every part of the sign-off. */
export const baseline = <T>(value: BaselinePeriod<T>): BaselinePeriod<T> => value;
