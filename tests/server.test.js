import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemorySaver } from "@langchain/langgraph";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { signToken } from "../Langchain/auth.js";
import { config } from "../Langchain/config.js";
import { createRateLimiter } from "../Langchain/rateLimit.js";
import { createRestaurantAgent } from "../Langchain/restaurantAgent.js";
import { createChatServer } from "../Langchain/server.js";
import { createSession } from "../Langchain/session.js";
import { startMenuServer } from "./helpers.js";

config.logLevel = "error";
config.authSecret = "test-secret-that-is-at-least-32-characters";

const asha = signToken("asha");
const ravi = signToken("ravi");

let menu;
let chats;
beforeEach(async () => {
  menu = await startMenuServer();
  config.menuApiUrl = menu.url;
  chats = [];
});
afterEach(async () => {
  for (const chat of chats) chat.closeAllConnections(), chat.close();
  await menu.close();
});

const callOrder = () =>
  new AIMessage({
    content: "",
    tool_calls: [
      { name: "createOrder", args: { items: [{ itemId: 1, quantity: 2 }] }, id: "call-1", type: "tool_call" },
    ],
  });

async function start(turns, { checkpointer = new MemorySaver(), ...options } = {}) {
  const model = fakeModel();
  for (const turn of turns) model.respond(turn);
  const agent = createRestaurantAgent(model, { checkpointer });
  const chat = createChatServer(agent, options);
  chats.push(chat);
  await new Promise((resolve) => chat.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${chat.address().port}`;

  const post = async (path, body, token = asha) => {
    const response = await fetch(url + path, {
      method: "POST",
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
  return { model, agent, post };
}

const approve = (first, approved = true) => ({
  sessionId: first.body.sessionId,
  approvalId: first.body.approval.id,
  approved,
});

test("refuses callers without a valid token, before any model call", async () => {
  const { model, post } = await start([]);
  const expired = signToken("asha", { ttlSeconds: -1 });

  for (const token of [null, "nonsense", expired]) {
    assert.equal((await post("/chat", { message: "hi" }, token)).status, 401);
  }
  assert.equal(model.calls.length, 0);
});

test("rejects invalid bodies", async () => {
  const { post } = await start([]);

  assert.equal((await post("/chat", "not json")).status, 400);
  assert.equal((await post("/chat", { message: "" })).status, 400);
  assert.equal((await post("/chat", { message: "hi", customerId: "ravi" })).status, 400);
  assert.equal((await post("/chat", { message: "x".repeat(20_000) })).status, 413);
});

test("limits requests per customer", async () => {
  const { post } = await start([new AIMessage("a"), new AIMessage("b")], {
    rateLimit: createRateLimiter(1),
  });

  assert.equal((await post("/chat", { message: "one" })).status, 200);
  const limited = await post("/chat", { message: "two" });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
  assert.equal((await post("/chat", { message: "one" }, ravi)).status, 200);
});

test("orders only after approval of the current request", async () => {
  const { post } = await start([callOrder(), new AIMessage("done")]);
  const first = await post("/chat", { message: "order" });

  assert.equal(first.body.reply, null);
  assert.match(first.body.approval.actions[0].description, /Total: ₹500/);
  assert.equal(menu.orders.length, 0);
  const again = { sessionId: first.body.sessionId, message: "more" };
  assert.equal((await post("/chat", again)).status, 409);
  assert.equal((await post("/chat/approve", { ...approve(first), approvalId: "old" })).status, 409);

  const done = await post("/chat/approve", approve(first));
  assert.equal(done.body.reply, "done");
  assert.equal(menu.orders.length, 1);
  assert.equal((await post("/chat/approve", approve(first))).status, 409);
});

test("another customer cannot see or approve a session", async () => {
  const { model, post } = await start([callOrder(), new AIMessage("hello ravi")]);
  const first = await post("/chat", { message: "asha's secret order" });

  assert.equal((await post("/chat/approve", approve(first), ravi)).status, 409);
  await post("/chat", { sessionId: first.body.sessionId, message: "hi" }, ravi);

  assert.equal(menu.orders.length, 0);
  assert.doesNotMatch(JSON.stringify(model.calls.at(-1).messages), /secret order/);
});

test("a waiting approval survives a restart, and no token is stored", async () => {
  const folder = mkdtempSync(join(tmpdir(), "chat-"));
  const database = join(folder, "chat.db");

  try {
    const before = SqliteSaver.fromConnString(database);
    const one = await start([callOrder()], { checkpointer: before });
    const first = await one.post("/chat", { message: "order" });
    before.db.close();

    const after = SqliteSaver.fromConnString(database); // a "new process"
    const two = await start([new AIMessage("done")], { checkpointer: after });
    const done = await two.post("/chat/approve", approve(first));

    assert.equal(done.body.reply, "done");
    assert.equal(menu.orders.length, 1);

    const stored = readdirSync(folder).map((f) => readFileSync(join(folder, f), "latin1")).join("");
    assert.match(stored, /Paneer|order/);
    assert.ok(!stored.includes(asha) && !stored.includes(asha.split(".")[2]));
    after.db.close();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("repairs a conversation left mid-tool-call by a crash", async () => {
  const model = fakeModel().respond(new AIMessage("fine"));
  const agent = createRestaurantAgent(model, { checkpointer: new MemorySaver() });
  const thread = { configurable: { thread_id: "crashed" } };
  await agent.updateState(thread, { messages: [new HumanMessage("order"), callOrder()] });

  await createSession(agent, { threadId: "crashed" }).ask("did it work?");

  const sent = model.calls[0].messages;
  assert.equal(sent.find((m) => m.type === "tool")?.status, "error");
});
