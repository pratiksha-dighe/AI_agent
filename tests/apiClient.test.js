import test from "node:test";
import assert from "node:assert/strict";
import { config } from "../Langchain/config.js";
import { getJson } from "../Langchain/apiClient.js";
import { MENU, startMenuServer } from "./helpers.js";

config.logLevel = "error";

async function withServer(handler, run) {
  const server = await startMenuServer(handler);
  config.menuApiUrl = server.url;
  try {
    await run(server);
  } finally {
    await server.close();
  }
}

test("returns parsed JSON", () =>
  withServer(undefined, async () => {
    assert.deepEqual(await getJson("/menu"), MENU);
  }));

test("reports an HTTP error", () =>
  withServer(
    (_req, res) => {
      res.statusCode = 500;
      res.end();
    },
    () => assert.rejects(getJson("/menu"), /returned HTTP 500/)
  ));

test("gives up on a slow API", () =>
  withServer(
    () => {}, // never responds
    async () => {
      config.apiTimeoutMs = 100;
      await assert.rejects(getJson("/menu"), /timed out after 100 ms/);
    }
  ));

test("reports an unreachable API", async () => {
  const server = await startMenuServer();
  await server.close(); // nothing listens on this port now
  config.menuApiUrl = server.url;
  config.apiTimeoutMs = 5000;
  await assert.rejects(getJson("/menu"), /unreachable/);
});
