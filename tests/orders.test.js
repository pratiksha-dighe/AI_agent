import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { MemorySaver } from "@langchain/langgraph";
import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { config } from "../Langchain/config.js";
import { createRestaurantAgent } from "../Langchain/restaurantAgent.js";
import { createSession } from "../Langchain/session.js";
import { createOrderTool } from "../Langchain/orderTools.js";
import { startMenuServer } from "./helpers.js";

config.logLevel = "error";

let server;
beforeEach(async () => {
  server = await startMenuServer();
  config.menuApiUrl = server.url;
});
afterEach(() => server.close());

const ORDER = { items: [{ itemId: 1, quantity: 2 }] };
const callOrder = () =>
  new AIMessage({
    content: "",
    tool_calls: [{ name: "createOrder", args: ORDER, id: "call-1", type: "tool_call" }],
  });

function setup(turns) {
  const model = fakeModel();
  for (const turn of turns) model.respond(turn);
  const agent = createRestaurantAgent(model, { checkpointer: new MemorySaver() });
  return { model, session: createSession(agent, { authToken: "test-token" }) };
}

test("pauses before ordering, with a code-built summary", async () => {
  const { session } = setup([callOrder()]);

  const { approvals } = await session.ask("two paneer tikka");

  assert.equal(server.orders.length, 0);
  assert.match(approvals[0].description, /2 x Paneer Tikka at ₹250/);
  assert.match(approvals[0].description, /Total: ₹500/);
});

test("places one order after approval", async () => {
  const { session } = setup([callOrder(), new AIMessage("placed")]);
  await session.ask("order");

  const { messages, approvals } = await session.decide(true);

  assert.equal(server.orders.length, 1);
  assert.deepEqual(approvals, []);
  assert.equal(messages.at(-1).text, "placed");
});

test("places nothing when the customer declines", async () => {
  const { session } = setup([callOrder(), new AIMessage("ok")]);
  await session.ask("order");

  const { messages } = await session.decide(false);

  assert.equal(server.orders.length, 0);
  assert.match(messages.find((m) => m.type === "tool").text, /declined/);
});

test("needs a decision before the next question", async () => {
  const { session } = setup([callOrder()]);
  await session.ask("order");
  await assert.rejects(session.ask("hello"), /pending approval/);
});

test("remembers a placed order even if the reply fails", async () => {
  const { model, session } = setup([
    callOrder(),
    new Error("model down"),
    new AIMessage("order 1"),
  ]);
  await session.ask("order");
  await assert.rejects(session.decide(true), /model down/);

  await session.ask("did my order go through?");

  const sent = model.calls.at(-1).messages;
  assert.equal(server.orders.length, 1);
  assert.match(sent.find((m) => m.type === "tool").text, /"total":500/);
});

test("sending the same tool call twice creates one order", async () => {
  const call = { id: "call-9", name: "createOrder", args: ORDER, type: "tool_call" };
  const options = {
    configurable: { thread_id: "t" },
    context: { authToken: "test-token" },
  };

  await createOrderTool.invoke(call, options);
  await createOrderTool.invoke(call, options);

  assert.equal(server.orders.length, 1);
});

test("refuses to order without a signed-in customer", async () => {
  const call = { id: "c", name: "createOrder", args: ORDER, type: "tool_call" };
  await assert.rejects(
    createOrderTool.invoke(call, { configurable: { thread_id: "t" } }),
    /No customer/
  );
});

test("an agent without memory cannot order", async () => {
  const model = fakeModel().respond(callOrder()).respond(new AIMessage("cannot"));
  const result = await createRestaurantAgent(model).invoke({
    messages: [{ role: "user", content: "order" }],
  });

  assert.equal(server.orders.length, 0);
  assert.equal(result.messages.find((m) => m.type === "tool").status, "error");
});

test("retries a lost reply with the same key", async () => {
  const keys = [];
  const slow = await startMenuServer((req, res) => {
    keys.push(req.headers["idempotency-key"]);
    if (keys.length === 1) return; // the first reply never arrives
    res.setHeader("content-type", "application/json");
    res.end('{"id":1}');
  });
  config.menuApiUrl = slow.url;
  config.apiTimeoutMs = 100;

  try {
    const call = { id: "c", name: "createOrder", args: ORDER, type: "tool_call" };
    await createOrderTool.invoke(call, {
      configurable: { thread_id: "t" },
      context: { authToken: "test-token" },
    });
    assert.deepEqual(keys, ["t:c", "t:c"]);
  } finally {
    config.apiTimeoutMs = 5000;
    await slow.close();
  }
});
