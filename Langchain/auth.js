// @ts-check
// Signed tokens (JWT, HS256). The signature proves the server issued the token,
// so a caller cannot choose who they are. python-api/auth.py checks them too.
// Written with node:crypto to show the steps; in production use a library.
import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "./config.js";

export const CUSTOMER_ID = /^[A-Za-z0-9_-]{1,64}$/;

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const decode = (text) => JSON.parse(Buffer.from(text, "base64url").toString());
const signature = (signed, secret) =>
  createHmac("sha256", secret).update(signed).digest("base64url");

function requireSecret(secret) {
  if (!secret) throw new Error("Set AUTH_SECRET (at least 32 characters) in .env");
  return secret;
}

/** Stands in for a login service: issues a token for a customer. */
export function signToken(
  customerId,
  { secret = config.authSecret, ttlSeconds = 3600, now = Date.now() } = {}
) {
  if (!CUSTOMER_ID.test(customerId)) throw new Error("Invalid customer id");
  const exp = Math.floor(now / 1000) + ttlSeconds;
  const signed = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: customerId, exp })}`;
  return `${signed}.${signature(signed, requireSecret(secret))}`;
}

/** Returns the customer id, or null if the token cannot be trusted. */
export function verifyToken(token, { secret = config.authSecret, now = Date.now() } = {}) {
  const key = requireSecret(secret);
  const [header, payload, given, extra] = String(token).split(".");
  if (!given || extra !== undefined) return null;

  const expected = Buffer.from(signature(`${header}.${payload}`, key));
  const received = Buffer.from(given);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return null;
  }

  try {
    const { sub, exp } = decode(payload);
    if (decode(header).alg !== "HS256") return null;
    if (!Number.isInteger(exp) || exp * 1000 <= now) return null;
    return typeof sub === "string" && CUSTOMER_ID.test(sub) ? sub : null;
  } catch {
    return null;
  }
}
