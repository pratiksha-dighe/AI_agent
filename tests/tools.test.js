import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { config } from "../Langchain/config.js";
import { getStockTool } from "../Langchain/tools.js";
import { startMenuServer } from "./helpers.js";

config.logLevel = "error";

let server;
before(async () => {
  server = await startMenuServer();
  config.menuApiUrl = server.url;
});
after(() => server.close());

test("returns stock for a known item", async () => {
  const result = JSON.parse(await getStockTool.invoke({ itemid: 1 }));
  assert.deepEqual(result, { id: 1, name: "Paneer Tikka", stock: 10 });
});

test("says when an item does not exist", async () => {
  const result = JSON.parse(await getStockTool.invoke({ itemid: 99 }));
  assert.equal(result.error, "Item not found");
});

test("rejects arguments that break the schema", async () => {
  for (const args of [{}, { itemid: "1" }, { itemid: 1.5 }, { itemid: -1 }]) {
    await assert.rejects(getStockTool.invoke(args), /schema/);
  }
});

test("fails when the API errors, instead of reporting no item", async () => {
  const broken = await startMenuServer((_req, res) => {
    res.statusCode = 500;
    res.end();
  });
  config.menuApiUrl = broken.url;
  try {
    await assert.rejects(getStockTool.invoke({ itemid: 1 }), /HTTP 500/);
  } finally {
    config.menuApiUrl = server.url;
    await broken.close();
  }
});
