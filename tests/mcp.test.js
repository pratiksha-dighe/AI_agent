import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startMenuServer } from "./helpers.js";

let api;
let client;
before(async () => {
  api = await startMenuServer();
  client = new Client({ name: "test", version: "1.0.0" });
  // Starts the server as a real client would, so stray output would break it.
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL("../mcp/server.js", import.meta.url))],
      env: { MENU_API_URL: api.url, LOG_LEVEL: "debug" },
      stderr: "ignore",
    })
  );
});
after(async () => {
  await client.close();
  await api.close();
});

test("offers only read-only tools", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name), ["getMenu", "getStock"]);
});

test("returns menu and stock", async () => {
  const menu = await client.callTool({ name: "getMenu" });
  assert.match(menu.content[0].text, /Paneer Tikka/);

  const stock = await client.callTool({ name: "getStock", arguments: { itemId: 3 } });
  assert.equal(JSON.parse(stock.content[0].text).stock, 8);
});

test("reports failures as tool errors", async () => {
  const missing = await client.callTool({ name: "getStock", arguments: { itemId: 99 } });
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /404/);

  const invalid = await client.callTool({ name: "getStock", arguments: { itemId: -1 } });
  assert.equal(invalid.isError, true);
});
