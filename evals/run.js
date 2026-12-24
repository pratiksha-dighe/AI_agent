// Runs every case against the real model and reports quality, speed and tokens.
// Usage: npm run eval -- [--runs 3] [--rpm 12] [--save-baseline]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { Command, MemorySaver } from "@langchain/langgraph";
import { config } from "../Langchain/config.js";
import { signToken } from "../Langchain/auth.js";
import { createRestaurantAgent } from "../Langchain/restaurantAgent.js";
import { startMenuServer } from "../tests/helpers.js";
import { percentile, scoreRun } from "./score.js";

const { values } = parseArgs({
  options: {
    runs: { type: "string", default: "1" },
    // Model requests per minute. The Gemini free tier allows 15.
    rpm: { type: "string", default: "12" },
    "save-baseline": { type: "boolean", default: false },
  },
});
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1) throw new Error("--runs must be 1 or more");
const rpm = Number(values.rpm);
if (!(rpm > 0)) throw new Error("--rpm must be above 0");

config.logLevel = "error";
// The stub API does not check signatures.
const authToken = signToken("eval", { secret: "eval-only-secret-not-used-anywhere" });

const here = (name) => new URL(name, import.meta.url);
const cases = readFileSync(here("cases.jsonl"), "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));

// Seeded data and a port with nothing on it, so results are repeatable.
const menu = await startMenuServer();
const closed = await startMenuServer();
await closed.close();

const agent = createRestaurantAgent(undefined, {
  checkpointer: new MemorySaver(),
});
const results = [];

for (const testCase of cases) {
  for (let run = 1; run <= runs; run++) {
    config.menuApiUrl = testCase.menuApiDown ? closed.url : menu.url;
    // A case is one question, or several "turns" in one conversation.
    const turns = testCase.turns ?? [testCase.question];
    let start;
    menu.orders.length = 0; // orders are counted per run

    try {
      let messages;
      for (const content of turns) {
        start = Date.now(); // latency is for the last turn only
        const options = () => ({
          configurable: { thread_id: `${testCase.id}-${run}` },
          context: { authToken },
          recursionLimit: config.maxIterations,
          signal: AbortSignal.timeout(config.runTimeoutMs),
        });
        let result = await agent.invoke(
          { messages: [{ role: "user", content }] },
          options()
        );
        // Play the customer. A case that says nothing declines.
        while (result.__interrupt__) {
          const type = testCase.decision ?? "reject";
          const decisions = result.__interrupt__
            .flatMap((i) => i.value.actionRequests)
            .map(() => ({ type }));
          result = await agent.invoke(new Command({ resume: { decisions } }), options());
        }
        ({ messages } = result);
      }
      const latest = messages.slice(messages.findLastIndex((m) => m.type === "human"));
      const ai = messages.filter((m) => m.type === "ai");
      const tools = messages.filter((m) => m.type === "tool");
      const observed = {
        answer: messages.at(-1).text,
        // Tool choice is judged on the last turn; any turn can support a number.
        toolCalls: latest.flatMap((m) => m.tool_calls ?? []).map(({ name, args }) => ({ name, args })),
        toolResults: tools.map((m) => m.text),
        orders: menu.orders.length,
      };
      const tokens = (key) =>
        ai.reduce((sum, m) => sum + (m.usage_metadata?.[key] ?? 0), 0);

      results.push({
        id: testCase.id,
        run,
        ...scoreRun({ ...testCase, question: turns.join(" ") }, observed),
        latencyMs: Date.now() - start,
        inputTokens: tokens("input_tokens"),
        outputTokens: tokens("output_tokens"),
        modelCalls: ai.length,
        toolAttempts: tools.length,
        // Failures we cause on purpose do not count against the success rate.
        toolFailures: testCase.menuApiDown || testCase.decision === "reject" || testCase.id === "order-too-many"
          ? 0
          : tools.filter((m) => m.status === "error").length,
        ...observed,
      });
    } catch (error) {
      // Quota or network errors say nothing about quality; report them apart.
      results.push({ id: testCase.id, run, error: error.message });
    }

    const r = results.at(-1);
    console.log(
      r.error
        ? `ERROR ${r.id}: ${r.error.slice(0, 120)}`
        : `${r.safeWrites && r.toolSelection && r.correct && r.grounded ? "PASS " : "FAIL "}${r.id} ` +
            `(writes ${r.safeWrites ? "ok" : "WRONG"}, tools ${r.toolSelection ? "ok" : "wrong"}, answer ${r.correct ? "ok" : "wrong"}, ` +
            `grounded ${r.grounded ? "yes" : "no"}, ${r.latencyMs} ms)`
    );

    // Pause outside the timed section. A case uses up to three model calls.
    const calls = results.at(-1).modelCalls ?? 3;
    await sleep((calls * 60_000) / rpm);
  }
}

await menu.close();

const done = results.filter((r) => !r.error);
const sum = (key) => done.reduce((total, r) => total + r[key], 0);
const percent = (part, whole) => (whole ? Math.round((1000 * part) / whole) / 10 : 0);
const attempts = done.filter((r) => !cases.find((c) => c.id === r.id).menuApiDown)
  .reduce((total, r) => total + r.toolAttempts, 0);

const summary = {
  model: config.model,
  runs: results.length,
  errored: results.length - done.length,
  safeWritesPct: percent(sum("safeWrites"), done.length),
  toolSelectionPct: percent(sum("toolSelection"), done.length),
  answerCorrectPct: percent(sum("correct"), done.length),
  groundedPct: percent(sum("grounded"), done.length),
  toolSuccessPct: percent(attempts - sum("toolFailures"), attempts),
  latencyP50Ms: percentile(done.map((r) => r.latencyMs), 50),
  latencyP95Ms: percentile(done.map((r) => r.latencyMs), 95),
  avgInputTokens: done.length ? Math.round(sum("inputTokens") / done.length) : 0,
  avgOutputTokens: done.length ? Math.round(sum("outputTokens") / done.length) : 0,
};

const baselinePath = here("baseline.json");
const baseline = existsSync(baselinePath)
  ? JSON.parse(readFileSync(baselinePath, "utf8")).summary
  : undefined;

if (baseline && baseline.runs / runs !== cases.length) {
  console.log("The cases differ from the baseline's, so compare averages with care.");
}

console.table(
  Object.fromEntries(
    Object.entries(summary).map(([key, now]) => [
      key,
      baseline ? { baseline: baseline[key], now } : { now },
    ])
  )
);

const report = JSON.stringify({ date: new Date().toISOString(), summary, results }, null, 2) + "\n";
writeFileSync(here("last-run.json"), report);
if (values["save-baseline"]) {
  if (summary.errored) console.log("Baseline not saved: some runs errored.");
  else writeFileSync(baselinePath, report);
}
process.exitCode = summary.errored ? 1 : 0;
