/**
 * What `npm run can-fail:pick` asks of the language (scripts/pack/contracts.md §can-fail:pick): a check's
 * expectation — what it compares against, its subject aside — whether a line states an expected value, and a
 * mechanical spoil of one check line. Core finds the changed tests and checks from the test list; only these read code.
 */
import { closeOf } from "./reader.mjs";

const SUBJECT = /(?<![.\w$])expect(?:\.soft|\.poll)?\s*\(/;

/**
 * What a check expects, whitespace dropped: an `expect(…)`'s matcher chain and its values (the subject and message
 * inside `expect(…)` are a locator, not an expectation); an answer check (`answerTo(…)`) whole.
 */
export function expectationOf(check) {
  const subject = SUBJECT.exec(check);
  if (!subject) return check.replace(/\s+/g, "");
  const close = closeOf(check, subject.index + subject[0].length - 1);
  return (close === -1 ? check : check.slice(close + 1)).replace(/\s+/g, "");
}

/** A line outside a check that states an expected value: `const expectedTotal = …`, `shownCart(…)`. */
export const statesExpected = (line) => /\bexpected\w*\b|\bshown[A-Z]\w*\s*\(/i.test(line);

const SWAPS = [
  [/\.toBeDisabled\(\)/, ".toBeEnabled()"],
  [/\.toBeEnabled\(\)/, ".toBeDisabled()"],
  [/\.toBeVisible\(\)/, ".toBeHidden()"],
  [/\.toBeHidden\(\)/, ".toBeVisible()"],
  [/\.toBeChecked\(\)/, ".not.toBeChecked()"],
  [/\.toBe\(\s*true\s*\)/, ".toBe(false)"],
  [/\.toBe\(\s*false\s*\)/, ".toBe(true)"],
];
const TEXT_MATCHER = /\.(?:not\.)?(?:toHaveText|toContainText|toHaveValue|toHaveURL|toHaveTitle|toHaveAttribute|toBe|toEqual|toStrictEqual|toContain|toMatch)\(/;

/**
 * One check line spoiled by a swap — toBeDisabled ↔ toBeEnabled, toBeVisible ↔ toBeHidden, toBe(true) ↔ toBe(false),
 * toHaveCount(n) → n + 1, the matcher's last plain quoted text + " (spoiled)" — or undefined when no swap applies.
 */
export function spoilOf(line) {
  for (const [pattern, swap] of SWAPS) if (pattern.test(line)) return line.replace(pattern, swap);
  const count = /\.toHaveCount\(\s*(\d+)\s*\)/.exec(line);
  if (count) return line.replace(count[0], `.toHaveCount(${Number(count[1]) + 1})`);
  const matcher = TEXT_MATCHER.exec(line);
  if (!matcher) return undefined;
  const open = matcher.index + matcher[0].length - 1;
  const close = closeOf(line, open);
  const inside = line.slice(open, close === -1 ? line.length : close + 1);
  const quoted = [...inside.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)].filter(([, quote, body]) => !(quote === "`" && body.includes("${"))).at(-1);
  if (!quoted) return undefined;
  const at = open + quoted.index + quoted[0].length - 1;
  return `${line.slice(0, at)} (spoiled)${line.slice(at)}`;
}
