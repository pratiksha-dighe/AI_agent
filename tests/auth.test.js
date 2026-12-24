import test from "node:test";
import assert from "node:assert/strict";
import { signToken, verifyToken } from "../Langchain/auth.js";
import { createRateLimiter } from "../Langchain/rateLimit.js";

const secret = "test-secret-that-is-at-least-32-characters";

// python-api/tests/test_orders.py checks this same token, so both sides agree.
const SHARED =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhc2hhIiwiZXhwIjoyMDAwMDAwMDAwfQ.3VPxHqYZ7K-xyayqWo65QQggUq8ZaRXx9mZGhkrHDAE";

test("signs the token the Python API accepts", () => {
  assert.equal(signToken("asha", { secret, now: 0, ttlSeconds: 2_000_000_000 }), SHARED);
  assert.equal(verifyToken(SHARED, { secret, now: 0 }), "asha");
});

test("rejects tampered, expired and foreign tokens", () => {
  const [header, , signature] = SHARED.split(".");
  const forged = Buffer.from('{"sub":"ravi","exp":2000000000}').toString("base64url");

  assert.equal(verifyToken(`${header}.${forged}.${signature}`, { secret }), null);
  assert.equal(verifyToken(SHARED, { secret, now: 2_000_000_001_000 }), null);
  assert.equal(verifyToken(SHARED, { secret: `${secret}-other` }), null);
  assert.equal(verifyToken("nonsense", { secret }), null);
});

test("allows a set number of requests per customer per window", () => {
  let time = 0;
  const limit = createRateLimiter(2, { now: () => time });

  assert.deepEqual([limit("a"), limit("a"), limit("a"), limit("b")], [0, 0, 60, 0]);
  time = 60_000;
  assert.equal(limit("a"), 0);
});
