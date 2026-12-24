// @ts-check
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

// Resolve .env from the project root, so it loads whatever folder you run from.
// Variables already set in the environment take precedence.
dotenv.config({
  path: fileURLToPath(new URL("../.env", import.meta.url)),
  quiet: true,
});

const positiveInt = z.coerce.number().int().positive();

const schema = z.object({
  geminiApiKey: z.string().min(1).optional(),
  model: z.string().min(1).default("gemini-3.5-flash-lite"),
  modelMaxRetries: z.coerce.number().int().min(0).default(2),
  runTimeoutMs: positiveInt.default(60_000),
  menuApiUrl: z.url().default("http://127.0.0.1:8000"),
  apiTimeoutMs: positiveInt.default(5_000),
  // Graph steps, not model calls. Approval adds a step to every round.
  maxIterations: positiveInt.default(25),
  maxHistoryTurns: positiveInt.default(10),
  // Stand-in for a signed-in user until there is authentication.
  customerId: z.string().min(1).max(100).default("demo-customer"),
  logLevel: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

// An empty variable (FOO=) counts as not set.
const env = (/** @type {string} */ name) => process.env[name] || undefined;

export const config = schema.parse({
  geminiApiKey: env("GEMINI_API_KEY") ?? env("geminiapi_key"),
  model: env("GEMINI_MODEL"),
  modelMaxRetries: env("MODEL_MAX_RETRIES"),
  runTimeoutMs: env("RUN_TIMEOUT_MS"),
  menuApiUrl: env("MENU_API_URL"),
  apiTimeoutMs: env("MENU_API_TIMEOUT_MS"),
  maxIterations: env("MAX_ITERATIONS"),
  maxHistoryTurns: env("MAX_HISTORY_TURNS"),
  customerId: env("CUSTOMER_ID"),
  logLevel: env("LOG_LEVEL"),
});

// Checked only where a model is created, so tools and tests run without a key.
export function requireApiKey() {
  if (!config.geminiApiKey) {
    throw new Error(
      "Missing Gemini API key. Set GEMINI_API_KEY in .env at the project root."
    );
  }
  return config.geminiApiKey;
}
