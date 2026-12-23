// @ts-check
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { config } from "./config.js";

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

/**
 * One JSON object per line, on stderr, so stdout holds only program output.
 * Pass metadata only: no API keys, prompts or customer text.
 *
 * @param {keyof typeof LEVELS} level
 * @param {string} event
 * @param {Record<string, unknown>} [fields]
 */
function write(level, event, fields = {}) {
  if (LEVELS[level] < LEVELS[config.logLevel]) return;
  process.stderr.write(
    JSON.stringify({ time: new Date().toISOString(), level, event, ...fields }) +
      "\n"
  );
}

export const logger = {
  debug: (event, fields) => write("debug", event, fields),
  info: (event, fields) => write("info", event, fields),
  warn: (event, fields) => write("warn", event, fields),
  error: (event, fields) => write("error", event, fields),
};

/**
 * A callback handler observes model and tool calls without changing them.
 * Create one per request, so every line carries that request's id.
 */
export class LoggingCallbackHandler extends BaseCallbackHandler {
  name = "logging";
  /** @type {Map<string, { start: number, tool?: string }>} */
  runs = new Map();

  /** @param {string} requestId */
  constructor(requestId) {
    super();
    this.requestId = requestId;
  }

  handleChatModelStart(_llm, _messages, runId) {
    this.runs.set(runId, { start: Date.now() });
  }

  handleLLMEnd(output, runId) {
    const usage = output.generations?.[0]?.[0]?.message?.usage_metadata;
    this.finish("info", "model_call", runId, {
      status: "success",
      inputTokens: usage?.input_tokens,
      outputTokens: usage?.output_tokens,
    });
  }

  handleLLMError(error, runId) {
    this.finish("error", "model_call", runId, {
      status: "error",
      error: error.message,
    });
  }

  handleToolStart(tool, _input, runId, _parent, _tags, _meta, runName) {
    this.runs.set(runId, {
      start: Date.now(),
      tool: runName ?? tool.id?.at(-1),
    });
  }

  handleToolEnd(_output, runId) {
    this.finish("info", "tool_call", runId, { status: "success" });
  }

  handleToolError(error, runId) {
    this.finish("warn", "tool_call", runId, {
      status: "error",
      error: error.message,
    });
  }

  finish(level, event, runId, fields) {
    const run = this.runs.get(runId);
    this.runs.delete(runId);
    logger[level](event, {
      requestId: this.requestId,
      tool: run?.tool,
      durationMs: run && Date.now() - run.start,
      ...fields,
    });
  }
}
