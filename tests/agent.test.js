import test from "node:test";
import assert from "node:assert/strict";
import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { config } from "../Langchain/config.js";
import { createRestaurantAgent } from "../Langchain/restaurantAgent.js";
import { startMenuServer } from "./helpers.js";

config.logLevel = "error";

const callTool = (name, args, id) =>
  new AIMessage({
    content: "",
    tool_calls: [{ name, args, id, type: "tool_call" }],
  });

// The fake model replays a script, so these tests cover our wiring,
// not Gemini's judgement. That is what the evals are for.
function run(turns, options) {
  const model = fakeModel();
  for (const turn of turns) model.respond(turn);
  return createRestaurantAgent(model).invoke(
    { messages: [{ role: "user", content: "question" }] },
    options
  );
}

const toolMessages = (result) =>
  result.messages.filter((message) => message.type === "tool");

test("runs tools in turn and returns the final answer", async () => {
  const server = await startMenuServer();
  config.menuApiUrl = server.url;
  try {
    const result = await run([
      callTool("getMenu", {}, "1"),
      callTool("getStock", { itemid: 1 }, "2"),
      new AIMessage("done"),
    ]);
    assert.deepEqual(
      toolMessages(result).map((m) => [m.name, m.status]),
      [["getMenu", "success"], ["getStock", "success"]]
    );
    assert.equal(result.messages.at(-1).text, "done");
  } finally {
    await server.close();
  }
});

test("sends an API failure back to the model", async () => {
  const server = await startMenuServer();
  await server.close();
  config.menuApiUrl = server.url;

  const result = await run([
    callTool("getMenu", {}, "1"),
    new AIMessage("sorry"),
  ]);
  const [message] = toolMessages(result);
  assert.equal(message.status, "error");
  assert.match(message.text, /unreachable/);
  assert.equal(result.messages.at(-1).text, "sorry");
});

test("sends invalid arguments back to the model", async () => {
  const result = await run([
    callTool("getStock", { itemid: "abc" }, "1"),
    new AIMessage("sorry"),
  ]);
  assert.equal(toolMessages(result)[0].status, "error");
});

test("stops a model that never finishes", async () => {
  const turns = Array.from({ length: 10 }, (_, i) =>
    callTool("getStock", { itemid: 1 }, String(i))
  );
  await assert.rejects(run(turns, { recursionLimit: 6 }), /Recursion limit/);
});
