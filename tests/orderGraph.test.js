import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Command } from "@langchain/langgraph";
import { config } from "../Langchain/config.js";
import { createOrderGraph } from "../Langchain/orderGraph.js";
import { startMenuServer } from "./helpers.js";

config.logLevel = "error";

let server;
beforeEach(async () => {
  server = await startMenuServer();
  config.menuApiUrl = server.url;
});
afterEach(() => server.close());

const options = (thread = "t") => ({
  configurable: { thread_id: thread },
  context: { authToken: "test-token" },
});
// A fake extractor stands in for the model.
const graphFor = (items, notOnMenu = []) =>
  createOrderGraph({ extract: async () => ({ items, notOnMenu }) });

test("asks first, then orders once", async () => {
  const graph = graphFor([{ itemId: 1, quantity: 1 }, { itemId: 1, quantity: 1 }]);

  const paused = await graph.invoke({ request: "tikka" }, options());
  assert.match(paused.__interrupt__[0].value, /2 x Paneer Tikka[\s\S]*₹500/);
  assert.equal(server.orders.length, 0);

  const done = await graph.invoke(new Command({ resume: true }), options());
  assert.equal(done.outcome, "Order #1 placed. Total: ₹500");
  assert.equal(server.orders.length, 1);
});

test("orders nothing when declined", async () => {
  const graph = graphFor([{ itemId: 1, quantity: 1 }]);
  await graph.invoke({ request: "tikka" }, options());

  const done = await graph.invoke(new Command({ resume: false }), options());

  assert.equal(done.outcome, "Nothing was ordered.");
  assert.equal(server.orders.length, 0);
});

test("explains problems without asking for approval", async () => {
  const graph = graphFor([{ itemId: 2, quantity: 6 }], ["pizza"]);

  const result = await graph.invoke({ request: "biryani and pizza" }, options());

  assert.equal(result.__interrupt__, undefined);
  assert.match(result.outcome, /pizza is not on the menu\. Only 5 of Chicken Biryani/);
});

test("retries a lost reply with the same key", async () => {
  const keys = [];
  const flaky = await startMenuServer((req, res) => {
    const reply = (body) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(body));
    };
    if (req.url === "/menu") return reply([{ id: 1, name: "Paneer Tikka", price: 250 }]);
    if (req.url === "/stock/1") return reply({ stock: 10 });
    keys.push(req.headers["idempotency-key"]);
    if (keys.length === 1) return req.socket.destroy(); // the reply is lost
    reply({ id: 7, total: 250 });
  });
  config.menuApiUrl = flaky.url;

  try {
    const graph = graphFor([{ itemId: 1, quantity: 1 }]);
    await graph.invoke({ request: "tikka" }, options());
    const done = await graph.invoke(new Command({ resume: true }), options());

    assert.match(done.outcome, /Order #7/);
    assert.equal(keys.length, 2);
    assert.equal(keys[0], keys[1]);
  } finally {
    await flaky.close();
  }
});
