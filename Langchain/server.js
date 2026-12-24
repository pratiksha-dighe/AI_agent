// HTTP chat API: npm run server
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import { z } from "zod";
import { verifyToken } from "./auth.js";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { createRateLimiter } from "./rateLimit.js";
import { createRestaurantAgent } from "./restaurantAgent.js";
import { createSession, SessionStateError } from "./session.js";

const MAX_BODY_BYTES = 10_000;

// Strict objects: a field we do not expect, such as a customer id, is refused.
const routes = {
  "/chat": z.strictObject({
    sessionId: z.uuid().optional(),
    message: z.string().trim().min(1).max(2000),
  }),
  "/chat/approve": z.strictObject({
    sessionId: z.uuid(),
    approvalId: z.string().min(1).max(100),
    approved: z.boolean(),
  }),
};

class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "Request is too large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new HttpError(400, "Body must be JSON");
  }
}

/** @param agent an agent created with a checkpointer */
export function createChatServer(
  agent,
  { rateLimit = createRateLimiter(config.rateLimitPerMinute) } = {}
) {
  // Two runs on one conversation would interleave its history.
  const busy = new Set();

  async function handle(req) {
    if (req.method === "GET" && req.url === "/health") return { status: "ok" };

    const schema = req.method === "POST" && Object.hasOwn(routes, req.url) && routes[req.url];
    if (!schema) throw new HttpError(404, "Not found");

    const authToken = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    const customerId = authToken && verifyToken(authToken);
    if (!customerId) {
      throw new HttpError(401, "Not signed in", { "www-authenticate": "Bearer" });
    }

    const retryAfter = rateLimit(customerId);
    if (retryAfter) {
      throw new HttpError(429, "Too many requests", { "retry-after": String(retryAfter) });
    }

    const body = schema.safeParse(await readJson(req));
    if (!body.success) throw new HttpError(400, "Invalid request");

    const { sessionId = randomUUID(), message, approved, approvalId } = body.data;
    // The customer id is part of the key, so nobody can open another's session.
    const threadId = `${customerId}:${sessionId}`;
    if (busy.has(threadId)) throw new HttpError(409, "Still working on the last message");

    busy.add(threadId);
    try {
      const session = createSession(agent, { threadId, authToken });
      const result =
        req.url === "/chat"
          ? await session.ask(message)
          : await session.decide(approved, approvalId);
      const waiting = result.approvals.length > 0;

      return {
        sessionId,
        reply: waiting ? null : result.messages.at(-1).text,
        approval: waiting
          ? {
              id: result.approvalId,
              actions: result.approvals.map(({ name, description }) => ({ name, description })),
            }
          : null,
      };
    } finally {
      busy.delete(threadId);
    }
  }

  return createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };

    try {
      send(200, await handle(req));
    } catch (error) {
      if (error instanceof HttpError) {
        return send(error.status, { error: error.message }, error.headers);
      }
      if (error instanceof SessionStateError) {
        return send(409, { error: error.message });
      }
      // Details go to the log, not to the caller.
      logger.error("request_failed", { error: error.message });
      send(502, { error: "Could not complete the request. Check your orders before retrying." });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!config.authSecret) {
    throw new Error("Set AUTH_SECRET (at least 32 characters) in .env");
  }
  const agent = createRestaurantAgent(undefined, {
    checkpointer: SqliteSaver.fromConnString(config.chatDbPath),
  });
  // Local only. Put a TLS-terminating proxy in front before exposing it.
  createChatServer(agent).listen(config.chatPort, "127.0.0.1", () =>
    logger.info("chat_server_started", { port: config.chatPort })
  );
}
