import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { MemorySaver } from "@langchain/langgraph";
import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { config } from "../Langchain/config.js";
import { createRestaurantAgent } from "../Langchain/restaurantAgent.js";
import { createSession } from "../Langchain/session.js";
import { startMenuServer } from "./helpers.js";

config.logLevel = "error";

let server;
before(async () => {
  server = await startMenuServer();
  config.menuApiUrl = server.url;
});
after(() => server.close());

const callStock = (id) =>
  new AIMessage({
    content: "",
    tool_calls: [{ name: "getStock", args: { itemid: 1 }, id, type: "tool_call" }],
  });

function setup(turns, options) {
  const model = fakeModel();
  for (const turn of turns) model.respond(turn);
  const agent = createRestaurantAgent(model, {
    checkpointer: new MemorySaver(),
    ...options,
  });
  return { model, agent };
}

// What the model was sent on a given call, without the system prompt.
const sent = (model, call) =>
  model.calls[call].messages
    .filter((message) => message.type !== "system")
    .map((message) => message.text);

test("remembers earlier turns in the same session", async () => {
  const { model, agent } = setup([new AIMessage("one"), new AIMessage("two")]);
  const session = createSession(agent);

  await session.ask("first");
  const { messages: added } = await session.ask("second");

  assert.deepEqual(sent(model, 1), ["first", "one", "second"]);
  assert.deepEqual(added.map((m) => m.text), ["second", "two"]);
});

test("keeps sessions separate", async () => {
  const { model, agent } = setup([new AIMessage("one"), new AIMessage("two")]);

  await createSession(agent).ask("first customer");
  await createSession(agent).ask("second customer");

  assert.deepEqual(sent(model, 1), ["second customer"]);
});

test("sends only the latest turns, keeping tool results with their calls", async () => {
  const { model, agent } = setup(
    [new AIMessage("one"), callStock("a"), new AIMessage("two"), new AIMessage("three")],
    { maxHistoryTurns: 2 }
  );
  const session = createSession(agent);

  await session.ask("first");
  await session.ask("second");
  await session.ask("third");

  const last = model.calls[3].messages.filter((m) => m.type !== "system");
  assert.deepEqual(last.map((m) => m.type), ["human", "ai", "tool", "ai", "human"]);
  assert.equal(last[0].text, "second");
});

test("forgets a failed turn but keeps the ones before it", async () => {
  const { model, agent } = setup([
    new AIMessage("one"),
    callStock("a"),
    new Error("model down"),
    new AIMessage("three"),
  ]);
  const session = createSession(agent);

  await session.ask("first");
  await assert.rejects(session.ask("second"), /model down/);
  await session.ask("third");

  assert.deepEqual(sent(model, 3), ["first", "one", "third"]);
});

test("recovers when the very first turn fails", async () => {
  const { model, agent } = setup([new Error("model down"), new AIMessage("ok")]);
  const session = createSession(agent);

  await assert.rejects(session.ask("first"), /model down/);
  await session.ask("again");

  assert.deepEqual(sent(model, 1), ["again"]);
});
