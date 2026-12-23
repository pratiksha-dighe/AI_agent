// @ts-check
import { config } from "./config.js";
import { logger } from "./logger.js";

/**
 * GET a JSON resource from the restaurant API, giving up after a timeout.
 * Error messages are written for the model to read, so they say what happened.
 *
 * @param {string} path for example "/menu"
 */
export async function getJson(path) {
  const url = new URL(path, config.menuApiUrl);
  const start = Date.now();
  const log = (level, fields) =>
    logger[level]("api_request", {
      path,
      durationMs: Date.now() - start,
      ...fields,
    });

  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(config.apiTimeoutMs),
    });

    if (!response.ok) {
      throw new Error(`Restaurant API returned HTTP ${response.status}`);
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
    throw new Error(message, { cause: error });
  }
}
