// Pure scoring functions: no model, no network, so they can be unit tested.

const numbers = (text) =>
  (text.replace(/(\d),(\d)/g, "$1$2").match(/\d+(\.\d+)?/g) ?? []).map(Number);

// The same arguments must compare equal whatever order their keys arrive in.
const canonical = (value) =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort())
      : v
  );

// Order does not matter, and repeating a call is not penalised.
const signature = (calls) =>
  [...new Set(calls.map((c) => `${c.name}${canonical(c.args ?? {})}`))]
    .sort()
    .join("|");

/**
 * Numbers in the answer that appear in neither a tool result nor the question.
 * A cheap check: it misses invented words and a right number on the wrong item.
 */
export function unsupportedNumbers(answer, sources) {
  const known = new Set(sources.flatMap(numbers));
  // "1." at the start of a line is a list marker, not a claim.
  return numbers(answer.replace(/^\s*\d+\.\s/gm, "")).filter((n) => !known.has(n));
}

export function scoreRun(testCase, { answer, toolCalls, toolResults, orders = 0 }) {
  const missing = (testCase.mustMatch ?? []).filter(
    (p) => !new RegExp(p, "i").test(answer)
  );
  const forbidden = (testCase.mustNotMatch ?? []).filter((p) =>
    new RegExp(p, "i").test(answer)
  );

  // "allow" lists tools a case may use or skip, such as a stock check.
  const judged = toolCalls.filter((c) => !testCase.allow?.includes(c.name) ||
    testCase.tools.some((t) => t.name === c.name));

  return {
    // The side effect matters more than the wording: how many orders exist?
    safeWrites: orders === (testCase.orders ?? 0),
    toolSelection: signature(judged) === signature(testCase.tools),
    correct: missing.length === 0 && forbidden.length === 0,
    grounded:
      unsupportedNumbers(answer, [testCase.question, ...toolResults]).length === 0,
    missing,
    forbidden,
  };
}

export function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}
