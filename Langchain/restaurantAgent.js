// Builds the agent without running it, so the CLI, tests and evals share it.
import { createAgent, humanInTheLoopMiddleware } from "langchain";
import { ChatGoogle } from "@langchain/google";
import { z } from "zod";
import { getMenuTool, getStockTool } from "./tools.js";
import { describeAction, orderTools, WRITE_TOOLS } from "./orderTools.js";
import { config, requireApiKey } from "./config.js";
import { buildPrompt } from "./prompt.js";
import { limitHistory } from "./history.js";

export function createModel() {
  return new ChatGoogle({
    model: config.model,
    apiKey: requireApiKey(),
    temperature: 0,
    maxRetries: config.modelMaxRetries,
  });
}

// Every write tool pauses the run until the customer decides.
const requireApproval = () =>
  humanInTheLoopMiddleware({
    interruptOn: Object.fromEntries(
      WRITE_TOOLS.map((name) => [
        name,
        { allowedDecisions: ["approve", "reject"], description: describeAction },
      ])
    ),
  });

// Pass a fake model in tests (dependency injection).
// A checkpointer gives the agent memory, one history per thread id. Approval
// needs that memory to pause and resume, so without it there is no ordering.
export function createRestaurantAgent(
  model = createModel(),
  { checkpointer, maxHistoryTurns = config.maxHistoryTurns } = {}
) {
  const ordering = Boolean(checkpointer);
  const tools = [getMenuTool, getStockTool, ...(ordering ? orderTools : [])];
  const middleware = [
    limitHistory(maxHistoryTurns),
    ...(ordering ? [requireApproval()] : []),
  ];

  return createAgent({
    model,
    tools,
    systemPrompt: buildPrompt({ ordering }),
    middleware,
    checkpointer,
    // Per-run values for tools that are not part of the saved conversation.
    contextSchema: z.object({ authToken: z.string().optional() }),
  });
}
