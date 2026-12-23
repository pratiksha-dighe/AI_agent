import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const configUrl = new URL("../Langchain/config.js", import.meta.url).href;
const root = fileURLToPath(new URL("..", import.meta.url));

// config is read once at import, so each case needs a fresh process.
function load(env) {
  const code = `const { config } = await import("${configUrl}");
    console.log(JSON.stringify(config));`;
  return spawnSync(process.execPath, ["--input-type=module", "-e", code], {
    cwd: root,
    env: { PATH: process.env.PATH, ...env },
    encoding: "utf8",
  });
}

test("rejects an invalid value at startup", () => {
  const result = load({ MENU_API_TIMEOUT_MS: "abc" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /apiTimeoutMs/);
});

test("ignores another program's API_TIMEOUT_MS", () => {
  const result = load({ API_TIMEOUT_MS: "900000", MENU_API_TIMEOUT_MS: "" });
  assert.equal(JSON.parse(result.stdout).apiTimeoutMs, 5000);
});
