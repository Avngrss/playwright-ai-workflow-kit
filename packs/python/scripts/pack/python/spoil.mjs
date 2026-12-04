/**
 * What `npm run can-fail:pick` asks of the language (scripts/pack/contracts.md §can-fail:pick), for Python: a check's
 * expectation — what it compares against, its subject aside — whether a line states an expected value, and a
 * mechanical spoil of one check line (`expect(…)` matchers, `assert … == …`).
 */

/** Where the bracket at `open` closes — strings and `#` comments skipped; -1 when it never closes. */
function closeOf(text, open) {
  const pair = { "(": ")", "[": "]", "{": "}" };
  const stack = [];
  for (let at = open; at < text.length; at += 1) {
    const char = text[at];
    if (char === "#") {
      const end = text.indexOf("\n", at);
      if (end === -1) return -1;
      at = end;
    } else if (char === '"' || char === "'") {
      const triple = text.startsWith(char.repeat(3), at);
      const quote = triple ? char.repeat(3) : char;
      for (at += quote.length; at < text.length && !text.startsWith(quote, at); at += 1) if (text[at] === "\\") at += 1;
      at += quote.length - 1;
    } else if (pair[char]) stack.push(pair[char]);
    else if (char === stack.at(-1)) {
      stack.pop();
      if (!stack.length) return at;
    }
  }
  return -1;
}

const SUBJECT = /(?<![.\w])expect\s*\(/;

/**
 * What a check expects, whitespace dropped: an `expect(…)`'s matcher chain and its values (the subject and message
 * inside `expect(…)` are a locator, not an expectation); an `assert` or an answer check whole.
 */
export function expectationOf(check) {
  const subject = SUBJECT.exec(check);
  if (!subject) return check.replace(/\s+/g, "");
  const close = closeOf(check, subject.index + subject[0].length - 1);
  return (close === -1 ? check : check.slice(close + 1)).replace(/\s+/g, "");
}

/** A line outside a check that states an expected value: `expected_total = …`, `shown_cart(…)`. */
export const statesExpected = (line) => /\bexpected\w*\b|\bshown_\w+\s*\(/i.test(line);

const SWAPS = [
  [/\.to_be_disabled\(\)/, ".to_be_enabled()"],
  [/\.to_be_enabled\(\)/, ".to_be_disabled()"],
  [/\.to_be_visible\(\)/, ".to_be_hidden()"],
  [/\.to_be_hidden\(\)/, ".to_be_visible()"],
  [/\.to_be_checked\(\)/, ".not_to_be_checked()"],
  [/\bis True\b/, "is False"],
  [/\bis False\b/, "is True"],
  [/==\s*True\b/, "== False"],
  [/==\s*False\b/, "== True"],
];
const TEXT_MATCHER = /\.(?:not_)?(?:to_have_text|to_contain_text|to_have_value|to_have_url|to_have_title|to_have_attribute)\(/;

/** The last plain quoted text (no f-string) between two offsets of a line, with " (spoiled)" added — or undefined. */
function spoilQuoted(line, from, to) {
  const inside = line.slice(from, to);
  const quoted = [...inside.matchAll(/(?<!\w)([rRbBfF]{0,2})(["'])((?:\\.|(?!\2)[^\\])*)\2/g)].filter(([, prefix]) => !/f/i.test(prefix)).at(-1);
  if (!quoted) return undefined;
  const at = from + quoted.index + quoted[0].length - 1;
  return `${line.slice(0, at)} (spoiled)${line.slice(at)}`;
}

/**
 * One check line spoiled by a swap — to_be_disabled ↔ to_be_enabled, to_be_visible ↔ to_be_hidden, `is True` ↔
 * `is False`, to_have_count(n) / `== n` → n + 1, the matcher's (or the `==` comparison's) last plain quoted text +
 * " (spoiled)" — or undefined when no swap applies.
 */
export function spoilOf(line) {
  for (const [pattern, swap] of SWAPS) if (pattern.test(line)) return line.replace(pattern, swap);
  const count = /\.to_have_count\(\s*(\d+)\s*\)/.exec(line);
  if (count) return line.replace(count[0], `.to_have_count(${Number(count[1]) + 1})`);
  const matcher = TEXT_MATCHER.exec(line);
  if (matcher) {
    const open = matcher.index + matcher[0].length - 1;
    const close = closeOf(line, open);
    return spoilQuoted(line, open, close === -1 ? line.length : close + 1);
  }
  // assert <subject> == <expected>[, "<message>"]: the expected side only, never the message.
  const compared = /^\s*assert\b.*?(==|!=)\s*/.exec(line);
  if (!compared) return undefined;
  const from = compared.index + compared[0].length;
  const message = /,\s*f?["'][^"']*["']\s*$/.exec(line.slice(from));
  const to = message ? from + message.index : line.length;
  const number = /^(-?\d+)(\s*)$/.exec(line.slice(from, to));
  if (number) return `${line.slice(0, from)}${Number(number[1]) + 1}${number[2]}${line.slice(to)}`;
  return spoilQuoted(line, from, to);
}
