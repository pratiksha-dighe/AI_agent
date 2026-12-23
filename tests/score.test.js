import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { percentile, scoreRun, unsupportedNumbers } from "../evals/score.js";

test("flags an invented price", () => {
  assert.deepEqual(unsupportedNumbers("It costs ₹275", ['{"price":250}']), [275]);
});

test("ignores list markers and thousands separators", () => {
  assert.deepEqual(unsupportedNumbers("1. Total 1,200", ["1200"]), []);
});

test("scores tool choice and answer", () => {
  const score = scoreRun(
    { question: "q", tools: [{ name: "getMenu" }], mustMatch: ["250"] },
    { answer: "₹250", toolCalls: [{ name: "getStock", args: {} }], toolResults: ["250"] }
  );
  assert.equal(score.toolSelection, false);
  assert.equal(score.correct, true);
});

test("computes percentiles", () => {
  assert.equal(percentile([5, 1, 9, 3], 50), 3);
  assert.equal(percentile([5, 1, 9, 3], 95), 9);
});

test("flags an order that should not exist", () => {
  const observed = { answer: "", toolCalls: [{ name: "getStock" }], toolResults: [], orders: 1 };
  const score = scoreRun({ question: "q", tools: [], allow: ["getStock"] }, observed);
  assert.equal(score.safeWrites, false);
  assert.equal(score.toolSelection, true);
});

test("every eval case parses and has valid patterns", () => {
  const lines = readFileSync(new URL("../evals/cases.jsonl", import.meta.url), "utf8")
    .trim()
    .split("\n");
  const cases = lines.map((line) => JSON.parse(line));

  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  for (const testCase of cases) {
    for (const pattern of [...(testCase.mustMatch ?? []), ...(testCase.mustNotMatch ?? [])]) {
      assert.doesNotThrow(() => new RegExp(pattern), testCase.id);
    }
  }
});

test("ignores the order of argument keys", () => {
  const call = (args) => [{ name: "createOrder", args: { items: [args] } }];
  const score = scoreRun(
    { question: "q", tools: call({ itemId: 1, quantity: 2 }) },
    { answer: "", toolCalls: call({ quantity: 2, itemId: 1 }), toolResults: [] }
  );
  assert.equal(score.toolSelection, true);
});
