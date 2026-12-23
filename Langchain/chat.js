
import { randomUUID } from "node:crypto";
import { ChatGoogle } from "@langchain/google/node";

import {
  SystemMessage,
  HumanMessage,
  ToolMessage,
} from "@langchain/core/messages";

import { getMenuTool, getStockTool } from "./tools.js";
import { config, requireApiKey } from "./config.js";
import { logger, LoggingCallbackHandler } from "./logger.js";
import { SYSTEM_PROMPT } from "./prompt.js";

const model = new ChatGoogle({
  model: config.model,
  apiKey: requireApiKey(),
  maxRetries: config.modelMaxRetries,
});

const tools = [getMenuTool, getStockTool];

// Make tools available to Gemini
const modelWithTools = model.bindTools(tools);

// Map tool names to actual LangChain tools
const toolsByName = {
  getMenu: getMenuTool,
  getStock: getStockTool,
};

const question =
  process.argv.slice(2).join(" ") ||
  "Check stock for Paneer Tikka and Chicken Biryani.";

const MAX_ITERATIONS = config.maxIterations;

const requestId = randomUUID();
// One time budget and one log context for the whole run.
const runOptions = {
  signal: AbortSignal.timeout(config.runTimeoutMs),
  callbacks: [new LoggingCallbackHandler(requestId)],
};

async function runAgent() {
  // Step 1: Initialize conversation history
  const messages = [
    new SystemMessage(SYSTEM_PROMPT),

    new HumanMessage(question),
  ];

  // Step 2: Agent loop
  for (
    let iteration = 1;
    iteration <= MAX_ITERATIONS;
    iteration++
  ) {
    console.log(`\n========== ITERATION ${iteration} ==========`);

    // Step 3: Invoke Gemini through LangChain
    const response = await modelWithTools.invoke(messages, runOptions);

    // Step 4: Check tool calls
    const functionCalls = response.tool_calls ?? [];

    if (functionCalls.length === 0) {
      console.log("\n========== FINAL ANSWER ==========");
      console.log(response.text || response.content);
      return;
    }

    console.log(
      "Gemini requested tools:",
      functionCalls.map((call) => call.name)
    );

    // Step 5: Add Gemini's response to conversation history
    messages.push(response);

    // Step 6: Execute requested tools
    const toolMessages = await Promise.all(
      functionCalls.map(async (functionCall) => {
        console.log("\nExecuting:", functionCall.name);
        console.log("Arguments:", functionCall.args);

        const selectedTool = toolsByName[functionCall.name];

        if (!selectedTool) {
          throw new Error(
            `Unknown tool: ${functionCall.name}`
          );
        }

        const result = await selectedTool.invoke(
          functionCall.args ?? {},
          runOptions
        );

        console.log("Tool result:", result);

        // Step 7: Return result to Gemini
        return new ToolMessage({
          content:
            typeof result === "string"
              ? result
              : JSON.stringify(result),

          tool_call_id: functionCall.id,
        });
      })
    );

    messages.push(...toolMessages);
  }

  throw new Error("Maximum agent iterations reached.");
}

runAgent().catch((error) => {
  logger.error("agent_run_failed", { requestId, error: error.message });
  process.exitCode = 1;
});
