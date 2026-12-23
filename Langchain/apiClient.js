// @ts-check
import { config } from "./config.js";
import { logger } from "./logger.js";

/**
 * Call the restaurant API, giving up after a timeout.
 * Error messages are written for the model to read, so they say what happened.
 * An error without a status means no response arrived.
 *
 * @param {string} path for example "/menu"
 * @param {{ method?: string, body?: unknown, headers?: Record<string, string> }} [options]
 */
export async function requestJson(path, { method = "GET", body, headers } = {}) {
  const url = new URL(path, config.menuApiUrl);
  const start = Date.now();
  const log = (level, fields) =>
    logger[level]("api_request", {
      method,
      path,
      durationMs: Date.now() - start,
      ...fields,
    });

  try {
    const response = await fetch(url, {
      method,
      headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(config.apiTimeoutMs),
    });

    if (!response.ok) {
      // The API explains refusals, such as "Only 5 of ... in stock".
      const detail = await response.json().then((b) => b.detail, () => undefined);
      const reason = typeof detail === "string" ? `: ${detail}` : "";
      const error = new Error(`Restaurant API returned HTTP ${response.status}${reason}`);
      throw Object.assign(error, { status: response.status });
    }

    // The timeout also covers reading the body.
    const data = await response.json();
    log("debug", { status: response.status });
    return data;
  } catch (error) {
    const message =
      error.name === "TimeoutError"
        ? `Restaurant API timed out after ${config.apiTimeoutMs} ms`
        : error.message === "fetch failed"
          ? "Restaurant API is unreachable"
          : error.message;

    log("warn", { error: message });
    throw Object.assign(new Error(message, { cause: error }), {
      status: error.status,
    });
  }
}

/** @param {string} path */
export const getJson = (path) => requestJson(path);
